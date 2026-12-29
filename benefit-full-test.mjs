// Regression: the reported 10,860 total is simulated, not fetched live.
import assert from "node:assert/strict";
import {fetchBenefitPage,mergePage,rankBenefits,PAGE_SIZE} from "./benefit-live.mjs";
import {handleRequest} from "./worker/benefit-worker.mjs";
import {filterBenefits} from "./benefit-filter.mjs";

const size=10860;
const env={BENEFIT_API_KEY:"test-only"};
const fixtures=Array.from({length:size},(_,i)=>({
  "서비스ID":String(i+1),
  "서비스명":`일반 지원사업 ${i+1}`,
  "소관기관명":"중앙부처",
  "지원대상":"공식 조건 확인"
}));
fixtures[202]={...fixtures[202],"서비스명":"성북구 아동 돌봄","소관기관명":"서울특별시 성북구","지원대상":"만 6세 이하 아동"};
fixtures[703]={...fixtures[703],"서비스명":"대구 아동 돌봄","소관기관명":"대구광역시","지원대상":"만 6세 이하 아동"};
fixtures[3004]={...fixtures[3004],"서비스명":"울산 동구 아동 돌봄","소관기관명":"울산광역시 동구","지원대상":"만 6세 이하 아동"};
fixtures[10859]={...fixtures[10859],"서비스명":"전국 양육 지원","서비스목적요약":"양육 지원","지원대상":"만 3세 이하 아동"};
let calls=0;
const fakeUpstream=async url=>{
  const u=new URL(url),page=Number(u.searchParams.get("page")),perPage=Number(u.searchParams.get("perPage"));
  calls++;
  assert.equal(perPage,PAGE_SIZE);
  assert.equal(u.pathname,"/api/gov24/v3/serviceList");
  const rows=fixtures.slice((page-1)*perPage,page*perPage);
  return Response.json({page,perPage,totalCount:size,currentCount:rows.length,data:rows});
};
const fakeWorker=(url)=>handleRequest(new Request(url),env,fakeUpstream);
let complete=[],page=1;
while(complete.length<size){
  const result=await fetchBenefitPage(page,fakeWorker);
  assert.equal(result.page,page);
  assert.equal(result.total,size);
  const merged=mergePage(complete,result.rows);
  assert.equal(merged.added,Math.min(PAGE_SIZE,size-complete.length));
  complete=merged.rows;
  page++;
}
assert.equal(calls,109);
assert.equal(complete.length,size);
assert.equal(new Set(complete.map(x=>x["서비스ID"])).size,size);
assert.equal(complete[0]["서비스ID"],"1");
assert.equal(complete.at(-1)["서비스ID"],String(size));
for(const age of [3,4]){
  const local=rankBenefits(complete,{region:"서울",district:"성북구 장위동",age,keyword:"아동 돌봄"});
  assert.equal(local[0].row["서비스명"],"성북구 아동 돌봄");
  assert(local[0].tags.includes("상세 지역 기관"));
  assert(local.some(x=>x.row["서비스명"]==="대구 아동 돌봄"&&x.tags.includes("타 지역 기관")));
}
assert.equal(rankBenefits(complete,{region:"대구",age:4,keyword:"아동 돌봄"})[0].row["서비스명"],"대구 아동 돌봄");
assert.equal(rankBenefits(complete,{region:"울산",district:"동구",age:3,keyword:"아동 돌봄"})[0].row["서비스명"],"울산 동구 아동 돌봄");
assert.equal(rankBenefits(complete,{region:"서울",age:3,keyword:"양육 지원"})[0].row["서비스ID"],String(size));
assert(rankBenefits(complete,{region:"서울",age:3,keyword:"양육 지원"})[0].tags.includes("연령 문구 확인"));
assert(!rankBenefits(complete,{region:"서울",age:4,keyword:"양육 지원"})[0].tags.includes("연령 문구 확인"));

// District names can overlap across cities, or be suffixes of longer names.
const agencies=["대구광역시 동구","울산광역시 동구","서울특별시 강동구"].map(소관기관명=>({소관기관명}));
const sameName=rankBenefits(agencies,{region:"울산",district:"동구"});
assert.equal(sameName.length,3);
assert.deepEqual(sameName.filter(x=>x.tags.includes("상세 지역 기관")).map(x=>x.row),[agencies[1]]);
assert(!rankBenefits(agencies,{region:"서울",district:"동구"}).some(x=>x.tags.includes("상세 지역 기관")));
const demo=[{region:"서울",district:"성북구",minAge:0,maxAge:5}];
assert.equal(filterBenefits(demo,{region:"서울",district:"성북구 장위동",age:3})[0].matchStatus,"관련 사업");
assert.equal(filterBenefits(demo,{region:"서울",district:"강북구",age:3}).length,0);
for(const [지원대상,expected] of [
  ["만 5세 이상 8세 이하",[5,6,7,8]],
  ["3~5세",[3,4,5]],
  ["만 3세 ~ 만 5세 미만",[3,4]],
  ["만 3세 초과 만 6세 미만",[4,5]]
]){
  const ages=[2,3,4,5,6,7,8,9].filter(age=>rankBenefits([{서비스명:"아동 돌봄",지원대상}],{age})[0].tags.includes("연령 문구 확인"));
  assert.deepEqual(ages,expected,지원대상);
}

// Verify that incorrect metadata fails explicitly.
for(const [data,status] of [
  [{page:1,perPage:5,totalCount:size,data:fixtures.slice(0,5)},"UPSTREAM_PAGE_SIZE_MISMATCH"],
  [{page:1,perPage:100,totalCount:size,currentCount:6,data:fixtures.slice(0,5)},"UPSTREAM_COUNT_MISMATCH"],
  [{page:2,perPage:100,totalCount:size,data:[]},"UPSTREAM_PAGE_MISMATCH"]
]){
  const response=await handleRequest(new Request("https://test/?page=1&perPage=100"),env,async()=>Response.json(data));
  assert.equal(response.status,502);
  assert.equal((await response.json()).status,status);
}
console.log("PASS: simulated 10,860 unique records across 109 pages; Seoul/Seongbuk, Daegu, Ulsan/Dong-gu and ages 3/4; malformed upstream page metadata rejected");
