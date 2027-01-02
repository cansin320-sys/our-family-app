const outingsModule=(()=>{
// Standalone family-outings Worker; this project never calls or changes the benefit Worker.
const SOURCE = 'https://data.seoul.go.kr/dataList/OA-15486/S/1/datasetView.do?tab=A';
const BASE = 'http://openapi.seoul.go.kr:8088';
const SERVICE = 'culturalEventInfo';
const DISTRICTS = new Set('종로구 중구 용산구 성동구 광진구 동대문구 중랑구 성북구 강북구 도봉구 노원구 은평구 서대문구 마포구 양천구 강서구 구로구 금천구 영등포구 동작구 관악구 서초구 강남구 송파구 강동구'.split(' '));
const FIELDS = ['CODENAME','GUNAME','TITLE','DATE','PLACE','ORG_NAME','USE_TRGT','USE_FEE','INQUIRY','PROGRAM','ETC_DESC','ORG_LINK','MAIN_IMG','STRTDATE','END_DATE','THEMECODE','IS_FREE','HMPG_ADDR','PRO_TIME'];
const PAGE_SIZE = 1000, MAX_PAGES = 50, MAX_RESULTS = 500;
const headers = {'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'};
function seoulDay(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
}
function calendarDate(value) {
  const m = String(value ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[ T])/);
  if (!m) return null;
  const date = m.slice(1).join('-'), d = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+d) && d.toISOString().slice(0,10) === date ? date : null;
}
const fail = (code,status=502) => Object.assign(new Error(code),{code,status});
const text = v => typeof v === 'string' ? v.trim() : '';
function response(data,status=200) { return new Response(JSON.stringify(data),{status,headers}); }
function feeType(v) {
  return v === '무료' ? 'free' : v === '유료' ? 'paid' : 'unknown';
}
function audienceType(v) {
  // Exact explicit audience phrases only; never infer from category/title.
  if (/^(?:전\s*연령(?:\s*관람\s*가능)?|모든\s*연령|누구나|전체\s*관람가|모든\s*시민|시민\s*누구나)$/.test(v)) return 'all';
  if (/^(?:어린이|유아|영유아|아동|가족|어린이와\s*가족|어린이\s*및\s*가족|어린이와\s*보호자|유아와\s*보호자|가족\s*단위)$/.test(v)) return 'family';
  return 'unknown';
}
function feeAssessment(raw,detail) {
  const official=feeType(raw), description=text(detail);
  // A positive price or explicitly paid wording can be an admission fee or a separate charge.
  // Do not offer these as unconditionally free; preserve the original fields.
  const positive=/(?<![\d,])[1-9][\d,]*(?:\.\d+)?\s*(?:만\s*)?원/.test(description);
  const warning=(official==='free'&&(positive||/^유료$/.test(description)))||
     (official==='paid'&&/^(?:무료|0\s*원)$/.test(description));
  return {fee:warning?'unknown':official,feeWarning:warning};
}
function normalizeOuting(row) {
  const out = Object.fromEntries(FIELDS.map(k => [k,text(row[k])]));
  const start = calendarDate(out.STRTDATE), end = calendarDate(out.END_DATE);
  return {...out,start: start && end && start <= end ? start : null,end: start && end && start <= end ? end : null,...feeAssessment(out.IS_FREE,out.USE_FEE),audience:audienceType(out.USE_TRGT)};
}
function queryOptions(url, now = new Date()) {
  const q = url.searchParams;
  const rawFrom = q.get('from') ?? seoulDay(now), rawTo = q.get('to') ?? rawFrom;
  const from = calendarDate(rawFrom), to=calendarDate(rawTo), district = q.get('district') ?? '';
  const fee=q.get('fee') ?? 'all', audience=q.get('audience') ?? 'all';
  const offsetText=q.get('offset') ?? '0', limitText=q.get('limit') ?? '50';
  if (!from || !to || from!==rawFrom || to!==rawTo || from>to ||
      (Date.parse(to)-Date.parse(from))/86400000>366 ||
      (district && !DISTRICTS.has(district)) ||
      !['all','free','paid','unknown'].includes(fee) || !['all','family'].includes(audience) ||
      !/^\d{1,6}$/.test(offsetText) || !/^\d{1,3}$/.test(limitText) ||
      +limitText<1 || +limitText>MAX_RESULTS) throw fail('INVALID_QUERY',400);
  return {from,to,district,fee,audience,offset:+offsetText,limit:+limitText};
}
async function readCatalog(key,{fetcher=fetch,now=()=>new Date()}={}) {
  // The real key is never sent to the browser or returned in error messages.
  if (!key || key === 'sample') throw fail('SEOUL_KEY_UNAVAILABLE',503);
  const all=[], pageSignatures=new Set();
  let total=null;
  for(let p=0; p<MAX_PAGES; p++){
    const start=p*PAGE_SIZE+1, end=total===null?start+PAGE_SIZE-1:Math.min(start+PAGE_SIZE-1,total);
    if(total!==null && start>total) break;
    let payload;
    try {
      const res=await fetcher(BASE+'/'+encodeURIComponent(key)+'/json/'+SERVICE+'/'+start+'/'+end+'/', {redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
      if(!res.ok) throw fail('SEOUL_HTTP_ERROR');
      payload=await res.json();
    } catch { throw fail('SEOUL_CONNECTION_FAILED'); }
    const b=payload?.[SERVICE], code=b?.RESULT?.CODE ?? payload?.RESULT?.CODE;
    if(code==='INFO-100') throw fail('SEOUL_KEY_REJECTED',503);
    if(code==='INFO-200' && p===0) return {items:[],sourceCount:0,retrievedAt:now().toISOString()};
    if(code!=='INFO-000' || !b) throw fail('SEOUL_API_ERROR');
    const n=b.list_total_count;
    if(!/^\d+$/.test(String(n)) || !Number.isSafeInteger(+n) || +n>MAX_PAGES*PAGE_SIZE ||
       (total!==null && +n!==total)) throw fail('SEOUL_COUNT_INVALID');
    total=+n;
    const rows=b.row ?? (total===0 ? [] : null);
    if(!Array.isArray(rows) || rows.length!==Math.min(PAGE_SIZE,Math.max(0,total-all.length)) ||
       rows.some(r=>!r || typeof r!=='object' || !text(r.TITLE))) throw fail('SEOUL_PAGE_INCOMPLETE');
    const sig=JSON.stringify(rows);
    if(pageSignatures.has(sig)) throw fail('SEOUL_PAGE_REPEATED');
    pageSignatures.add(sig);
    all.push(...rows.map(normalizeOuting));
    if(all.length===total) return {items:all,sourceCount:total,retrievedAt:now().toISOString()};
  }
  throw fail('SEOUL_PAGE_LIMIT');
}
function filterCatalog(catalog,q) {
  let undated=0;
  const list=catalog.items.filter(r=>{
    if(q.district && r.GUNAME!==q.district) return false;
    if(q.fee!=='all' && r.fee!==q.fee) return false;
    if(q.audience==='family' && !['family','all'].includes(r.audience)) return false;
    if(!r.start || !r.end){undated++;return false;}
    return r.start<=q.to && r.end>=q.from;
  }).sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)||a.TITLE.localeCompare(b.TITLE,'ko'));
  return {status:'OK',source:SOURCE,retrievedAt:catalog.retrievedAt,sourceCount:catalog.sourceCount,undatedCount:undated,count:list.length,offset:q.offset,limit:q.limit,items:list.slice(q.offset,q.offset+q.limit),...(catalog.snapshot?{snapshot:true,sourceUpdatedAt:catalog.sourceUpdatedAt}: {})};
}
// Optional caller-supplied Cloudflare Cache API; cache only a verified full catalog.
// Cache key is separate from all benefit and childcare cache keys, never contains a secret.

