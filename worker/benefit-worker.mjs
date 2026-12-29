// Cloudflare Worker replacement proposal for benefit-worker-test ONLY.
// Keep existing BENEFIT_API_KEY secret binding. No API key is returned to browsers.
const ROOT="https://api.odcloud.kr/api/gov24/v3/";
const headers={"Content-Type":"application/json; charset=utf-8","Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type","X-Content-Type-Options":"nosniff"};
function response(data,status=200,cache=false){return new Response(JSON.stringify(data),{status,headers:{...headers,"Cache-Control":cache?"public, max-age=900":"no-store"}});}
function bounded(value,fallback,max){if(value===null)return fallback;return /^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=max?Number(value):null;}
function keyValue(value){const raw=String(value??"").trim();if(!raw)return "";try{return decodeURIComponent(raw);}catch{return raw;}}
export async function handleRequest(request,env,fetcher=fetch,cache=null,ctx=null){
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="GET")return response({status:"METHOD_NOT_ALLOWED"},405);
 const url=new URL(request.url), list=url.pathname==="/"||url.pathname==="/services",conditions=url.pathname==="/conditions";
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
 const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),12000);
 try{
  const res=await fetcher(upstream.toString(),{signal:controller.signal,headers:{Accept:"application/json"}});
  if(!res.ok)return response({status:"UPSTREAM_ERROR",upstreamStatus:res.status},502);
  const data=await res.json();
  if(!Array.isArray(data.data))return response({status:"UPSTREAM_FORMAT_ERROR"},502);
  if(Number(data.page)!==page)return response({status:"UPSTREAM_PAGE_MISMATCH"},502);
  // Some upstream versions echo perPage/currentCount; reject inconsistent metadata
  // rather than treating a fixed five-row response as the requested page size.
  if((data.perPage!==undefined&&Number(data.perPage)!==perPage)||data.data.length>perPage)
    return response({status:"UPSTREAM_PAGE_SIZE_MISMATCH"},502);
  if(data.currentCount!==undefined&&Number(data.currentCount)!==data.data.length)
    return response({status:"UPSTREAM_COUNT_MISMATCH"},502);
  const totalCount=Number(data.totalCount);
  if(!/^\d+$/.test(String(data.totalCount))||!Number.isSafeInteger(totalCount))return response({status:"UPSTREAM_FORMAT_ERROR"},502);
  // Only the unfiltered list uses totalCount as the expected number of records.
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
export default {fetch(request,env,ctx){return handleRequest(request,env,fetch,typeof caches!=="undefined"?caches.default:null,ctx);}};
