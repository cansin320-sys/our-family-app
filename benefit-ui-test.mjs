// Lightweight DOM harness: exercises app event handlers without deploying.
import assert from "node:assert/strict";
import {readFile,writeFile,unlink} from "node:fs/promises";
class E{
 constructor(tag){this.tag=tag;this.children=[];this.value="";this.dataset={};this.attrs={};this.disabled=false;this.hidden=false;this.parent=null;this.own="";this.classList={toggle:()=>{}}}
 set textContent(s){this.replaceChildren();this.own=String(s)}
 get textContent(){return this.own+this.children.map(x=>x.textContent).join("")}
 append(...items){for(const item of items){const x=typeof item==="string"?new T(item):item;if(x.parent)x.parent.children=x.parent.children.filter(y=>y!==x);x.parent=this;this.children.push(x);}}
 replaceChildren(...items){for(const c of this.children)c.parent=null;this.children=[];this.own="";this.append(...items)}
 setAttribute(k,v){this.attrs[k]=String(v)}
 get isConnected(){return this===root||Boolean(this.parent?.isConnected)}
}
class T extends E{constructor(s){super("#text");this.own=String(s)}}
const root=new E("root"), byId={};
for(const [id,tag] of Object.entries({region:"select",district:"input",age:"input",result:"div",search:"button"})){byId[id]=new E(tag);root.append(byId[id]);}
const menu=["benefit","parking","center"].map(type=>{const b=new E("button");b.dataset.type=type;root.append(b);return b});
globalThis.document={createElement:t=>new E(t),createTextNode:s=>new T(s),getElementById:id=>byId[id],querySelectorAll:()=>menu};
globalThis.location={search:""};
const fixture={"서비스ID":"1","서비스명":"서울 아동 돌봄","소관기관명":"서울특별시 성북구","지원대상":"만 6세 이하 아동","선정기준":"소득 기준 확인","지원내용":"공식 지원 내용","신청기한":"기간 확인","상세조회URL":"https://plus.gov.kr/service/1"};
let mode="duplicate",calls=0;
globalThis.fetch=async url=>{
 const u=new URL(url);calls++;assert.equal(u.searchParams.get("perPage"),"100");
 const n=Number(u.searchParams.get("page"));
 if(mode==="page2Down"&&n===2)return new Response("{}",{status:503});
 if(mode==="failure")return new Response("{}",{status:503});
 const first=Array.from({length:100},(_,i)=>({...fixture,"서비스ID":String(i+1),"서비스명":i?"사업 "+(i+1):fixture["서비스명"]}));
 if(mode==="legacy")return Response.json({status:"OK",totalCount:10855,received:5,data:first.slice(0,5)});
 const data=mode==="multiple"&&n===2?[{...fixture,"서비스ID":"101","서비스명":"가족 지원"}]:first;
 return Response.json({status:"OK",totalCount:101,data,...(mode==="multiple"?{page:n}:{})});
};
const path=new URL("./.temp-app-test.mjs",import.meta.url);
const html=await readFile(new URL("./index.html",import.meta.url),"utf8");
await writeFile(path,html.split('<script type="module">')[1].split("</script>")[0]);
try{
 await import(path.href);
 const results=byId.result;
 const walk=(el)=>[el,...el.children.flatMap(walk)];
 const find=(tag,exact)=>walk(results).find(x=>x.tag===tag&&x.textContent===exact);
 const contains=s=>assert(results.textContent.includes(s),s);
 const tick=()=>new Promise(r=>setTimeout(r,10));
 const open=async()=>{byId.region.value="서울";byId.district.value="성북구";byId.age.value="4";menu[0].onclick();await byId.search.onclick();await tick()};
 await open();contains("서울 아동 돌봄");contains("소득 기준 확인");
 assert.equal(find("a","공식 안내 열기").href,"https://plus.gov.kr/service/1");
 const kw=walk(results).find(x=>x.id==="benefit-keyword");kw.value="없는검색어";kw.oninput();contains("현재 확인한 목록에서 0건");kw.value="";kw.oninput();
 await find("button","다음 사업 불러오기").onclick();await tick();contains("서버가 동일 페이지를 반환했습니다.");assert(find("button","다음 사업 불러오기").disabled);
 mode="multiple";await open();await find("button","전체 사업 이어서 검색").onclick();await tick();contains("전체 목록 조회 완료");
 const filter=walk(results).find(x=>x.id==="benefit-keyword");filter.value="가족 지원";filter.oninput();contains("가족 지원");
 mode="legacy";await open();contains("전체 10,855건 중 5건 확인");contains("일부 목록만 조회됨");
 assert.equal(walk(results).filter(x=>x.tag==="article").length,5);
 assert(find("button","다음 사업 불러오기").disabled);
 assert(find("button","전체 사업 이어서 검색").disabled);
 assert(!results.textContent.includes("전체 목록 조회 완료"));
 mode="failure";await open();contains("HTTP 503");assert(find("a","복지로"));
 assert(!results.textContent.includes("0건 확인"));assert(find("button","다시 불러오기"));
 assert.equal(find("a","정부24 혜택알리미 열기").href,"https://plus.gov.kr/portal/benefitV2/");
 mode="legacy";await find("button","다시 불러오기").onclick();await tick();contains("일부 목록만 조회됨");
 menu[1].onclick();await byId.search.onclick();assert(decodeURIComponent(find("a","네이버 지도 검색 결과 열기").href).includes("서울 성북구 공영주차장"));
 byId.age.value="-1";await byId.search.onclick();contains("만 나이는 0 이상의 정수로 입력해 주세요.");
 assert.equal(calls,7);
 mode="page2Down";await open();contains("불러온 100건 중 20건 표시");
 await find("button","결과 더 보기").onclick();contains("불러온 100건 중 40건 표시");
 assert.equal(walk(results).filter(x=>x.tag==="article").length,40);
 await find("button","다음 사업 불러오기").onclick();contains("HTTP 503");
 assert.equal(walk(results).filter(x=>x.tag==="article").length,40);
 assert.equal(walk(results).find(x=>x.id==="benefit-keyword").hidden,false);
 mode="multiple";await find("button","다시 불러오기").onclick();contains("전체 목록 조회 완료");
 contains("불러온 101건 중 40건 표시");
 console.log("PASS: DOM event harness — official details, keyword, duplicate page, complete pagination, failure fallback, map routing, invalid age");
}finally{await unlink(path)}
