"use client";

import { RecordPages } from "@/components/shared/record-pages";
import {useEffect,useState} from "react";
import {KsiFeatureIcon} from "@/components/shared/ksi-feature-icon";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
type Viewer="parent"|"learner";
type Policy={id:string;school:string;title:string;version:number;effectiveDate:string|null;purpose:string;scope:string;principles:string[];statements:string[];rules:string[];exceptions:string[];acknowledgementRequired:boolean;acknowledgedAt:string|null};
export function SchoolPolicies({viewer}:{viewer:Viewer}){
 const [policies,setPolicies]=useState<Policy[]>([]);
 const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
 const [busy,setBusy]=useState<string|null>(null);
 const [message,setMessage]=useState("");
 useEffect(()=>{
 const controller=new AbortController();const signal=controller.signal;
 void(async()=>{
  try{
   const session=(await getBrowserSupabaseClient().auth.getSession()).data.session;
   if(!session)throw new Error();
   const response=await fetch("/api/learning/school-policies?viewer="+viewer,{cache:"no-store",headers:{Authorization:"Bearer "+session.access_token},signal});
   if(!response.ok)throw new Error();
   const data=await response.json();
   if(!signal.aborted){setPolicies(data.policies);setStatus("ready");}
  }catch{if(!signal.aborted)setStatus("error");}
 })();
 return()=>controller.abort();
 },[viewer]);
 async function acknowledge(id:string){
  if(busy)return;
  setBusy(id);setMessage("");
  try{
   const session=(await getBrowserSupabaseClient().auth.getSession()).data.session;
   if(!session)throw new Error();
   const response=await fetch("/api/learning/school-policies",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({viewer,versionId:id})});
   if(!response.ok)throw new Error();
   const result=await response.json();setPolicies(result.policies);setMessage("Your acknowledgement has been recorded.");
  }catch{setMessage("Acknowledgement could not be recorded. Refresh the portal and check the latest policy version.");}finally{setBusy(null);}
 }
 const outstanding=policies.filter(p=>p.acknowledgementRequired&&!p.acknowledgedAt).length;
 return <section id="school-policies" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="school-policies-heading">
  <h2 id="school-policies-heading" className="text-lg font-semibold"><KsiFeatureIcon feature="messages" size="md" /> School policies</h2>
  <p className="text-sm leading-6 text-slate-600">Read your school&apos;s approved policies. Where requested, acknowledge that you have read and understood the current version.</p>
  {status==="loading"&&<p role="status" className="text-sm text-slate-600">Loading school policies…</p>}
  {status==="error"&&<p role="status" className="text-sm text-slate-600">School policies are temporarily unavailable.</p>}
  {status==="ready"&&!policies.length&&<p className="text-sm text-slate-600">No policies have been shared with your account yet.</p>}
  {outstanding>0&&<p className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{outstanding} {outstanding===1?"policy needs":"policies need"} your acknowledgement.</p>}
  {<RecordPages items={policies}  render={p=><details key={p.id} className="rounded-xl border border-slate-200 p-3 sm:p-4">
   <summary className="cursor-pointer break-words py-2 font-semibold">{p.title}<span className="mt-1 block text-xs font-normal text-slate-600">{p.school} · Version {p.version}{p.acknowledgedAt?" · Acknowledged":p.acknowledgementRequired?" · Acknowledgement required":""}</span></summary>
   <div className="mt-3 space-y-3 break-words text-sm leading-6 text-slate-700">
    {p.effectiveDate&&<p><b>Effective date:</b> {p.effectiveDate}</p>}
    <p><b>Purpose:</b> {p.purpose}</p><p><b>Where this applies:</b> {p.scope}</p>
    {([["Principles",p.principles],["Policy statements",p.statements],["Rules",p.rules],["Exceptions",p.exceptions]] as const).map(([label,items])=>items.length>0&&<div key={label}><h3 className="font-semibold">{label}</h3><ul className="list-disc space-y-1 pl-5">{items.map((item,i)=><li key={i}>{item}</li>)}</ul></div>)}
    {p.acknowledgementRequired&&!p.acknowledgedAt&&<button type="button" disabled={busy!==null} onClick={()=>void acknowledge(p.id)} className="min-h-11 w-full rounded-xl bg-[#0B3268] px-3 py-2 font-semibold text-white disabled:opacity-50 sm:w-auto">{busy===p.id?"Recording…":"I have read and understood this policy"}</button>}
    {p.acknowledgedAt&&<p className="font-semibold text-emerald-800">Acknowledged on {new Date(p.acknowledgedAt).toLocaleDateString("en-NG",{timeZone:"Africa/Lagos"})}.</p>}
   </div>
  </details>} />}
  {message&&<p role="status" className="text-sm font-semibold">{message}</p>}
 </section>;
}
