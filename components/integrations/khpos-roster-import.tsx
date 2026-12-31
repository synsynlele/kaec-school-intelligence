"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { useState, type FormEvent } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { ManualSyncReceipt } from "@/lib/integrations/manual-sync-receipt";

type Choice = { id: string; campus: string; name: string; term: string; session: string; termName: string };
type Result = { result: "synced" | "review"; name?: string; admission?: string; message?: string };
type Destination = { id: string; name: string; academic_session: string | null; active: boolean };

export function KhposRosterImport({workspace,classes,refresh}: {
  workspace: string; classes: Destination[]; refresh: () => Promise<void>;
}) {
  const [school,setSchool]=useState("");
  const [choices,setChoices]=useState<Choice[]>();
  const [source,setSource]=useState("");
  const [destination,setDestination]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [receipt,setReceipt]=useState<ManualSyncReceipt|null>(null);
  const [notice,setNotice]=useState("");
  const [review,setReview]=useState<Result[]>([]);
  const control="min-h-11 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900";
  const button="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white disabled:opacity-50";

  async function request(input:object) {
    const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
    if(!session) throw new Error("Sign in to import learners.");
    const response=await fetch("/api/integrations/khpos/roster",{
      method:"POST",headers:{Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},
      body:JSON.stringify({workspace,school:school.trim(),...input}),
    });
    const data=await response.json();
    if(!response.ok) throw new Error(data.error);
    return data;
  }

  async function load() {
    setBusy(true);setError("");setReceipt(null);setReview([]);setSource("");setDestination("");setNotice("");
    try {setChoices((await request({action:"khposClasses"})).classes);}
    catch(cause) {setError(cause instanceof Error?cause.message:"Could not load classes.");}
    finally {setBusy(false);}
  }

  function selection() {
    const choice=choices?.find(item=>item.id+"/"+item.term===source);
    return choice&&destination?{campus:choice.campus,term:choice.term,sourceClass:choice.id,classId:destination,session:choice.session}:null;
  }

  async function checkReceipt() {
    const scope=selection();
    if(busy||!scope)return;
    setBusy(true);setError("");setNotice("");setReview([]);
    try{
      const result=await request({action:"manualRosterReceipt",...scope});
      setReceipt(result.receipt??null);
      if(!result.receipt)setNotice("No saved import receipt for this selection yet.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not load the saved receipt.");}
    finally{setBusy(false);}
  }

  async function disableLegacySchedule() {
    const scope=selection();
    if(busy||!scope||!window.confirm("Disable the old automatic import schedule for this school and KSI class?"))return;
    setBusy(true);setError("");setNotice("");
    try{
      const result=await request({action:"scheduleKhpos",...scope,enabled:false});
      if(result.schedule?.enabled)throw new Error("The schedule flag is still enabled. Try again.");
      setNotice("Legacy automatic roster sync is disabled. Import history is unchanged.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Could not disable the old schedule.");}
    finally{setBusy(false);}
  }

  async function importClass(event:FormEvent) {
    event.preventDefault();
    const scope=selection();
    if(busy||!scope)return;
    setBusy(true);setError("");setNotice("");setReview([]);
    const conflicts:Result[]=[];
    let latest:ManualSyncReceipt|null=null;
    try {
      latest=(await request({action:"manualRosterReceipt",...scope})).receipt??null;
      if(latest?.complete&&(!receipt?.complete||receipt.runId!==latest.runId)){
        setReceipt(latest);
        setNotice("The previous import is complete. Choose Import again only if you need to resync.");
        return;
      }
      if(!latest||latest.complete){
        latest=(await request({action:"manualRosterStart",...scope,requestId:crypto.randomUUID()})).receipt as ManualSyncReceipt;
      }
      setReceipt(latest);
      while(!latest.complete){
        const page=await request({action:"manualRosterPage",...scope,runId:latest.runId,batch:latest.batches,after:latest.after});
        const updated=page.receipt as ManualSyncReceipt&{batchResults?:Result[]};
        if(updated.batches<=latest.batches&&!updated.complete)throw new Error("Receipt cursor did not advance. Retry safely.");
        conflicts.push(...(updated.batchResults||[]).filter(item=>item.result==="review"));
        latest=updated;
        setReceipt(latest);setReview([...conflicts]);
      }
      setNotice("Import completed. The receipt is saved.");
    } catch(cause) {
      setError(cause instanceof Error?cause.message:"Import interrupted. Resume from the saved receipt.");
      // A response may be lost after committing the page; recover the durable
      // outcome rather than reporting zero or starting over.
      try{latest=(await request({action:"manualRosterReceipt",...scope})).receipt??latest;setReceipt(latest);if(latest?.complete){setError("");setNotice("Import completed. Recovered its saved receipt.");}}catch{}
    } finally {
      setBusy(false);
      if(latest?.synced)await refresh();
    }
  }

  return <section className="mt-6 space-y-3 rounded-2xl border border-emerald-200 bg-white p-4">
    <h2 className="text-lg font-bold">Import learners from KHP-OS</h2>
    <p className="text-sm text-zinc-700">Enable campus sharing under Learners in KHP-OS, then copy the school ID shown there. Import one class and term at a time. Imports run only when you request them.</p>
    <label className="block space-y-1 text-sm font-semibold">KHP-OS school ID
      <input className={control} value={school} disabled={busy} onChange={event=>{
        setSchool(event.target.value);setSource("");setDestination("");setChoices(undefined);setReceipt(null);setReview([]);setError("");setNotice("");
      }} />
    </label>
    <button className={button} type="button" disabled={busy || !school.trim()} onClick={()=>void load()}>
      {busy?"Please wait…":"Load shared classes"}
    </button>
    {choices?.length===0 && <p className="text-sm">No shared classes with an available term were found.</p>}
    {!!choices?.length && <form className="space-y-3" onSubmit={importClass}>
      <label className="block space-y-1 text-sm font-semibold">KHP-OS class and term
        <select className={control} required value={source} disabled={busy} onChange={event=>{setSource(event.target.value);setReceipt(null);setReview([]);setNotice("");}}>
          <option value="">Choose class and term</option>
          {choices.map(item=><option key={item.id+"/"+item.term} value={item.id+"/"+item.term}>
            {[item.name,item.termName,item.session,"Campus "+item.campus.slice(0,8)].join(" · ")}
          </option>)}
        </select>
      </label>
      <label className="block space-y-1 text-sm font-semibold">KSI class
        <select className={control} required value={destination} disabled={busy} onChange={event=>{setDestination(event.target.value);setReceipt(null);setReview([]);setNotice("");}}>
          <option value="">Choose KSI class</option>
          {classes.filter(item=>item.active).map(item=><option key={item.id} value={item.id}>
            {[item.name,item.academic_session].filter(Boolean).join(" · ")}
          </option>)}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={busy||!source||!destination}>{busy?"Working…":receipt?.complete?"Import again":receipt?"Resume import":"Import or resume"}</button>
        <button type="button" className={button} disabled={busy||!source||!destination} onClick={()=>void checkReceipt()}>Check last import</button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">Legacy schedule</summary>
        <p>Automatic roster sync no longer runs. Disable any saved legacy schedule flag for this class without deleting history.</p>
        <button type="button" className={button} disabled={busy||!source||!destination} onClick={()=>void disableLegacySchedule()}>Disable legacy schedule</button>
      </details>
    </form>}
    {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
    {notice&&<p role="status" className="text-sm text-emerald-900">{notice}</p>}
    {receipt&&<div aria-label="Saved import receipt" className="rounded-xl bg-emerald-50 p-3 text-sm">
      <p className="font-semibold">{receipt.complete?"Completed":"Paused / ready to continue"} · {receipt.synced} imported or matched · {receipt.review} to review</p>
      <p>{receipt.processed} records checked across {receipt.batches} saved batches · {new Date(receipt.updatedAt).toLocaleString("en-NG")}</p>
      {receipt.review>review.length&&<p>Review unmatched learner records in the source and KSI directories. The saved receipt retains counts, not personal details.</p>}
    </div>}
    {!!review.length && <ul className="max-h-64 space-y-2 overflow-auto">
      {<RecordPages items={review}  listItem render={(item,index)=><li key={index} className="break-words rounded-lg border p-2 text-sm">
        <strong>{[item.name,item.admission].filter(Boolean).join(" · ") || "Learner record"}</strong> {item.message}
      </li>} />}
    </ul>}
  </section>;
}
