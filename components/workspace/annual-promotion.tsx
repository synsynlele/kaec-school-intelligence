"use client";

import { RecordPages } from "@/components/shared/record-pages";
import Link from "next/link";
import { useRef, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type PromotionClass={id:string;name:string;session:string;active:boolean;learnerCount:number;completed:boolean};
type Learner={id:string;name:string;reference:string|null;finalReport?:boolean;outcome?:string;destination?:string|null};
type Preview={sourceClass:string;sourceSession:string;targetSession:string;completed:boolean;yearEligible?:boolean;destinations?:{name:string;exists:boolean}[];learners:Learner[]};
type Decision={decision:"continue"|"graduate";destination:string};
const field="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 px-3 py-2 text-sm";
const button="min-h-11 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

// Suggestions are convenience only; an administrator explicitly assigns
// a destination or graduation to every learner, not a computed grade rule.
function suggestedDestination(source:string,destinations:NonNullable<Preview["destinations"]>) {
 const match=source.match(/^(JSS|SSS?|Primary|Nursery)\s*([1-6])$/i);
 if(!match)return "";
 const level=Number(match[2]);let next=match[1]+" "+(level+1);
 if(/^jss$/i.test(match[1])&&level===3)next="SS 1";
 const canonical=(s:string)=>s.toLowerCase().replace(/\s+/g,"").replace(/^sss/,"ss");
 return destinations.find(d=>canonical(d.name)===canonical(next))?.name??"";
}
export function AnnualPromotion({schoolId,onChanged}:{schoolId:string;onChanged:()=>void|Promise<void>}) {
 const [classes,setClasses]=useState<PromotionClass[]|null>(null);
 const [source,setSource]=useState("");
 const [preview,setPreview]=useState<Preview|null>(null);
 const [decisions,setDecisions]=useState<Record<string,Decision>>({});
 const [groupDestination,setGroupDestination]=useState("");
 const [confirmed,setConfirmed]=useState(false);
 const [busy,setBusy]=useState(false);
 const busyRef=useRef(false);
 const requestRef=useRef<{id:string;body:string}|null>(null);
 const [notice,setNotice]=useState("");
 async function api(action:"list"|"preview"|"apply",params:Record<string,unknown>={}) {
  const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
  if(!session)throw new Error("Sign in as a school administrator.");
  const response=await fetch("/api/learning/annual-promotion",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({schoolId,action,...params})});
  const body=await response.json();
  if(!response.ok)throw new Error(body.error??"Promotion is unavailable.");
  return body.result;
 }
 async function run(work:()=>Promise<void>){
  if(busyRef.current)return;
  busyRef.current=true;setBusy(true);setNotice("");
  try{await work();}catch(cause){setNotice(cause instanceof Error?cause.message:"The action could not be completed.");}
  finally{busyRef.current=false;setBusy(false);}
 }
 async function openClass(id:string){
  await run(async()=>{const next=await api("preview",{sourceClass:id}) as Preview;setPreview(next);setDecisions({});setConfirmed(false);requestRef.current=null;setGroupDestination(suggestedDestination(next.sourceClass,next.destinations??[]));});
 }
 const reviewed=preview?.learners.every(l=>decisions[l.id]?.decision==="graduate"||Boolean(decisions[l.id]?.destination))&&Boolean(preview.learners.length);
 const ready=Boolean(preview?.yearEligible&&preview.learners.length&&preview.learners.every(l=>l.finalReport));
 const remaining=preview?.learners.filter(l=>!l.finalReport).length??0;
 function setDecision(id:string,next:Decision|undefined) {
  setConfirmed(false);setDecisions(old=>{if(!next){const changed={...old};delete changed[id];return changed;}return {...old,[id]:next};});
 }
 async function apply(){
  if(!preview||preview.completed||!reviewed||!ready||!confirmed||busyRef.current)return;
  const graduating=preview.learners.filter(l=>decisions[l.id]?.decision==="graduate").length;
  if(!window.confirm(`Complete annual promotion for ${preview.sourceClass}, ${preview.sourceSession} → ${preview.targetSession}? ${preview.learners.length-graduating} continue and ${graduating} graduate into alumni. The previous class becomes historical. Confirm only after the academic year is finished.`))return;
  const payload=preview.learners.map(l=>({studentId:l.id,decision:decisions[l.id].decision,destination:decisions[l.id].decision==="continue"?decisions[l.id].destination:null}));
  const body=JSON.stringify({source,payload});
  if(!requestRef.current||requestRef.current.body!==body)requestRef.current={id:crypto.randomUUID(),body};
  const requestId=requestRef.current.id;
  await run(async()=>{const result=await api("apply",{sourceClass:source,requestId,decisions:payload,confirmed:true}) as Preview;setPreview(result);setConfirmed(false);setNotice("Promotion completed. Previous records are retained. Review new class subjects and manually sync the roster to KHP-OS.");try{setClasses(await api("list"));await onChanged();}catch{setNotice("Promotion completed. Refresh to view the new class roster.");}});
 }
 return <details className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
  <summary className="cursor-pointer text-base font-bold text-emerald-900">Annual promotion and graduation</summary>
  <p className="text-sm text-zinc-600">Review a class, decide its learners’ next classes or graduation, then complete promotion after the academic year ends. KSI keeps each learner’s identity, admission number and previous reports. New session subjects and teachers need review; KHP-OS roster synchronisation stays manual.</p>
  {!classes&&<button type="button" className={button} disabled={busy} onClick={()=>void run(async()=>setClasses(await api("list")))}>Open annual promotion</button>}
  {classes&&<>
   <label className="block text-sm font-semibold">Source class and academic session<select value={source} disabled={busy} className={field} onChange={e=>{setSource(e.target.value);setPreview(null);setDecisions({});setConfirmed(false);}}>
    <option value="">Choose class</option>{classes.filter(c=>c.completed||c.active).map(c=><option key={c.id} value={c.id}>{c.name} · {c.session} {c.completed?"(promotion history)":`(${c.learnerCount} active)`}</option>)}
   </select></label>
   <button type="button" className={button} disabled={!source||busy} onClick={()=>void openClass(source)}>Review class</button>
  </>}
  {notice&&<p role="status" className="rounded-lg bg-slate-50 p-3 text-sm">{notice}</p>}
  {preview&&<section className="space-y-3 rounded-xl border p-3">
   <h3 className="font-bold">{preview.sourceClass}: {preview.sourceSession} → {preview.targetSession}</h3>
   {preview.completed?<><p className="text-sm font-semibold text-emerald-800">Completed promotion history (read-only)</p>{<RecordPages items={preview.learners}  render={l=><div key={l.id} className="border-t py-2 text-sm"><strong>{l.name}</strong> · {l.outcome}{l.destination? " · "+l.destination:""}</div>} />}<Link href="/assessment/class-results" className="text-sm font-bold text-emerald-900 underline">View previous class results or download published reports</Link></>:<>
    <p className="text-sm">{preview.learners.length} active learners · {remaining} awaiting published Third Term terminal report(s).</p>
    {!ready&&<p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">You can review and plan now. Final promotion is blocked until the ending year, and every learner’s Third Term terminal report is published.</p>}
    {preview.learners.length>0&&<>
     <label className="block text-sm font-semibold">Set a destination for the class<select className={field} disabled={busy} value={groupDestination} onChange={e=>setGroupDestination(e.target.value)}><option value="">Choose next class</option>{preview.destinations?.map(d=><option key={d.name} value={d.name}>{d.name} · {d.exists?"existing":"create in next session"}</option>)}</select></label>
     <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!groupDestination||busy} onClick={()=>{setConfirmed(false);setDecisions(Object.fromEntries(preview.learners.map(l=>[l.id,{decision:"continue",destination:groupDestination}])));}}>Set destination for all</button>
      <button type="button" className="rounded-lg border px-3 py-2 text-sm font-bold" disabled={busy} onClick={()=>{if(window.confirm("Mark every learner for graduation review? Nothing is archived yet.")){setConfirmed(false);setDecisions(Object.fromEntries(preview.learners.map(l=>[l.id,{decision:"graduate",destination:""}])));}}}>Mark all for graduation review</button></div>
     <div className="divide-y">{<RecordPages items={preview.learners}  render={l=><div className="space-y-1 py-3 text-sm" key={l.id}>
       <strong>{l.name}</strong>{l.reference&&<p className="text-xs text-zinc-600">{l.reference}</p>}<p className={l.finalReport?"text-emerald-800":"text-amber-800"}>{l.finalReport?"Final report published":"Final report pending"}</p>
       <label className="block">Next-session decision for {l.name}<select className={field} disabled={busy}
        value={decisions[l.id]?.decision==="graduate"?"graduate":decisions[l.id]?.destination?"class:"+decisions[l.id].destination:""} onChange={e=>setDecision(l.id,e.target.value==="graduate"?{decision:"graduate",destination:""}:e.target.value.startsWith("class:")?{decision:"continue",destination:e.target.value.slice(6)}:undefined)}>
        <option value="">Choose decision</option>{preview.destinations?.map(d=><option key={d.name} value={"class:"+d.name}>{d.name===preview.sourceClass?"Retain in ":"Move to "}{d.name}</option>)}<option value="graduate">Graduate / alumni</option></select></label>
      </div>} />}</div>
     <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={!ready||!reviewed||busy} onChange={e=>setConfirmed(e.target.checked)}/><span>I have reviewed all learner decisions, the academic year has ended, and I understand the old class becomes historical. Graduation archives access; previous school records remain.</span></label>
     <button type="button" className={button} disabled={!ready||!reviewed||!confirmed||busy} onClick={()=>void apply()}>Complete annual promotion</button>
    </>}
   </>}
  </section>}
 </details>;
}
