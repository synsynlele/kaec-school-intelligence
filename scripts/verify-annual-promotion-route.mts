import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test_fixture";
const id=(n:number)=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [school,source,request,learner]=[1,2,3,4].map(id);
const original=globalThis.fetch;const calls:{path:string;body:Record<string,unknown>}[]=[];let denied=false;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 assert.equal(url.hostname,"example.supabase.co");
 const body=JSON.parse(String(init?.body));
 calls.push({path:url.pathname,body});
 assert.equal(body.school_id,school);
 assert.equal(new Headers(init?.headers).get("authorization"),"Bearer synthetic");
 return denied?json({message:"School administrator access is required.",code:"42501"},400):json({completed:true});
};
try{
 const {POST}=await import("../app/api/learning/annual-promotion/route");
 const post=(body:unknown,auth=true)=>POST(new Request("https://example.invalid",{method:"POST",headers:auth?{Authorization:"Bearer synthetic","Content-Type":"application/json"}:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
 const cmd={schoolId:school,action:"apply",sourceClass:source,requestId:request,decisions:[{studentId:learner,decision:"continue",destination:"JSS2"}],confirmed:true,actor:"spoof"};
 assert.equal((await post(cmd,false)).status,401);
 assert.equal((await post({...cmd,confirmed:false})).status,400);
 assert.equal((await post({...cmd,decisions:[]})).status,400);
 assert.equal(calls.length,0);
 assert.equal((await post({schoolId:school,action:"list"})).status,200);assert.ok(calls[0].path.endsWith("/list_school_promotion_classes"));
 assert.equal((await post({schoolId:school,action:"preview",sourceClass:source})).status,200);assert.ok(calls[1].path.endsWith("/preview_school_promotion"));
 const ok=await post(cmd);assert.equal(ok.status,200);assert.equal(ok.headers.get("cache-control"),"private, no-store");assert.ok(calls[2].path.endsWith("/apply_school_promotion"));assert.equal(calls[2].body.confirmed,true);assert.equal(calls[2].body.request_id,request);assert.equal("actor" in calls[2].body,false);
 denied=true;assert.equal((await post(cmd)).status,403);
 console.log("Promotion route: signed-in actor, read-only preview/list, explicit confirmation, bounded decisions, exact retry ID and no-store.");
}finally{globalThis.fetch=original;}
