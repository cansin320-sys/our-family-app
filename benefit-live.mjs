// Matches official serviceList field names. Ranking is not an eligibility decision.
export const WORKER_URL = "https://benefit-worker-test.cansin320.workers.dev/";
export const PAGE_SIZE = 100;
export function parsePage(payload) {
  if (!payload || typeof payload !== "object" || (payload.status && payload.status !== "OK")) throw Error("공식 서버 응답 오류");
  const source = Array.isArray(payload) ? {data:payload} : Array.isArray(payload.data) ? payload : Array.isArray(payload.data?.data) ? payload.data : Array.isArray(payload.items) ? {...payload,data:payload.items} : null;
  if (!source) throw Error("지원사업 응답 형식 오류");
  const rows = source.data.filter(row=>row && typeof row === "object" && typeof (row["서비스명"] ?? row.name) === "string");
  const number = v=>v!==null && v!==undefined && v!=="" && Number.isSafeInteger(Number(v)) && Number(v)>=0 ? Number(v) : null;
  return {rows, total:number(source.totalCount ?? payload.totalCount), page:number(source.page ?? payload.page)};
}
export async function fetchBenefitPage(page=1, fetcher=fetch) {
  const url=new URL(WORKER_URL);
  url.searchParams.set("page",String(page)); url.searchParams.set("perPage",String(PAGE_SIZE));
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),15000);
  try {
    const response=await fetcher(url.toString(),{signal:controller.signal,credentials:"omit"});
    if (!response.ok) throw Error("HTTP "+response.status);
    return parsePage(await response.json());
  } finally { clearTimeout(timeout); }
}
export function rowKey(row) {
  return String(row["서비스ID"] ?? row.id ?? [row["서비스명"] ?? row.name,row["소관기관명"],row["상세조회URL"]].join("|"));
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
export function rankBenefits(rows,{region="",district="",age=null,keyword=""}={}){
  const tokens=district.trim().split(/\s+/).filter(Boolean);
  return rows.map((row,index)=>{
    const name=String(row["서비스명"]??row.name??"");
    const agency=String(row["소관기관명"]??"");
    const target=String(row["지원대상"]??"");
    const criterion=String(row["선정기준"]??"");
    const all=[name,agency,target,criterion,row["지원내용"],row["서비스목적요약"]].filter(Boolean).join(" ");
    const tags=[];let score=0;
    const local=Object.entries(regions).find(([,aliases])=>aliases.some(a=>agency.startsWith(a)));
    if(local && local[0]!==region && region) {score-=10;tags.push("타 지역 기관");}
    if(local?.[0]===region&&region) {score+=3;tags.push("선택 지역 기관");}
    if(tokens.length && tokens.some(t=>agency.includes(t))) {score+=4;tags.push("상세 지역 기관");}
    const child=/아동|어린이|영유아|유아|보육|양육|자녀|육아|출산|다자녀|아이돌봄|초등|청소년/.test(name+" "+target);
    if (age!==null && child){score+=3;tags.push("아동·가족 관련");}
    // Age clues rank results only; text may describe parents, siblings or exceptions.
    if(age!==null&&child){
      const n=Number(age);
      const limits=[...(target+" "+criterion).matchAll(/(?:만\s*)?(\d{1,2})\s*세\s*(이하|미만|이상|초과)/g)];
      if(limits.some(([,v,op])=>op==="이하"?n<=+v:op==="미만"?n<+v:op==="이상"?n>=+v:n>+v)){
        score+=2;tags.push("연령 문구 확인");
      }
    }
    if(row["사용자구분"]==="법인/시설/단체")score-=4;
    const matched=!keyword.trim()||keyword.trim().split(/\s+/).every(s=>all.toLowerCase().includes(s.toLowerCase()));
    return {row,index,score,tags,matched};
  }).filter(x=>x.matched).sort((a,b)=>b.score-a.score||a.index-b.index);
}
export function officialLink(value){
  try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&(u.hostname==="gov.kr"||u.hostname.endsWith(".gov.kr")||u.hostname==="bokjiro.go.kr"||u.hostname.endsWith(".bokjiro.go.kr"))?u.href:null;}catch{return null;}
}
