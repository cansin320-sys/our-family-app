// Matches official serviceList field names. Ranking is not an eligibility decision.
export const WORKER_URL = "https://benefit-worker-test.cansin320.workers.dev/";
export const PAGE_SIZE = 100;
export function parsePage(payload) {
  if (!payload || typeof payload !== "object" || (payload.status && payload.status !== "OK")) throw Error("공식 서버 응답 오류");
  const source = Array.isArray(payload) ? {data:payload} : Array.isArray(payload.data) ? payload : Array.isArray(payload.data?.data) ? payload.data : Array.isArray(payload.items) ? {...payload,data:payload.items} : null;
  if (!source) throw Error("지원사업 응답 형식 오류");
  const rows = source.data.filter(row=>row && typeof row === "object" && typeof (row["서비스명"] ?? row.name) === "string");
  const count = field=>{
    const value=source[field] ?? payload[field];
    if(value===undefined)return null;
    if(!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) throw Error("지원사업 건수 형식 오류");
    return Number(value);
  };
  const total=count("totalCount"), page=count("page"), perPage=count("perPage");
  if(rows.length!==source.data.length || page===0 || perPage===0 ||
     [count("received"),count("currentCount")].some(n=>n!==null && n!==rows.length) ||
     (total!==null && total<rows.length) || (perPage!==null && perPage<rows.length)){
    throw Error("지원사업 건수 불일치");
  }
  return {rows,total,page,perPage};
}
export class BenefitRequestError extends Error {
  constructor(code,message){ super(message); this.code=code; }
}
export async function fetchBenefitPage(page=1, fetcher=fetch, {shouldContinue=()=>true,onRetry=()=>{}}={}) {
  const url=new URL(WORKER_URL);
  url.searchParams.set("page",String(page)); url.searchParams.set("perPage",String(PAGE_SIZE));
  // Only retry a transient read failure. Never skip a page or retry bad data.
  try { return await readPage(url,fetcher); }
  catch(error) {
    if(error.code!=="unavailable" || !shouldContinue()) throw error;
    onRetry();
    await new Promise(resolve=>setTimeout(resolve,600));
    if(!shouldContinue())throw error;
    return readPage(url,fetcher);
  }
}
async function readPage(url,fetcher) {
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetcher(url.toString(),{signal:controller.signal,credentials:"omit"});
    if(response.status===502){
      const failure=await response.json().catch(()=>null);
      if(failure?.status==="UPSTREAM_UNAVAILABLE")
        throw new BenefitRequestError("unavailable","정부24 목록을 일시적으로 불러오지 못했어요.");
    }
    if (!response.ok) throw new BenefitRequestError("http","서버가 오류를 반환했어요 (HTTP "+response.status+").");
    const body=await response.text();
    try { return parsePage(JSON.parse(body)); }
    catch { throw new BenefitRequestError("format","받은 목록의 형식이나 건수가 맞지 않아요."); }
  } catch(error) {
    if(error instanceof BenefitRequestError)throw error;
    if(controller.signal.aborted)throw new BenefitRequestError("timeout","서버 응답 시간이 15초를 넘었어요.");
    throw new BenefitRequestError("network","서버 연결 실패. 앱에서 응답을 받지 못했어요.");
  } finally { clearTimeout(timeout); }
}
// A legacy server may ignore both page parameters and always return the same five rows.
// Keep a partial first page visible, but never advance the cursor across a gap.
export function checkPage(previous,requested,data,knownTotal) {
  const {rows,total,page,perPage}=data;
  if(page!==null && page!==requested) return {error:"요청한 페이지와 응답이 달라 조회를 중지했어요."};
  if(knownTotal!==null && total!==knownTotal) return {error:"전체 건수가 바뀌었어요. 맞춤 검색을 다시 해 주세요."};
  const merged=mergePage(previous,rows);
  if(rows.length && !merged.added) return {error:"서버가 동일 페이지를 반환했습니다. 중복 결과는 제외했어요."};
  const expected=total===null ? null : Math.min(PAGE_SIZE,Math.max(0,total-previous.length));
  if(expected===null || rows.length!==expected || merged.added!==rows.length ||
     (perPage!==null && perPage!==PAGE_SIZE)){
    return {error:"전체 사업은 정부24에서 확인하세요.",
            rows:requested===1 ? merged.rows : previous, total};
  }
  return {rows:merged.rows,total};
}
export function rowKey(row) {
  const id=String(row["서비스ID"] ?? row.id ?? "").trim();
  return id || JSON.stringify([row["서비스명"] ?? row.name,row["소관기관명"],row["상세조회URL"]]);
}
export function mergePage(existing,next) {
  const merged=new Map(existing.map(row=>[rowKey(row),row]));
  for(const row of next) merged.set(rowKey(row),row);
  return {rows:[...merged.values()],added:merged.size-existing.length};
}
const regions={
 서울:["서울특별시","서울시"], 경기:["경기도"], 인천:["인천광역시","인천시"], 부산:["부산광역시","부산시"],
 대구:["대구광역시","대구시"], 울산:["울산광역시","울산시"], 대전:["대전광역시","대전시"], 광주:["광주광역시"],
 세종:["세종특별자치시","세종시"], 강원:["강원특별자치도","강원도"], 충북:["충청북도"], 충남:["충청남도"],
 전북:["전북특별자치도","전라북도"], 전남:["전라남도"], 경북:["경상북도"], 경남:["경상남도"], 제주:["제주특별자치도","제주도"]
};
const regionNames=new Map(Object.entries(regions).flatMap(([key,names])=>[key,...names].map(name=>[name,key])));

