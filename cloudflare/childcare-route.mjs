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
