"use client";

import { RecordPages } from "@/components/shared/record-pages";
import {useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
function IdRow({label,value}:{label:string;value:string}){
 const [copied,setCopied]=useState(false);
 async function copy(){try{await navigator.clipboard.writeText(value);setCopied(true);}catch{setCopied(false);}}
 return <div className="rounded-lg border border-zinc-200 bg-white p-3">
  <p className="text-xs font-semibold">{label}</p>
  <div className="mt-2 flex flex-wrap items-center gap-2"><input aria-label={label} readOnly value={value} onFocus={event=>event.target.select()} className="min-w-0 flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-mono" /><button type="button" className="min-h-11 rounded-lg border border-zinc-300 px-3 text-sm font-semibold" onClick={()=>void copy()}>{copied?"Copied":"Copy ID"}</button></div>
  <p className="sr-only" role="status">{copied?"ID copied":""}</p>
 </div>;
}

export function SchoolConnectionIds({workspace,onSelect}:{workspace:string;onSelect?:(id:string)=>void}){
 const [schools,setSchools]=useState<{id:string;name:string}[]|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 async function load(){setBusy(true);setError("");try{
  const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
  if(!session)throw new Error("Sign in to retrieve school connections.");
  const response=await fetch("/api/integrations/khpos/connections?workspace="+encodeURIComponent(workspace),{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store"});
  const result=await response.json();if(!response.ok)throw new Error(result.error||"Connection lookup failed.");
  setSchools(result.schools);
 }catch(cause){setError(cause instanceof Error?cause.message:"Connection lookup failed.");}finally{setBusy(false);}}
 return <details className="space-y-3 rounded-xl border border-zinc-200 bg-stone-50 p-3"><summary className="cursor-pointer font-semibold">School Connection IDs</summary>
 <p className="text-sm text-zinc-600">Your KSI school ID identifies this workspace. For family or staff sharing, use the paired KHP-OS school ID below. An ID is not a password and does not approve sharing.</p>
 <IdRow label="KSI school ID" value={workspace}/>
 <button type="button" className="min-h-11 rounded-lg border border-zinc-300 px-3 text-sm font-semibold" disabled={busy} onClick={()=>void load()}>{busy?"Retrieving…":schools===null?"Retrieve paired KHP-OS school ID":"Refresh paired schools"}</button>
 {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
 {schools?.length===0&&<p className="text-sm">No active KHP-OS pairing found. Connect the school through KHP-OS first, or use the ID from the school&apos;s KHP-OS settings.</p>}
 {<RecordPages items={schools}  render={s=><div key={s.id} className="space-y-2"><IdRow label={s.name+" · Shared KHP-OS school ID"} value={s.id}/>{onSelect&&<button type="button" className="min-h-11 rounded-lg border border-zinc-300 px-3 text-sm font-semibold" onClick={()=>onSelect(s.id)}>Use this school ID</button>}</div>} />}
 </details>;
}
