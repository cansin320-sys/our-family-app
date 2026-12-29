// Normalize only explicitly known constraints; unknowns are never eligibility decisions.
export function filterBenefits(items,{region="",district="",age=null}={}){
 if(!Array.isArray(items)) throw new TypeError("Invalid benefit list");
 const n=age===null||age===""?null:Number(age);
 const districts=district.trim().split(/\s+/).filter(Boolean);
 const matchesDistrict=x=>!x.district||districts.includes(x.district);
 if(n!==null&&(!Number.isInteger(n)||n<0)) throw new TypeError("Invalid age");
 return items.filter(x=>{
  if(!x||typeof x!=="object") return false;
  if(region&&x.region&&x.region!=="전국"&&x.region!==region)return false;
  if(districts.length&&!matchesDistrict(x))return false;
  if(n!==null&&Number.isFinite(x.minAge)&&n<x.minAge)return false;
  if(n!==null&&Number.isFinite(x.maxAge)&&n>x.maxAge)return false;
  return true;
 }).map(x=>({...x,matchStatus:region&&(x.region===region||x.region==="전국")&&matchesDistrict(x)&&n!==null&&Number.isFinite(x.minAge)&&Number.isFinite(x.maxAge)?"관련 사업":"추가 확인",eligibility:"공식 자격 조건 확인 필요"}));
}
