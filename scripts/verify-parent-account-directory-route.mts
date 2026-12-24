import assert from "node:assert/strict";
process.env.NEXT_PUBLIC_SUPABASE_URL="https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_test_fixture";
process.env.KSI_SUPABASE_ADMIN_KEY="sb_secret_test_fixture";
const id=(n:number)=>"20000000-0000-4000-8000-"+String(n).padStart(12,"0");
const [school,learner,contact,user]=[1,2,3,4].map(id);
const calls:{path:string;method:string;body:Record<string,unknown>}[]=[];
const original=globalThis.fetch;
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{"Content-Type":"application/json"}});
let registrationFails=false;
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 assert.equal(url.hostname,"example.supabase.co");
 const method=init?.method??"GET";const body=JSON.parse(typeof init?.body==="string"?init.body:"{}");
 calls.push({path:url.pathname,method,body});
 if(url.pathname.endsWith("/rpc/remember_school_assigned_login")){assert.equal(body.school_id,school);assert.equal(body.p_kind,"parent");assert.equal(body.p_account,user);assert.equal(typeof body.temporary_password,"string");return json(true);}
 if(url.pathname.endsWith("/rpc/get_learning_family_setup"))return json({learners:[{id:learner}],parents:[]});
 if(url.pathname.endsWith("/auth/v1/admin/users")&&method==="POST"){
  assert.equal(body.app_metadata.ksi_parent_school,school);
  return json({id:user,email:body.email,aud:"authenticated",role:"authenticated",app_metadata:body.app_metadata,user_metadata:{},created_at:"2026-01-01T00:00:00Z"});
 }
 if(url.pathname.endsWith("/rpc/register_learning_parent_with_directory")){
   assert.equal(body.school_id,school);assert.equal(body.parent_id,user);assert.deepEqual(body.learner_ids,[learner]);assert.ok(body.p_input);
   return registrationFails?json({message:"A matching family contact already exists.",code:"22023"},400):json(null);
 }
 if(url.pathname.endsWith("/rpc/register_learning_parent_from_directory")||url.pathname.endsWith("/rpc/register_learning_parent_replacement_from_directory")){
  assert.equal(body.school_id,school);assert.equal(body.directory_id,contact);assert.equal(body.parent_id,user);assert.deepEqual(body.learner_ids,[learner]);
  return registrationFails?json({message:"Contact changed",code:"22023"},400):json(null);
 }
 if(url.pathname.endsWith("/auth/v1/admin/users/"+user)&&method==="DELETE")return json({});
 throw new Error("Unexpected simulated call "+url.pathname);
};
try{
 const {POST}=await import("../app/api/learning/parent-account/route");
 const cmd={action:"issue",schoolId:school,parentName:"Synthetic guardian",handle:"synthetic",learnerIds:[learner],directoryId:contact};
 const post=(body:unknown,auth=true)=>POST(new Request("https://example.invalid",{method:"POST",headers:auth?{Authorization:"Bearer synthetic","Content-Type":"application/json"}:{"Content-Type":"application/json"},body:JSON.stringify(body)}));
 assert.equal((await post(cmd,false)).status,401);
 assert.equal((await post({...cmd,replaceRevoked:true,directoryId:undefined})).status,400);
 assert.equal((await post({...cmd,replaceRevoked:"yes"})).status,400);
 assert.equal(calls.length,0);
 assert.equal((await post(cmd)).status,200);
 assert.ok(calls.some(c=>c.path.endsWith("/register_learning_parent_from_directory")));
 calls.length=0;
 const response=await post({...cmd,replaceRevoked:true});assert.equal(response.status,200);assert.equal(response.headers.get("cache-control"),"private, no-store");
 assert.ok(calls.some(c=>c.path.endsWith("/register_learning_parent_replacement_from_directory")));
 assert.ok(!calls.some(c=>c.path.endsWith("/register_learning_parent_from_directory")));
 calls.length=0;registrationFails=true;
 assert.equal((await post({...cmd,replaceRevoked:true})).status,409);
 assert.ok(calls.some(c=>c.method==="DELETE"&&c.path.endsWith("/"+user)));
 calls.length=0;registrationFails=false;
 const newCmd={...cmd,directoryId:undefined,newDirectory:{id:"",name:cmd.parentName,active:true,links:[{learnerId:learner,relationship:"mother"}]}};
 assert.equal((await post({...newCmd,directoryId:contact})).status,400);
 assert.equal((await post({...newCmd,learnerIds:[id(99)]})).status,400);
 assert.equal(calls.length,0);
 const issued=await post(newCmd);assert.equal(issued.status,200);assert.equal(issued.headers.get("cache-control"),"private, no-store");const issuedBody=await issued.json();assert.ok(issuedBody.temporaryPassword);assert.equal(issuedBody.registerSaved,true);
 assert.ok(calls.some(c=>c.path.endsWith("/register_learning_parent_with_directory")));
 calls.length=0;registrationFails=true;
 const duplicate=await post(newCmd);assert.equal(duplicate.status,409);assert.match((await duplicate.json()).error,/matching parent already exists/i);
 assert.ok(calls.some(c=>c.method==="DELETE"&&c.path.endsWith("/"+user)));
 console.log("Parent login route: normal issue vs explicit verified-contact replacement, rejects missing/incorrect replacement flag, no-store credentials, provisional identity cleanup on failed registration.");
}finally{globalThis.fetch=original;}
