"use client";

import { RecordPages } from "@/components/shared/record-pages";
import { useEffect, useRef, useState } from "react";
import { loginRegisterCsv, temporaryLoginText, type LoginRegisterRow, type NewTemporaryLogin } from "@/lib/learning/login-register";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
type Kind="parent"|"student";
type Assigned={id:string;password:string;expiresAt:string};
const button="min-h-11 rounded-lg border border-emerald-900 px-3 py-2 text-sm font-semibold text-emerald-900 disabled:opacity-50";
function download(filename:string,content:string,type:string) {
 const url=URL.createObjectURL(new Blob([content],{type}));
 const link=document.createElement("a");link.href=url;link.download=filename;
 document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function LoginRegister({kind,schoolId,rows,disabled=false}:{kind:Kind;schoolId:string;rows:LoginRegisterRow[];disabled?:boolean}) {
 const title=kind==="parent"?"Parent":"Student";
 const [search,setSearch]=useState("");
 const [busy,setBusy]=useState(false);
 const [assigned,setAssigned]=useState<Assigned[]|null>(null);
 const [notice,setNotice]=useState("");
 const busyRef=useRef(false);
 const visible=rows.filter(row=>[row.name,row.detail,row.username,row.status].some(value=>value?.toLowerCase().includes(search.trim().toLowerCase())));
 // Do not persist secrets to client storage. Clearing also happens on tab hide,
 // closing this panel and one minute after revelation.
 useEffect(()=>{
  if(!assigned)return;
  const timer=setTimeout(()=>setAssigned(null),60000);
  const clearWhenHidden=()=>{if(document.hidden)setAssigned(null);};
  document.addEventListener("visibilitychange",clearWhenHidden);
  return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",clearWhenHidden);};
 },[assigned]);
 async function fetchAssigned(downloadFile:boolean){
  if(busyRef.current||disabled)return;
  if(!window.confirm(downloadFile?"Download this sensitive register to a trusted device? It includes only KSI-assigned temporary passwords that are still valid. Share individual credentials privately and delete the file when finished.":"Reveal still-valid temporary passwords for this school? Make sure nobody else can see your screen."))return;
  busyRef.current=true;setBusy(true);setNotice("");setAssigned(null);
  try{
   const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
   if(!session)throw new Error("Sign in again to open the temporary password register.");
   const response=await fetch("/api/learning/assigned-login-register",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",Authorization:"Bearer "+session.access_token},body:JSON.stringify({schoolId,kind})});
   const result=await response.json();
   if(!response.ok||!Array.isArray(result.assigned))throw new Error(result.error??"Could not open temporary passwords.");
   const fresh=(result.assigned as Assigned[]).filter(row=>typeof row.password==="string"&&new Date(row.expiresAt).getTime()>Date.now());
   if(downloadFile){
    const records:NewTemporaryLogin[]=rows.map(row=>({id:row.id,name:row.name,detail:row.detail,username:row.username??"",status:row.status,password:fresh.find(item=>item.id===row.id)?.password??""}));
    download(`ksi-${kind}-login-register.txt`,temporaryLoginText(records),"text/plain;charset=utf-8");
    setNotice("Register downloaded. Keep it private; delete it when no longer needed.");
   }else{
    setAssigned(fresh);
    setNotice(`${fresh.length} still-valid assigned temporary password(s) revealed for one minute.`);
   }
  }catch(cause){setNotice(cause instanceof Error?cause.message:"Could not load temporary passwords.");}
  finally{busyRef.current=false;setBusy(false);}
 }
 return <details className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4" onToggle={event=>{if(!event.currentTarget.open)setAssigned(null);}}>
  <summary className="cursor-pointer text-base font-bold text-emerald-900">{title} login register ({rows.length})</summary>
  <p className="text-sm text-zinc-600">View the names, {kind==="parent"?"linked learners":"classes"}, school-issued usernames and status together. Only passwords newly assigned by KSI are available while awaiting activation (up to seven days). Passwords users choose themselves are never recoverable. Earlier temporary passwords were not retained; reset only where needed.</p>
  <div className="flex flex-wrap gap-2">
   <button type="button" className={button} disabled={busy||!rows.length} onClick={()=>download(`ksi-${kind}-usernames.csv`,loginRegisterCsv(rows),"text/csv;charset=utf-8")}>Download all {title.toLowerCase()} usernames</button>
   <button type="button" className={button} disabled={busy||disabled||!rows.length} onClick={()=>void fetchAssigned(false)}>Show pre-assigned passwords</button>
   <button type="button" className={button} disabled={busy||disabled||!rows.length} onClick={()=>void fetchAssigned(true)}>Download login register</button>
   {assigned&&<button type="button" className={button} onClick={()=>setAssigned(null)}>Hide passwords</button>}
  </div>
  {notice&&<p role="status" className="text-sm">{notice}</p>}
  <label className="block text-sm font-semibold">Search {title.toLowerCase()} logins<input className="mt-1 block min-h-11 w-full rounded-lg border px-3 py-2" type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Name, class, username"/></label>
  <div className="max-h-[28rem] overflow-auto divide-y">
   {<RecordPages items={visible} resetKey={search}  render={row=><div key={row.id} className="py-3 text-sm">
    <strong>{row.name}</strong>{row.detail&&<span className="block text-xs">{row.detail}</span>}<span className="block break-all">Username: {row.username??"No school-issued username"}</span><span className="block text-xs text-zinc-600">{row.status}</span>
    {assigned&&<p className="break-all text-sm">Pre-assigned password: <strong>{assigned.find(item=>item.id===row.id)?.password??"Not available (changed, expired or not retained)"}</strong></p>}
   </div>} />}
   {!visible.length&&<p className="text-sm">No matching logins.</p>}
  </div>
  <p className="text-xs text-zinc-600">A password reset is a separate explicit action on the person’s existing account. Opening or downloading this register never resets a password.</p>
 </details>;
}
