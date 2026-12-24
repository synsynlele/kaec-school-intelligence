import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture";
process.env.KHPOS_ROSTER_ORIGIN="https://example-khpos.invalid";
process.env.KSI_ROSTER_BRIDGE_KEY="synthetic-bridge-key-only-for-test-do-not-use";
const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const workspace=id(1),school=id(2),parentId=id(3),remoteParent=id(4),student=id(5),remoteStudent=id(6),other=id(7),remoteOther=id(8);
const links=[{id:student,school,learner:remoteStudent,name:"Synthetic learner one"},{id:other,school,learner:remoteOther,name:"Synthetic learner two"}];
type Mode="valid"|"stale"|"registry-missing"|"mapping-changed"|"foreign-workspace"|"source-denied"|"partial"|"duplicate"|"foreign-response"|"invalid-money"|"unlinked"|"legacy-source"|"attendance-foreign"|"attendance-partial";
let mode:Mode="valid";
const calls:{name:string;body:Record<string,unknown>}[]=[];
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
const registry=()=>({workspace:mode==="foreign-workspace"?id(99):workspace,parentId,
 remoteParents:[{school,parent:remoteParent}],learners:mode==="unlinked"?[]:links.map(link=>({id:link.id,school:link.school,learner:mode==="mapping-changed"&&link.id===student?id(95):link.learner}))});
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 const body=JSON.parse(typeof init?.body==="string"?init.body:"{}");
 const name=url.pathname.split("/").pop()!;
 calls.push({name,body});
 if(url.hostname==="example.supabase.co"){
  if(name==="get_my_parent_fee_links")return json(mode==="stale"?null:{workspace,learners:mode==="unlinked"?[]:links});
  if(name==="get_my_parent_registry_context")return json(mode==="stale"||mode==="registry-missing"?null:registry());
  throw new Error("Unexpected synthetic RPC");
 }
 assert.equal(url.hostname,"example-khpos.invalid");
 assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+process.env.KSI_ROSTER_BRIDGE_KEY);
 assert.equal(body.workspace,workspace);
 if(name==="parent-fees"){
   assert.equal(body.parentId,parentId);
   assert.deepEqual(body.parents,[{school,parent:remoteParent}]);
   assert(body.learners.every((link:{id:string;school:string;learner:string})=>links.some(l=>l.id===link.id&&l.school===link.school&&l.learner===link.learner)));
   assert(body.learners.every((link:Record<string,unknown>)=>!Object.hasOwn(link,"name")&&!Object.hasOwn(link,"parent")));
   assert.equal(new Headers(init?.headers).get("x-khpos-fee-scope"),"parent-learner-v1");
   if(mode==="source-denied")return json({error:"Scope unavailable"},403);
   const proofHeaders: Record<string,string>=mode==="legacy-source"?{}:{"X-KHPOS-Fee-Scope":"parent-learner-v1"};
   if(body.receipt)return new Response("%PDF-1.4 synthetic receipt",{headers:{"Content-Type":"application/pdf",...proofHeaders}});
   const rows=body.learners.map((link:{id:string})=>({id:link.id,total:100000,paid:20000,outstanding:80000,name:"Untrusted source name",schoolId:id(99)}));
   if(mode==="partial")rows.pop();
   if(mode==="duplicate")rows[1]=rows[0];
   if(mode==="foreign-response")rows[1]={...rows[1],id:id(99)};
   if(mode==="invalid-money")rows[0].outstanding=-1;
   return new Response(JSON.stringify({fees:rows}),{headers:{"Content-Type":"application/json",...proofHeaders}});
 }
 if(name==="parent-attendance"||name==="parent-attendance-history"){
   assert.equal(new Headers(init?.headers).get("x-khpos-attendance-scope"),"parent-learner-v1");
   assert.equal(body.parentId,parentId);assert.deepEqual(body.parents,[{school,parent:remoteParent}]);
   assert.deepEqual(body.learners,links.map(({id,school,learner})=>({id,school,learner})));
   if(mode==="source-denied")return json(null,403);
   const proofHeaders:Record<string,string>=mode==="legacy-source"?{}:{"X-KHPOS-Attendance-Scope":"parent-learner-v1"};
   if(name==="parent-attendance"){
     const notices=[{id:student,day:"2026-12-22",status:"absent",name:"Untrusted"}];
     if(mode==="attendance-foreign")notices.push({id:id(99),day:"2026-12-22",status:"absent",name:"Foreign"});
     return new Response(JSON.stringify({notices}),{headers:{"Content-Type":"application/json",...proofHeaders}});
   }
   const historyRows=[{id:student,from:"2026-12-21",to:"2026-12-22",term:{name:"First Term",session:"2026/2027"},fallback:false,days:[{day:"2026-12-22",status:"present",privateNote:"not forwarded"}]},{id:other,from:"2026-12-21",to:"2026-12-22",term:null,fallback:false,days:[]}];
   if(mode==="attendance-foreign")historyRows[1].id=id(99);
   if(mode==="attendance-partial")historyRows.pop();
   return new Response(JSON.stringify({today:"2026-12-22",anchor:"2026-12-22",learners:historyRows}),{headers:{"Content-Type":"application/json",...proofHeaders}});
 }
 throw Error("Unexpected source endpoint");
};
const {GET}=await import("../app/api/learning/parent-fees/route");
const {GET:attendance}=await import("../app/api/learning/parent-attendance/route");
const {GET:history}=await import("../app/api/learning/parent-attendance-history/route");
const request=(path:string,auth=true)=>new Request("http://localhost/api/learning/"+path,{headers:auth?{Authorization:"Bearer synthetic-auth"}:{}});
const invoke=(query="",auth=true)=>GET(request("parent-fees"+query,auth));
assert.equal((await invoke("",false)).status,401);assert.equal(calls.length,0);
assert.equal((await invoke("?receipt="+id(99))).status,404);assert(!calls.some(c=>c.name==="parent-fees"));
const live=await invoke("?workspace="+id(99)+"&parentId="+id(99));
assert.equal(live.status,200);assert.equal(live.headers.get("cache-control"),"private, no-store");
const payload=await live.json();
assert.deepEqual(payload.fees,[{id:student,name:links[0].name,paid:20000,total:100000,outstanding:80000},{id:other,name:links[1].name,paid:20000,total:100000,outstanding:80000}]);
const receipt=await invoke("?receipt="+student);assert.equal(receipt.status,200);assert.equal(receipt.headers.get("content-type"),"application/pdf");
assert((await receipt.text()).startsWith("%PDF-1.4"));
for(const scenario of ["stale","registry-missing","mapping-changed","foreign-workspace","unlinked"] as const){
 mode=scenario;const prior=calls.filter(c=>c.name==="parent-fees").length;
 assert([403,404,503].includes((await invoke()).status));
 assert.equal(calls.filter(c=>c.name==="parent-fees").length,prior,"No remote fee call for invalid local scope");
}
for(const scenario of ["source-denied","partial","duplicate","foreign-response","invalid-money","legacy-source"] as const){
 mode=scenario;const denied=await invoke();assert([404,503].includes(denied.status));assert.equal(await denied.json(),null);
}
mode="legacy-source";assert.equal((await invoke("?receipt="+student)).status,503);
mode="valid";
assert.deepEqual(await (await attendance(request("parent-attendance"))).json(),{notices:[{id:student,name:links[0].name,day:"2026-12-22",status:"absent"}]});
const historyResult=await (await history(request("parent-attendance-history?period=day&day=2026-12-22"))).json();
assert.equal(historyResult.learners.length,2);assert.deepEqual(historyResult.learners[0].history.days,[{day:"2026-12-22",status:"present"}]);assert.deepEqual(historyResult.learners[1].history.days,[]);
for(const issue of ["source-denied","legacy-source","attendance-foreign"] as const){
 mode=issue;assert([404,503].includes((await attendance(request("parent-attendance"))).status));assert([404,503].includes((await history(request("parent-attendance-history"))).status));
}
mode="attendance-partial";assert.equal((await history(request("parent-attendance-history"))).status,503);
for(const issue of ["registry-missing","mapping-changed","foreign-workspace","unlinked"] as const){
 mode=issue;const count=calls.filter(c=>c.name.startsWith("parent-attendance")).length;assert([403,404,503].includes((await attendance(request("parent-attendance"))).status));assert([403,404,503].includes((await history(request("parent-attendance-history"))).status));assert.equal(calls.filter(c=>c.name.startsWith("parent-attendance")).length,count);
}
mode="stale";
const prior=calls.filter(c=>c.name.startsWith("parent-attendance")).length;
assert.equal((await attendance(request("parent-attendance"))).status,403);
assert.equal((await history(request("parent-attendance-history"))).status,403);
assert.equal(calls.filter(c=>c.name.startsWith("parent-attendance")).length,prior);
console.log("Parent bridge route PASS: fresh server parent proof, exact learner tuple and own receipt; no raw names/foreign IDs, stale/missing/changed scope no source call, denied/partial/malformed and old unversioned source totals/PDF unavailable; guarded attendance requires same proof and marker, rejects foreign/partial/unavailable records and stale context.");
