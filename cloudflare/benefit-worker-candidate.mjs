// Restored from the user-supplied text; not independently confirmed as the deployed Worker.
const ROOT="https://api.odcloud.kr/api/gov24/v3/";
const headers={"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","X-Content-Type-Options":"nosniff"};
function response(data,status=200,cache=false){return new Response(JSON.stringify(data),{status,headers:{...headers,"Cache-Control":cache?"public, max-age=900":"no-store"}});}
function bounded(value,fallback,max){if(value===null)return fallback;return /^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=max?Number(value):null;}
function keyValue(value){const raw=String(value??"").trim();if(!raw)return "";try{return decodeURIComponent(raw);}catch{return raw;}}
async function handleRequest(request,env,fetcher=fetch,cache=null,ctx=null){
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="GET")return response({status:"METHOD_NOT_ALLOWED"},405);
 const url=new URL(request.url),list=url.pathname==="/"||url.pathname==="/services",conditions=url.pathname==="/conditions";
 if(!list&&!conditions)return response({status:"NOT_FOUND"},404);
 const page=bounded(url.searchParams.get("page"),1,10000),perPage=bounded(url.searchParams.get("perPage"),list?5:10,100);
 if(page===null||perPage===null)return response({status:"INVALID_PAGE"},400);
 const id=url.searchParams.get("serviceId");
 if(conditions&&(!id||!/^[A-Za-z0-9_-]{1,64}$/.test(id)))return response({status:"INVALID_SERVICE_ID"},400);
 const key=keyValue(env.BENEFIT_API_KEY);
 if(!key)return response({status:"KEY_REQUIRED"},503);
 const cacheURL=new URL(url.origin+"/__benefit_cache_v2");
 cacheURL.searchParams.set("resource",list?"list":"conditions");cacheURL.searchParams.set("page",String(page));cacheURL.searchParams.set("perPage",String(perPage));
 if(conditions)cacheURL.searchParams.set("serviceId",id);
 const cacheKey=new Request(cacheURL.toString());
 if(cache){try{const hit=await cache.match(cacheKey);if(hit)return hit;}catch{}}
 const upstream=new URL(list?"serviceList":"supportConditions",ROOT);
 upstream.searchParams.set("page",String(page));upstream.searchParams.set("perPage",String(perPage));upstream.searchParams.set("returnType","JSON");upstream.searchParams.set("serviceKey",key);
 if(conditions)upstream.searchParams.set("cond[서비스ID::EQ]",id);
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const res=await fetcher(upstream.toString(),{signal:controller.signal,headers:{Accept:"application/json"}});
  if(!res.ok)return response({status:"UPSTREAM_ERROR",upstreamStatus:res.status},502);
  const data=await res.json();
  if(!Array.isArray(data.data))return response({status:"UPSTREAM_FORMAT_ERROR"},502);
  if(Number(data.page)!==page)return response({status:"UPSTREAM_PAGE_MISMATCH"},502);
  if((data.perPage!==undefined&&Number(data.perPage)!==perPage)||data.data.length>perPage)return response({status:"UPSTREAM_PAGE_SIZE_MISMATCH"},502);
  if(data.currentCount!==undefined&&Number(data.currentCount)!==data.data.length)return response({status:"UPSTREAM_COUNT_MISMATCH"},502);
  const totalCount=Number(data.totalCount);
  if(!/^\d+$/.test(String(data.totalCount))||!Number.isSafeInteger(totalCount))return response({status:"UPSTREAM_FORMAT_ERROR"},502);
  if(list){
   const expected=Math.min(perPage,Math.max(0,totalCount-(page-1)*perPage));
   if(data.data.length!==expected)return response({status:"UPSTREAM_INCOMPLETE_PAGE"},502);
   const ids=data.data.map(row=>String(row?.["서비스ID"]??"").trim());
   if(ids.includes("")||new Set(ids).size!==ids.length)return response({status:"UPSTREAM_INVALID_IDS"},502);
  }
  const output=response({status:"OK",source:"정부24",page,perPage,totalCount,received:data.data.length,data:data.data},200,true);
  if(cache&&ctx){try{ctx.waitUntil(cache.put(cacheKey,output.clone()).catch(()=>{}));}catch{}}
  return output;
 }catch{return response({status:"UPSTREAM_UNAVAILABLE"},502);}
 finally{clearTimeout(timeout);}
}

