"use client";

import { RecordPages } from "@/components/shared/record-pages";
import { SchoolConnectionIds } from "./school-connection-ids";
import {useRef,useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
import type {ManualSyncReceipt} from "@/lib/integrations/manual-sync-receipt";
type Row={id:string;name:string;email:string};
export function StaffSync({workspace,onSelect}:{workspace:string;onSelect:(row:Row)=>void}){
 const [scope,setScope]=useState("");
 const [rows,setRows]=useState<Row[]>([]);
 const [after,setAfter]=useState<string|null>(null);
 const [pageStart,setPageStart]=useState<string|null>(null);
 const [notice,setNotice]=useState("");
 const [enabled,setEnabled]=useState<boolean|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [selection,setSelection]=useState<string|null>(null);
 const [receipt,setReceipt]=useState<ManualSyncReceipt|null>(null);
 const requests=useRef<Record<string,string>>({});
 async function run(action:string,input:Record<string,unknown>={}){
 setBusy(true);setError("");
 try{
 const client=getBrowserSupabaseClient();
 const session=(await client?.auth.getSession())?.data.session;
 if(!session)throw new Error("Sign in again.");
 const key=[scope,pageStart,selection].join("/");
 const requestId=action==="staffLink"?(requests.current[key]??crypto.randomUUID()):undefined;
 if(requestId)requests.current[key]=requestId;
 const response=await fetch("/api/integrations/khpos/family",{method:"POST",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({action,workspace,school:scope,...input,...(requestId?{requestId,selection}:{})})});
 const result=await response.json();if(!response.ok)throw new Error(result.error||"Staff sync failed.");
 if(action==="staffSettings")setEnabled(result.enabled);
 else if(action==="staffLink"){if(!result.receipt)throw new Error("Could not confirm the saved receipt. Retry this selection.");setReceipt(result.receipt);delete requests.current[key];setNotice(result.linked+" verified profiles linked; "+result.review+" need local registration or review.");}
 else{setRows(result.rows);setAfter(result.after);setPageStart(typeof input.after==="string"?input.after:null);setSelection(result.selection??null);setReceipt(result.receipt??null);setNotice("");}
 }catch(cause){setError(cause instanceof Error?cause.message:"Staff sync failed.");}finally{setBusy(false);}
 }
 return <details className="my-4 space-y-3 rounded-xl border border-zinc-200 bg-white p-4">
 <summary className="cursor-pointer font-bold">Synchronise staff from KHP-OS</summary>
 <p className="text-sm text-zinc-600">Choose a verified staff profile from the paired school. Reuse its email without retyping it. The normal school invitation or appointment approval remains required; no roles or passwords are copied.</p>
 <SchoolConnectionIds key={workspace} workspace={workspace} onSelect={id=>{if(busy)return;setScope(id);setRows([]);setAfter(null);setPageStart(null);setNotice("");setEnabled(null);setReceipt(null);setSelection(null);}} />
 <label className="block text-sm font-semibold">Paired KHP-OS school ID<input value={scope} onChange={e=>{setScope(e.target.value.trim());setRows([]);setEnabled(null);setAfter(null);setPageStart(null);setReceipt(null);setSelection(null);setNotice("");}} disabled={busy} className="mt-1 block w-full min-w-0 rounded-lg border p-2"/></label>
 <div className="flex flex-wrap gap-2">{[["Check sharing",null],["Enable sharing",true],["Disable sharing",false]].map(([label,value])=><button key={String(label)} type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold" disabled={busy||!scope} onClick={()=>void run("staffSettings",value===null?{}:{enabled:value})}>{label}</button>)}<button type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold" disabled={busy||!scope} onClick={()=>void run("staffPreview")}>Find staff</button></div>
 {enabled!==null&&<p className="text-sm">Sharing: {enabled?"Enabled":"Disabled"}</p>}
 {error&&<p role="alert" className="break-words text-sm text-red-800">{error}</p>}
 {<RecordPages items={rows}  render={row=><div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"><div className="min-w-0"><p className="font-semibold">{row.name}</p><p className="break-all text-sm">{row.email}</p></div><button type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold" onClick={()=>onSelect(row)}>Use staff email</button></div>} />}
 {rows.length>0&&<button type="button" className="min-h-11 rounded-lg border px-3" disabled={busy||!selection} onClick={()=>void run("staffLink",{after:pageStart})}>Link existing verified profiles on this page</button>}
 {notice&&<p role="status" className="text-sm">{notice}</p>}
 {receipt&&<p aria-label="Saved staff page receipt" className="text-xs text-emerald-900">Saved page receipt: {receipt.synced} linked · {receipt.review} to review · {new Date(receipt.updatedAt).toLocaleString("en-NG")}</p>}
 {after&&<button type="button" className="min-h-11 rounded-lg border px-3" disabled={busy} onClick={()=>void run("staffPreview",{after})}>Next page</button>}
 </details>;
}
