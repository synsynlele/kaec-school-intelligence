import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const origin="http://127.0.0.1:3427";
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,label,timeout=30000){
 const end=Date.now()+timeout;
 let last;
 while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await delay(100);}
 throw new Error(label+" timed out"+(last?": "+last.message:""));
}
function browserPath(){
 for(const name of ["google-chrome","chromium","chromium-browser"]){
  try{return execFileSync("which",[name],{encoding:"utf8"}).trim();}catch{}
 }
 throw new Error("Chrome/Chromium is required for the responsive portal browser test.");
}
const profile=await mkdtemp(join(tmpdir(),"ksi-cbt-gradebook-browser-"));
const server=spawn("npm",["run","start","--","--hostname","127.0.0.1","--port","3427"],{stdio:"inherit",detached:true});
let chrome,ws;
try{
 await until(async()=>{const r=await fetch(origin+"/parent");return r.ok;},"Next server startup");
 chrome=spawn(browserPath(),["--headless=new","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--no-first-run","--no-default-browser-check","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:"ignore"});
 const port=await until(async()=>Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chrome startup");
 const tabs=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
 const tab=tabs.find(t=>t.type==="page");
 assert(tab?.webSocketDebuggerUrl);
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
 let seq=0;
 const pending=new Map();
 ws.addEventListener("message",ev=>{
  const msg=JSON.parse(ev.data);
  if(msg.id&&pending.has(msg.id)){
   const {resolve,reject,timer}=pending.get(msg.id);
   clearTimeout(timer);pending.delete(msg.id);
   if(msg.error)reject(new Error(JSON.stringify(msg.error)));else resolve(msg.result);
  }
 });
 function call(method,params={}){
  return new Promise((resolve,reject)=>{
   const id=++seq;
   const timer=setTimeout(()=>{pending.delete(id);reject(new Error(method+" timed out"));},15000);
   pending.set(id,{resolve,reject,timer});
   ws.send(JSON.stringify({id,method,params}));
  });
 }
 async function evaluate(expression){
  const result=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);
  return result.result.value;
 }
 await call("Page.enable");await call("Runtime.enable");
 // A fictional school sign-in and bounded API fixture; never calls a real school database.
 await call("Page.addScriptToEvaluateOnNewDocument",{source:`(()=>{
  if(location.origin!==${JSON.stringify(origin)})return;
  const userId="00000000-0000-4000-8000-000000000001",schoolId="00000000-0000-4000-8000-000000000090",classId="00000000-0000-4000-8000-000000000092",subjectId="00000000-0000-4000-8000-000000000093",learnerId="00000000-0000-4000-8000-000000000117";
  const user={id:userId,aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"email"},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
  const exp=Math.floor(Date.now()/1000)+3600;
  const jwt=btoa(JSON.stringify({alg:"HS256",typ:"JWT"}))+"."+btoa(JSON.stringify({sub:userId,exp,role:"authenticated",aud:"authenticated"}))+".fixture";
  localStorage.setItem("sb-example-auth-token",JSON.stringify({access_token:jwt,refresh_token:"fixture",expires_at:exp,expires_in:3600,token_type:"bearer",user}));
  const name="Synthetic School", school={id:schoolId,name,workspace_type:"school",access_status:"active",logo_url:null};
  const source={source_id:"fixture-cbt",title:"Synthetic term test",kind:"test",possible:5};
  const preview={source,destination_max:25,rows:[{learner_id:learnerId,state:"ready",revision:{earned:3,possible:5},mark:15,existing:null}]};
  window.__ksiTermRequests=[];window.__ksiConfirmations=[];window.confirm=message=>{window.__ksiConfirmations.push(message);return true;};
  const original=window.fetch.bind(window);
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
  window.fetch=async(input,init)=>{
   const url=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url,location.href);
   if(url.hostname.endsWith(".supabase.co")){
    const rpc=url.pathname.split("/").pop(), body=JSON.parse(init?.body??"{}");
    if(rpc==="user")return json(user);
    if(rpc==="get_my_school_memberships")return json([{workspace_id:schoolId,workspace_name:name,access_status:"active",member_role:"owner",member_status:"active"}]);
    if(rpc==="profiles")return json({id:userId,display_name:"Synthetic Teacher",email:user.email,default_workspace_id:schoolId});
    if(rpc==="workspace_members")return json({role:"owner",status:"active"});
    if(rpc==="platform_access_admins")return json(null);
    if(rpc==="workspaces")return json(school);
    if(rpc==="classes")return json([{id:classId,workspace_id:schoolId,name:"JSS 2",academic_session:"2026/2027",active:true}]);
    if(rpc==="subjects")return json([{id:subjectId,name:"Mathematics"}]);
    if(rpc==="get_learning_school_mastery_policy")return json({school_id:schoolId,school_name:name,configured:true,progressing_at:50,revision:1,preset:"kns",can_configure:true});
    if(rpc==="get_learning_subject_gradebook")return json({can_publish:true,subjects:[{id:subjectId,name:"Mathematics",sheet:{maxima:{objective:25,subjective:25,critical_thinking:25,project:25},marks:{[learnerId]:{objective:window.__ksiImported?15:null,subjective:15,critical_thinking:15,project:15}}}}],learners:[{id:learnerId,name:"Synthetic learner",subjects:[subjectId]}]});
    if(["list_learning_cbt_gradebook_sources","preview_learning_cbt_gradebook_transfer","apply_learning_cbt_gradebook_transfer","approve_learning_subject_gradebook_with_policy"].includes(rpc)){
     window.__ksiTermRequests.push([rpc,body]);
     if(body.school_id!==schoolId||body.target_class!==classId||body.target_subject!==subjectId||body.school_term!=="Second Term"||body.report_period!=="midterm")return json({message:"Wrong transfer scope"},403);
     if(rpc==="list_learning_cbt_gradebook_sources")return json([source]);
     if(rpc==="preview_learning_cbt_gradebook_transfer")return json(preview);
     if(rpc==="apply_learning_cbt_gradebook_transfer"&&body.reviewed_preview?.rows[0].mark===15&&body.selected_source===source.source_id){window.__ksiImported=true;return json({imported:1,request_id:body.request_id});}
     return json({message:"Invalid reviewed preview"},409);
    }
    return json([]);
   }
   return original(input,init);
  };
 })();`});
 async function navigate(path){
  await call("Page.navigate",{url:origin+path});
  await until(()=>evaluate("document.readyState === 'complete'"),"Document loading");
 }
 async function size(width,height=900){
  await call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
 }
 // A separate synthetic gradebook fixture tests only the reviewed CBT transfer.
 for(const width of [390,1440]){
   await size(width,667);await navigate("/assessment/class-results?fixture=term-transfer");
   await until(()=>evaluate("document.querySelector('select[name=class]')?.options.length>1"),"Gradebook transfer class options");
   await evaluate(`(()=>{const form=document.querySelector('form'), cls=form.querySelector('select[name=class]'), term=form.querySelector('select[name=term]');cls.selectedIndex=1;cls.dispatchEvent(new Event('change',{bubbles:true}));term.value='Second Term';term.dispatchEvent(new Event('change',{bubbles:true}));form.querySelector('button').click();})()`);
   await until(()=>evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Mathematics')"),"Class loaded");
   await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Mathematics').click()");
   await until(()=>evaluate("document.body.textContent.includes('Import CBT objective marks')"),"Saved objective maximum unlocks transfer");
   await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Find matching CBTs').click()");
   await until(()=>evaluate(`document.querySelector('[aria-label="Import CBT objective marks"] select')?.options.length===2`),"Verified source options");
   await evaluate(`(()=>{const s=document.querySelector('[aria-label="Import CBT objective marks"] select');s.selectedIndex=1;s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
   await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Review transfer').click()");
   await until(()=>evaluate("document.body.textContent.includes('Ready to import')"),"Reviewed converted marks");
   assert(await evaluate(`document.body.textContent.includes('3/5')&&document.querySelector('[aria-label="CBT transfer preview"]').textContent.includes('15')`),"Raw and converted marks visible");
   assert(await evaluate("!window.__ksiTermRequests.some(c=>c[0]==='apply_learning_cbt_gradebook_transfer')"),"Preview does not write");
   await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Confirm import 1 objective marks').click()");
   await until(()=>evaluate("document.body.textContent.includes('1 CBT objective marks imported')"),"Confirmed import success");
   assert(await evaluate("window.__ksiConfirmations.some(c=>c.includes('blank Class Results cells only'))"));
   assert(await evaluate("!window.__ksiTermRequests.some(c=>c[0]==='approve_learning_subject_gradebook_with_policy')"),"No publication during transfer");
   assert(await evaluate("document.documentElement.scrollWidth<=window.innerWidth"),"Transfer screen fits viewport");
 }
 console.log("CBT transfer browser: explicit preview, confirmation, no publication, and 390/1440 px layout passed.");
}finally{
 ws?.close();chrome?.kill("SIGTERM");
 try{process.kill(-server.pid,"SIGTERM");}catch{}
 await delay(300);await rm(profile,{recursive:true,force:true}).catch(()=>{});
}