// Seoul childcare route. Add to the existing Worker without changing benefit handlers.
const SEOUL_CHILDCARE_DISTRICTS = new Set("종로구 중구 용산구 성동구 광진구 동대문구 중랑구 성북구 강북구 도봉구 노원구 은평구 서대문구 마포구 양천구 강서구 구로구 금천구 영등포구 동작구 관악구 서초구 강남구 송파구 강동구".split(" "));
const CHILDCARE_SOURCE="https://data.seoul.go.kr/dataList/OA-20300/S/1/datasetView.do?tab=A";
const CHILDCARE_SB_SOURCE="https://data.seoul.go.kr/dataList/OA-20308/S/1/datasetView.do?tab=A";
const childcareText=v=>typeof v==="string"||typeof v==="number"?String(v).trim():"";
function childcareStatus(value){
 // Exact documented operational terminology only. No dates used for inference.
 switch(childcareText(value)){
  case "정상":return "운영 중";
  case "휴지":return "휴원";
  case "폐지":return "폐원";
  default:return "운영 여부 미확인";
 }
}
function normalizeChildcareRow(row){
 if(!row||typeof row!=="object"||!childcareText(row.STCODE)||!childcareText(row.CRNAME)||!SEOUL_CHILDCARE_DISTRICTS.has(childcareText(row.SIGUNNAME)))throw Error("INVALID_ROW");
 return {id:childcareText(row.STCODE),name:childcareText(row.CRNAME),district:childcareText(row.SIGUNNAME),type:childcareText(row.CRTYPENAME),address:childcareText(row.CRADDR),phone:childcareText(row.CRTELNO),rawStatus:childcareText(row.CRSTATUSNAME),status:childcareStatus(row.CRSTATUSNAME),baseDate:childcareText(row.DATASTDRDT)};
}
async function readChildcareCatalog(key,service,fetcher,signal){
 const rows=[],ids=new Set();let total=null;
 for(let start=1;start<=40000;start+=1000){
  // Official Seoul endpoint; server only. Do not expose the key or upstream URL.
  const upstream="http://openapi.seoul.go.kr:8088/"+encodeURIComponent(key)+"/json/"+service+"/"+start+"/"+(start+999)+"/";
  const res=await fetcher(upstream,{signal,redirect:"error",headers:{Accept:"application/json"}});
  if(!res.ok)throw Error("UPSTREAM_HTTP");
  const payload=await res.json(),page=payload?.[service];
  const code=page?.RESULT?.CODE??payload?.RESULT?.CODE;
  if(code==="INFO-200"&&start===1)return [];
  if(code!=="INFO-000")throw Error(/^ERROR-\d{3}$/.test(String(code))?String(code):"UPSTREAM_RESULT");
  const count=Number(page.list_total_count);
  if(!Number.isSafeInteger(count)||count<0||count>40000||String(page.list_total_count).trim()===""||(total!==null&&total!==count)||!Array.isArray(page.row))throw Error("INVALID_COUNT");
  total=count;
  if(page.row.length!==Math.min(1000,Math.max(0,total-start+1)))throw Error("INCOMPLETE_PAGE");
  for(const raw of page.row){
   const row=normalizeChildcareRow(raw);
   if(ids.has(row.id)||(service==="ChildCareInfoSB"&&row.district!=="성북구"))throw Error("INVALID_ROW_SET");
   ids.add(row.id);rows.push(row);
  }
  if(rows.length===total)return rows;
 }
 throw Error("CATALOG_LIMIT");
}
async function handleChildcare(request,env,fetcher=fetch,cache=null,ctx=null){
 const h={"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","X-Content-Type-Options":"nosniff"};
 const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...h,"Cache-Control":"no-store"}});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers:h});
 if(request.method!=="GET")return reply({status:"METHOD_NOT_ALLOWED"},405);
 const url=new URL(request.url),district=(url.searchParams.get("district")??"").trim();
 if(district&&!SEOUL_CHILDCARE_DISTRICTS.has(district))return reply({status:"INVALID_DISTRICT"},400);
 const key=String(env.SEOUL_API_KEY??"").trim();
 if(!key)return reply({status:"SEOUL_KEY_REQUIRED"},503);
 const service=district==="성북구"?"ChildCareInfoSB":"ChildCareInfo";
 const source=service==="ChildCareInfoSB"?CHILDCARE_SB_SOURCE:CHILDCARE_SOURCE;
 const cacheKey=new Request(url.origin+"/__childcare_catalog_v1/"+service);
 const makeOutput=catalog=>{const data=district?catalog.rows.filter(r=>r.district===district):catalog.rows;return reply({status:"OK",source,scope:district||"서울",fetchedAt:catalog.fetchedAt,totalCount:data.length,data});};
 if(cache){try{const hit=await cache.match(cacheKey);if(hit){const value=await hit.json();if(Array.isArray(value.rows)&&Number.isFinite(value.fetchedAt))return makeOutput(value);}}catch{}}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
 try{
  const rows=await readChildcareCatalog(key,service,fetcher,controller.signal);
  const catalog={rows,fetchedAt:Date.now()};
  if(cache&&ctx){try{ctx.waitUntil(cache.put(cacheKey,new Response(JSON.stringify(catalog),{headers:{"Content-Type":"application/json","Cache-Control":"public, max-age=300"}})).catch(()=>{}));}catch{}}
  return makeOutput(catalog);
 }catch(error){
  // Return only allowlisted codes, never exceptions or request URLs that may contain credentials.
  const known=new Set(["UPSTREAM_HTTP","UPSTREAM_RESULT","INVALID_COUNT","INCOMPLETE_PAGE","INVALID_ROW","INVALID_ROW_SET","CATALOG_LIMIT"]);
  const detail=known.has(error?.message)||/^ERROR-\d{3}$/.test(String(error?.message))?error.message:"UPSTREAM_UNAVAILABLE";
  return reply({status:"SEOUL_UPSTREAM_ERROR",detail},502);
 }finally{clearTimeout(timer);}
}
// Integration: in the existing export default fetch, route /childcare to
// handleChildcare(request,env,fetch,typeof caches!=="undefined"?caches.default:null,ctx)
// and keep the previous dispatch unchanged for every other path.

export default {fetch(request,env,ctx){const cache=typeof caches!=="undefined"?caches.default:null;return new URL(request.url).pathname==="/childcare"?handleChildcare(request,env,fetch,cache,ctx):handleRequest(request,env,fetch,cache,ctx);}};
