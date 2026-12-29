import assert from "node:assert/strict";
import {parsePage,checkPage,fetchBenefitPage,mergePage,rankBenefits,officialLink} from "./benefit-live.mjs";
import {handleRequest} from "./worker/benefit-worker.mjs";
import {filterBenefits} from "./benefit-filter.mjs";
const a={"서비스ID":"a","서비스명":"서울 아동 돌봄","소관기관명":"서울특별시 성북구","지원대상":"만 6세 이하 아동","지원내용":"돌봄 지원","상세조회URL":"https://plus.gov.kr/service/a"};
const b={"서비스ID":"b","서비스명":"대구 아동 돌봄","소관기관명":"대구광역시","지원대상":"아동"};
const c={"서비스ID":"c","서비스명":"일반 공공서비스","소관기관명":"중앙부처"};
const list={status:"OK",totalCount:103,received:3,data:[a,b,c]};
assert.equal(parsePage(list).total,103);
assert.equal(parsePage(list).rows.length,3);
assert.throws(()=>parsePage({...list,received:5}));
assert.throws(()=>parsePage({...list,totalCount:1}));
assert.throws(()=>parsePage({...list,currentCount:1}));
assert.throws(()=>parsePage({...list,perPage:2}));
assert.throws(()=>parsePage({...list,page:0}));
assert.throws(()=>parsePage({...list,totalCount:"-1"}));
assert.throws(()=>parsePage({...list,data:[a,b,null]}));
const incomplete=checkPage([],1,parsePage(list),null);
assert(incomplete.error);
assert.equal(incomplete.rows.length,3);
const prior=Array.from({length:100},(_,i)=>({id:i+1,name:"사업 "+i}));
assert(checkPage(prior,2,parsePage({...list,page:1}),103).error);
assert(checkPage(prior,2,parsePage(list),104).error);
assert(checkPage(prior,2,parsePage({...list,data:[prior[0],b,c]}),103).error);
assert.equal(checkPage(prior,2,parsePage(list),103).rows.length,103);
assert.deepEqual(checkPage([],1,parsePage({totalCount:0,data:[]}),null),{rows:[],total:0});
assert.equal(mergePage([],[{id:"",name:"A"},{id:"",name:"B"}]).rows.length,2);
assert.throws(()=>parsePage({status:"KEY_REQUIRED",data:[]}));
assert.throws(()=>parsePage({status:"OK",oops:[]}));
assert.equal(mergePage([a],[a,b]).added,1);
assert.equal(mergePage([a,b],[a,b]).added,0);
assert.equal(rankBenefits([b,c,a],{region:"서울",district:"성북구",age:4})[0].row,a);
assert.equal(rankBenefits([b,c,a],{region:"서울",age:4,keyword:"돌봄"}).length,2);
assert.equal(rankBenefits([b,c,a],{region:"서울",age:4}).length,3); // Never silently exclude uncertain eligibility.
assert(officialLink("https://plus.gov.kr/service/a"));
assert.equal(officialLink("javascript:alert(1)"),null);
assert.equal(officialLink("https://gov.kr.evil.com/"),null);
assert.equal(filterBenefits([{region:"서울",minAge:0,maxAge:5},{region:"대구"}],{region:"서울",age:4}).length,1);
const fakeFetch=async url=>{const u=new URL(url);assert.equal(u.searchParams.get("page"),"2");assert.equal(u.searchParams.get("perPage"),"100");return Response.json(list);};
assert.equal((await fetchBenefitPage(2,fakeFetch)).rows.length,3);
await assert.rejects(fetchBenefitPage(1,async()=>{throw new TypeError("Failed to fetch")}),{code:"network"});
await assert.rejects(fetchBenefitPage(1,async()=>new Response("Not JSON")),{code:"format"});
await assert.rejects(fetchBenefitPage(1,async()=>new Response(null,{status:503})),{code:"http"});
const env={BENEFIT_API_KEY:"dummy%2Bkey%3D"};
let calls=0;
const upstream=async url=>{calls++;const u=new URL(url);assert.equal(u.origin,"https://api.odcloud.kr");assert.equal(u.searchParams.get("serviceKey"),"dummy+key=");assert.equal(u.searchParams.get("page"),"2");assert.equal(u.searchParams.get("perPage"),"100");return Response.json({page:2,totalCount:103,data:[a,b,c]});};
const res=await handleRequest(new Request("https://test/?page=2&perPage=100"),env,upstream);
assert.equal(res.status,200);assert.equal(res.headers.get("Access-Control-Allow-Origin"),"*");
const body=await res.json();assert.equal(body.page,2);assert.equal(body.totalCount,103);assert.equal(body.received,3);assert(!JSON.stringify(body).includes("dummy"));
assert.equal(calls,1);
assert.equal((await handleRequest(new Request("https://test/?page=0"),env,upstream)).status,400);
assert.equal((await handleRequest(new Request("https://test/"),{},upstream)).status,503);
assert.equal((await handleRequest(new Request("https://test/",{method:"POST"}),env,upstream)).status,405);
assert.equal((await handleRequest(new Request("https://test/?page=2"),env,async()=>Response.json({page:1,totalCount:10860,data:[a]}))).status,502);
assert.equal((await handleRequest(new Request("https://test/conditions?serviceId=a"),env,async url=>{const u=new URL(url);assert.equal(u.pathname,"/api/gov24/v3/supportConditions");assert.equal(u.searchParams.get("cond[서비스ID::EQ]"),"a");return Response.json({page:1,totalCount:1,data:[{"서비스ID":"a","JA0110":0,"JA0111":6}]});})).status,200);
for(const [data,expectedStatus] of [
 [{page:1,totalCount:10855,perPage:100,currentCount:5,data:prior.slice(0,5)},"UPSTREAM_INCOMPLETE_PAGE"],
 [{page:1,totalCount:1,data:[a,b]},"UPSTREAM_INCOMPLETE_PAGE"],
 [{page:1,totalCount:2,data:[a,a]},"UPSTREAM_INVALID_IDS"],
 [{page:1,totalCount:1,data:[{}]},"UPSTREAM_INVALID_IDS"],
 [{page:1,totalCount:null,data:[]},"UPSTREAM_FORMAT_ERROR"]
]){
 const reply=await handleRequest(new Request("https://test/?page=1&perPage=100"),env,async()=>Response.json(data));
 assert.equal(reply.status,502);
 assert.equal(reply.headers.get("Cache-Control"),"no-store");
 assert.equal((await reply.json()).status,expectedStatus);
}
console.log("PASS: API response, pagination, duplicate page, region/age relevance, fallback, safe official URLs, key handling, CORS, invalid requests, support condition route");

