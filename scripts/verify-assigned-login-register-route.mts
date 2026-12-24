import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test_fixture";
process.env.KSI_SUPABASE_ADMIN_KEY="sb_secret_test_fixture";
const school="20000000-0000-4000-8000-000000000001",actor="20000000-0000-4000-8000-000000000002";
const original=globalThis.fetch;
let denied=false,invalidUser=false,called=0;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 assert.equal(url.hostname,"example.supabase.co");
 if(url.pathname.endsWith("/auth/v1/user"))return invalidUser?json({message:"Invalid token"},401):json({id:actor,aud:"authenticated",role:"authenticated",user_metadata:{},app_metadata:{}});
 if(url.pathname.endsWith("/rpc/get_school_assigned_logins")){
  called++;
  const body=JSON.parse(String(init?.body));assert.equal(body.p_actor,actor);assert.equal(body.school_id,school);assert.equal(body.p_kind,"parent");
  assert.notEqual(new Headers(init?.headers).get("apikey"),"sb_publishable_test_fixture");
  return denied?json({message:"School administrator access required",code:"42501"},400):json([{id:actor,password:"SyntheticOnly1!",expiresAt:"2027-01-01"}]);
 }
 throw new Error("Unexpected simulated operation");
};
try{
 const {POST}=await import("../app/api/learning/assigned-login-register/route");
 const post=(body:unknown,auth=true)=>POST(new Request("https://example.invalid",{method:"POST",headers:auth?{Authorization:"Bearer test-token","Content-Type":"application/json"}:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
 assert.equal((await post({schoolId:school,kind:"parent"},false)).status,401);
 assert.equal((await post({schoolId:school,kind:"other"})).status,400);
 invalidUser=true;assert.equal((await post({schoolId:school,kind:"parent"})).status,401);assert.equal(called,0);
 invalidUser=false;const result=await post({schoolId:school,kind:"parent",p_actor:"spoofed"});assert.equal(result.status,200);assert.equal(result.headers.get("cache-control"),"private, no-store");assert.equal((await result.json()).assigned.length,1);
 denied=true;const bad=await post({schoolId:school,kind:"parent"});assert.equal(bad.status,403);assert.doesNotMatch(await bad.text(),/SyntheticOnly1!/);
 console.log("Assigned register route verifies bearer identity, ignores spoofed actor, service-only scoped RPC, no-store, no credentials on denial.");
}finally{globalThis.fetch=original;}
