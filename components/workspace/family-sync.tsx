"use client";

import { RecordPages } from "@/components/shared/record-pages";
import { SchoolConnectionIds } from "./school-connection-ids";
import { useRef, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { ManualSyncReceipt } from "@/lib/integrations/manual-sync-receipt";
type Parent = {id:string;name:string;active:boolean;email?:string|null;phone?:string|null};
type Remote = {id:string;name:string;email:string|null;phone:string|null;linkedParentId:string|null;links:{learnerId:string;linkedLearnerId:string|null;learnerName?:string}[]};
const field="block w-full min-w-0 rounded-lg border border-zinc-300 p-2 text-sm";
const button="min-h-11 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-semibold disabled:opacity-50";
export function FamilySync({workspace,parents,onChanged}:{workspace:string;parents:Parent[];onChanged:()=>void}) {
 const [scope,setScope]=useState("");
 const [rows,setRows]=useState<Remote[]>([]);
 const [after,setAfter]=useState<string|null>(null);
 const [enabled,setEnabled]=useState<boolean|null>(null);
 const [checked,setChecked]=useState<string[]>([]);
 const [targets,setTargets]=useState<Record<string,string>>({});
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [results,setResults]=useState<Record<string,string>>({});
 const [receipts,setReceipts]=useState<ManualSyncReceipt[]>([]);
 const requests=useRef<Record<string,string>>({});
 async function api(action:string,input:Record<string,unknown>={}){
  const {data:session}=await getBrowserSupabaseClient().auth.getSession();
  if(!session.session) throw new Error("Sign in to continue.");
  const response=await fetch("/api/integrations/khpos/family",{method:"POST",headers:{Authorization:"Bearer "+session.session.access_token,"Content-Type":"application/json"},body:JSON.stringify({action,school:scope,workspace,...input})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"Family synchronisation failed.");
  return data;
 }
 async function run(action:string,input:Record<string,unknown>={}){
  setBusy(true);setError("");setNotice("");
  try {
   const data=await api(action,input);
   if(action==="settings")setEnabled(data.enabled);
   else if(action==="schedule")setNotice("Legacy automatic family sync is disabled. Previous sync history is unchanged.");
   else {setRows(data.rows);setAfter(data.after);setChecked([]);setTargets({});setResults({});setReceipts(data.receipts??[]);setNotice(data.rows.length?"Review the source families before importing.":"No shared parent records found.");}
  } catch(cause){setError(cause instanceof Error?cause.message:"Family synchronisation failed.");}
  finally{setBusy(false);}
 }
 async function importSelected(){
  if(!checked.length || !window.confirm("Import or link the selected parent records? This will not grant portal access."))return;
  setBusy(true);setError("");setNotice("");
  let success=0;const outcome:Record<string,string>={};
  for(const id of checked){
   const target=targets[id]||null,key=[scope,id,target].join("/");
   const requestId=requests.current[key]??crypto.randomUUID();requests.current[key]=requestId;
   try{
    const data=await api("import",{parent:id,target,requestId});
    if(!data.receipt)throw new Error("Could not confirm the saved receipt. Retry.");
    const saved=data.receipt as ManualSyncReceipt;
    setReceipts(old=>[saved,...old.filter(r=>r.scope.parent!==saved.scope.parent)].slice(0,50));
    delete requests.current[key];
    outcome[id]=data.synced?"Synced":"Needs local review";if(data.synced)success++;
   }catch(cause){outcome[id]=cause instanceof Error?cause.message:"Could not confirm receipt. Retry this selection.";}
  }
  setResults(outcome);setChecked(checked.filter(id=>outcome[id]!=="Synced"));setNotice(success+" of "+checked.length+" records synced. Confirmed results are saved; reopen Preview parents to see recent receipts.");setBusy(false);onChanged();
 }
 return <details className="mt-3 space-y-3 rounded-xl border border-zinc-200 bg-white p-3">
  <summary className="cursor-pointer font-bold">Synchronise with KHP-OS</summary>
  <p className="text-sm text-zinc-600">Pair the same school, sync learners first, and approve family sharing on the source platform. Existing contact details and relationships are not overwritten. Imported family links do not grant portal access. Synchronisation runs only when you select records and request it.</p>
  <SchoolConnectionIds key={workspace} workspace={workspace} onSelect={id=>{if(busy)return;setScope(id);setEnabled(null);setRows([]);setChecked([]);setAfter(null);setResults({});setReceipts([]);}} />
  <label className="block text-sm font-semibold">Paired KHP-OS school ID
   <input className={field} value={scope} disabled={busy} onChange={e=>{setScope(e.target.value.trim());setEnabled(null);setRows([]);setChecked([]);setAfter(null);setResults({});setReceipts([]);}} placeholder="School ID from KHP-OS" />
  </label>
  <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy||!scope} onClick={()=>void run("settings")}>Check sharing</button>
  <button type="button" className={button} disabled={busy||!scope} onClick={()=>void run("settings",{enabled:true})}>Enable sharing</button>
  <button type="button" className={button} disabled={busy||!scope} onClick={()=>void run("settings",{enabled:false})}>Disable sharing</button>
  <button type="button" className={button} disabled={busy||!scope} onClick={()=>void run("preview")}>Preview parents</button></div>
  <details className="text-sm">
    <summary className="cursor-pointer">Legacy schedule</summary>
    <p>Automatic family sync no longer runs. If this school had a legacy schedule, disable its saved flag without deleting history.</p>
    <button type="button" className={button} disabled={busy||!scope} onClick={()=>{if(window.confirm("Disable the old automatic family schedule for the paired school?"))void run("schedule",{enabled:false});}}>Disable legacy schedule</button>
  </details>
  {enabled!==null&&<p className="text-sm">Sharing: {enabled?"Enabled":"Disabled"}</p>}
  {error&&<p role="alert" className="break-words text-sm text-red-800">{error}</p>}
  {notice&&<p role="status" className="text-sm">{notice}</p>}
  {rows.length>0&&<><label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={rows.every(r=>checked.includes(r.id))} onChange={e=>setChecked(e.target.checked?rows.map(r=>r.id):[])} />Select all loaded parents</label>
   {<RecordPages items={rows}  render={row=><div key={row.id} className="space-y-2 rounded-lg border border-zinc-200 p-3">
    <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" disabled={busy} checked={checked.includes(row.id)} onChange={e=>setChecked(old=>e.target.checked?[...old,row.id]:old.filter(id=>id!==row.id))}/><span className="break-words">{row.name} · {row.links.length} learners</span></label>
    <p className="break-all text-xs">{row.email||"No email"} · {row.phone||"No phone"}</p>
    <p className="break-words text-xs">{row.links.map(l=>l.learnerName||l.learnerId).join(", ")||"No active learners"}</p>
    <label className="block text-sm">Link to existing parent (optional)<select className={field} disabled={busy||Boolean(row.linkedParentId)} value={row.linkedParentId||targets[row.id]||""} onChange={e=>setTargets(old=>({...old,[row.id]:e.target.value}))}><option value="">Create or use existing sync link</option>{parents.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.name} · {p.email||p.phone||p.id.slice(0,8)}</option>)}</select></label>
    {results[row.id]&&<p className="break-words text-sm">{results[row.id]}</p>}
    {receipts.find(r=>r.scope.parent===row.id)?.complete&&<p className="text-xs text-emerald-900">Saved receipt: {receipts.find(r=>r.scope.parent===row.id)?.synced?"Synced":"Review needed"} · {new Date(receipts.find(r=>r.scope.parent===row.id)!.updatedAt).toLocaleString("en-NG")}</p>}
   </div>} />}
   <button type="button" className={button} disabled={busy||!checked.length} onClick={()=>void importSelected()}>Sync selected ({checked.length})</button>
   {after&&<button type="button" className={button} disabled={busy} onClick={()=>void run("preview",{after})}>Next source page</button>}
  </>}
 </details>;
}