// One upstream row only; no cache or secret in response. Verify existing key before full catalog.
async function checkOutingsKey(key,fetcher,now){
  if(!key||key==='sample') return response({status:'SEOUL_KEY_UNAVAILABLE'},503);
  let result;
  try{
    result=await fetcher(BASE+'/'+encodeURIComponent(key)+'/json/'+SERVICE+'/1/1/',{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
    if(!result.ok) return response({status:'SEOUL_HTTP_ERROR',upstreamStatus:result.status},502);
    const payload=await result.json(), block=payload?.[SERVICE];
    const apiCode=block?.RESULT?.CODE??payload?.RESULT?.CODE;
    if(apiCode!=='INFO-000')return response({status:apiCode==='INFO-100'?'SEOUL_KEY_REJECTED':'SEOUL_API_ERROR',apiCode:/^(INFO|ERROR)-\d{3}$/.test(String(apiCode))?apiCode:'UNRECOGNIZED'},apiCode==='INFO-100'?503:502);
    const total=Number(block.list_total_count);
    if(!Number.isSafeInteger(total)||total<1||!Array.isArray(block.row)||block.row.length!==1||!text(block.row[0]?.TITLE))return response({status:'SEOUL_INVALID_SAMPLE'},502);
    return response({status:'OK',source:'서울시 문화행사',apiCode,totalCount:total,received:1,keyAccepted:true,checkedAt:now().toISOString()});
  }catch{return response({status:'SEOUL_CONNECTION_FAILED'},502);}
}

async function handleOutings(request, env, {fetcher=fetch,cache=null,now=()=>new Date()}={}) {
  const url=new URL(request.url);
  if(url.pathname!=='/api/outings') return null;
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if(request.method!=='GET') return response({status:'METHOD_NOT_ALLOWED'},405);
  try {
    const key=text(env?.SEOUL_API_KEY);
    if(url.searchParams.get('check')==='1')return checkOutingsKey(key,fetcher,now);
    const q=queryOptions(url,now());
    const CACHE_URL=new URL('/__internal_cache/outings-v2',url.origin).toString();
    if(!key || key==='sample') throw fail('SEOUL_KEY_UNAVAILABLE',503);
    let catalog=null;
    if(cache) { try {
      const cached=await cache.match(CACHE_URL);
      if(cached) {
        const c=await cached.json(), ts=Date.parse(c.retrievedAt);
        if(Array.isArray(c.items)&&c.items.length===c.sourceCount&&Number.isFinite(ts)&&now().getTime()-ts>=0&&now().getTime()-ts<300000) catalog=c;
      }
    } catch {/* cache unavailable: request official data */} }
    if(!catalog) {
      catalog=await readCatalog(key,{fetcher,now});
      if(cache) { try {
        await cache.put(CACHE_URL,new Response(JSON.stringify(catalog),{headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=300'}}));
      } catch {/* a complete response remains usable */} }
    }
    return response(filterCatalog(catalog,q));
  } catch(e) {
    const status=e.status===400?400:e.status===503?503:502;
    const code=typeof e.code==='string' && /^(SEOUL_[A-Z_]+|INVALID_QUERY)$/.test(e.code)?e.code:'SEOUL_UNAVAILABLE';
    return response({status:code},status);
  }
}

return {handleOutings};
})();


export default {
 async fetch(request,env,ctx){
   const url=new URL(request.url);
   if(url.pathname==="/"){return new Response(JSON.stringify({status:"OK",service:"family-outings"}),{headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Origin":"*"}});}
   const cache=typeof caches!=="undefined"?caches.default:null;
   const result=await outingsModule.handleOutings(request,env,{fetcher:fetch,cache});
   return result??new Response(JSON.stringify({status:"NOT_FOUND"}),{status:404,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Access-Control-Allow-Origin":"*"}});
 }
};
export const handleOutings=outingsModule.handleOutings;