// Only add a hint for unambiguous bounds. Conflicting clues never remove a row.
function matchesAgeHint(text,age){
  const limits=text.matchAll(/(?<!\d)(\d{1,2})\s*(?:(?:세\s*)?[~～∼–-]\s*(?:만\s*)?(\d{1,2})\s*세\s*(미만|이하)?|세\s*(이하|미만|이상|초과))/g);
  let found=false;
  for(const [,value,end,upper,op] of limits){
    found=true;
    if(end){
      if(age<+value||(upper==="미만"?age>=+end:age>+end))return false;
    }else{
      if(op==="이하" && age>+value)return false;
      if(op==="미만" && age>=+value)return false;
      if(op==="이상" && age<+value)return false;
      if(op==="초과" && age<=+value)return false;
    }
  }
  return found;
}
export function rankBenefits(rows,{region="",district="",age=null,keyword=""}={}){
  const tokens=district.trim().split(/\s+/).filter(t=>t&&regionNames.get(t)!==region);
  return rows.map((row,index)=>{
    const name=String(row["서비스명"]??row.name??"");
    const agency=String(row["소관기관명"]??"");
    const target=String(row["지원대상"]??"");
    const criterion=String(row["선정기준"]??"");
    const all=[name,agency,target,criterion,row["지원내용"],row["서비스목적요약"]].filter(Boolean).join(" ");
    const tags=[];let score=0;
    const [province,...parts]=agency.trim().split(/\s+/);
    const local=regionNames.get(province);
    if(local && local!==region && region) {score-=10;tags.push("타 지역 기관");}
    if(local===region&&region) {
      score+=3;tags.push("선택 지역 기관");
      if(tokens.some(t=>parts.includes(t)||parts.includes(t+"청"))) {score+=4;tags.push("상세 지역 기관");}
    }
    const child=/아동|어린이|영유아|유아|보육|양육|자녀|육아|출산|다자녀|아이돌봄|초등|청소년/.test(name+" "+target);
    if (age!==null && child){score+=3;tags.push("아동·가족 관련");}
    // Age clues rank results only; text may describe parents, siblings or exceptions.
    if(age!==null&&child&&matchesAgeHint(target+" "+criterion,Number(age))){
      score+=2;tags.push("연령 문구 확인");
    }
    if(row["사용자구분"]==="법인/시설/단체")score-=4;
    const matched=!keyword.trim()||keyword.trim().split(/\s+/).every(s=>all.toLowerCase().includes(s.toLowerCase()));
    return {row,index,score,tags,matched};
  }).filter(x=>x.matched).sort((a,b)=>b.score-a.score||a.index-b.index);
}
export function officialLink(value){
  try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&(u.hostname==="gov.kr"||u.hostname.endsWith(".gov.kr")||u.hostname==="bokjiro.go.kr"||u.hostname.endsWith(".bokjiro.go.kr"))?u.href:null;}catch{return null;}
}