// Reproduce the two 20-row requests made from a separate app origin.
// A response cached for page 1 must never be returned for page 2.
const origin="https://example.test";
const cacheItems=new Map(),cacheWrites=[];
const cache={
 match:async key=>cacheItems.get(key.url)?.clone(),
 put:async(key,value)=>{cacheItems.set(key.url,value)}
};
const ctx={waitUntil:task=>cacheWrites.push(task)};
let pageCalls=0;
const serviceList=async url=>{
  const params=new URL(url).searchParams;
  const page=Number(params.get("page")),size=Number(params.get("perPage"));
  assert.equal(size,20);
  pageCalls++;
  return Response.json({page,perPage:size,totalCount:10855,currentCount:size,
    data:Array.from({length:size},(_,i)=>({"서비스ID":String((page-1)*size+i+1),"서비스명":"사업 "+(i+1)}))});
};
const readPage=async n=>{
  const req=new Request("https://test/?page="+n+"&perPage=20",{headers:{Origin:origin}});
  const result=await handleRequest(req,env,serviceList,cache,ctx);
  await Promise.all(cacheWrites);
  assert.equal(result.status,200);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"),"*");
  const payload=await result.json();
  assert.equal(payload.page,n);
  assert.equal(payload.received,20);
  return payload.data.map(row=>row["서비스ID"]);
};
const first=await readPage(1),second=await readPage(2);
assert.equal(new Set([...first,...second]).size,40);
assert.deepEqual(await readPage(1),first);
assert.deepEqual(await readPage(2),second);
assert.equal(pageCalls,2);
const preflight=await handleRequest(new Request("https://test/",{method:"OPTIONS",headers:{Origin:origin}}),env,serviceList);
assert.equal(preflight.status,204);
assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),"*");
console.log("PASS: two distinct 20-row pages, separate cache hits, CORS on reads and preflight (simulated)");

// Transient failures from the deployed Worker should retry only this page, once.
const temporaryError=()=>Response.json({status:"UPSTREAM_UNAVAILABLE"},{status:502});
const attempts=[];
const recovered=await fetchBenefitPage(2,async (url,opts)=>{
  attempts.push({url,signal:opts.signal});
  return attempts.length===1?temporaryError():Response.json({...list,page:2,perPage:100});
});
assert.equal(recovered.page,2);
assert.equal(attempts.length,2);
assert.equal(attempts[0].url,attempts[1].url);
assert.notEqual(attempts[0].signal,attempts[1].signal);
assert.equal(checkPage(prior,2,recovered,103).rows.length,103);
let tries=0;
await assert.rejects(fetchBenefitPage(1,async()=>{tries++;return temporaryError()}),{code:"unavailable"});
assert.equal(tries,2);
tries=0;
await assert.rejects(fetchBenefitPage(1,async()=>{tries++;return Response.json({status:"UPSTREAM_INCOMPLETE_PAGE"},{status:502})}),{code:"http"});
assert.equal(tries,1);
tries=0;
let cancelled=false;
await assert.rejects(fetchBenefitPage(1,async()=>{tries++;return temporaryError()},{
 shouldContinue:()=>!cancelled,onRetry:()=>{cancelled=true;}
}),{code:"unavailable"});
assert.equal(tries,1);
console.log("PASS: retry same page once on transient 502 only, fresh timeout, stop cancels retry");
