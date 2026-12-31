"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { SubjectGradebookScope } from "@/lib/supabase/database";
import type { Json } from "@/lib/supabase/database.types";

type Source = { source_id: string; title: string; kind: string; possible: number };
type Row = { learner_id: string; state: string; revision: { earned: number | null; possible: number }; mark: number | null; existing: number | null };
type Preview = { destination_max: number; rows: Row[] };
const status: Record<string, string> = {
  ready: "Ready to import", existing_mark: "Existing mark kept", already_imported: "Already imported",
  source_changed: "Prior transfer changed — review manually", restarted: "Restarted — no new attempt",
  missing: "No attempt", excused: "Excused — mark left blank", invalid: "Attempt could not be verified",
};
const field = "rounded-lg border border-zinc-300 px-3 py-2";
const action = "rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-50";

export function CbtGradebookTransfer({ scope, subjectId, learners, disabled, onBusyChange, onImported }: {
  scope: SubjectGradebookScope; subjectId: string; learners: { id: string; name: string }[];
  disabled: boolean; onBusyChange: (busy: boolean) => void; onImported: (count: number) => Promise<void>;
}) {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [receipt, setReceipt] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const args = { ...scope, target_subject: subjectId };
  const ready = preview?.rows.filter(row => row.state === "ready").length ?? 0;
  async function run(task: () => Promise<void>) {
    setBusy(true); onBusyChange(true); setMessage("");
    try { await task(); } catch (error) { setMessage(error instanceof Error ? error.message : "CBT transfer failed."); }
    finally { setBusy(false); onBusyChange(false); }
  }
  async function list() {
    setPreview(null); setSelected("");
    const response = await getBrowserSupabaseClient().rpc("list_learning_cbt_gradebook_sources", args);
    if (response.error) throw new Error(response.error.message);
    setSources(response.data as unknown as Source[]);
  }
  async function review() {
    setPreview(null);
    const response = await getBrowserSupabaseClient().rpc("preview_learning_cbt_gradebook_transfer", { ...args, selected_source: selected });
    if (response.error) throw new Error(response.error.message);
    setPreview(response.data as unknown as Preview); setReceipt(crypto.randomUUID());
  }
  async function apply() {
    if (!preview || !ready || !receipt || !window.confirm(`Import ${ready} verified CBT objective marks into blank Class Results cells only? No official report will be published.`)) return;
    const response = await getBrowserSupabaseClient().rpc("apply_learning_cbt_gradebook_transfer", {
      ...args, selected_source: selected, request_id: receipt, reviewed_preview: preview as unknown as Json,
    });
    if (response.error) {
      if (response.error.code === "40001") setPreview(null);
      throw new Error(response.error.message);
    }
    const count = (response.data as { imported: number }).imported;
    setPreview(null); await onImported(count);
  }
  return <section className="space-y-3 rounded-xl border p-4" aria-label="Import CBT objective marks">
    <h3 className="font-semibold">Import CBT objective marks</h3>
    <p className="text-sm">Choose a verified {scope.report_period === "midterm" ? "test for Mid-Term" : "exam for Terminal"} from this exact class, subject, session and term. Review converted marks before saving. Existing grades and official reports are not overwritten. Missing or restarted attempts stay blank.</p>
    <button type="button" className={field} disabled={disabled || busy} onClick={() => void run(list)}>Find matching CBTs</button>
    {sources && (sources.length ? <div className="flex flex-wrap items-end gap-2">
      <label className="grid gap-1 text-sm">Assessment
        <select className={field} disabled={disabled || busy} value={selected} onChange={e => { setSelected(e.target.value); setPreview(null); setReceipt(""); }}>
          <option value="">Choose CBT</option>
          {sources.map(source => <option key={source.source_id} value={source.source_id}>{source.title} ({source.kind}, {source.possible} objective marks)</option>)}
        </select>
      </label>
      <button type="button" className={field} disabled={!selected || disabled || busy} onClick={() => void run(review)}>Review transfer</button>
    </div> : <p className="text-sm">No verified CBT matches this period. Marks may still be entered manually.</p>)}
    {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
    {preview && <>
      <p className="text-sm font-semibold">Objective maximum: {preview.destination_max}. Source mark ÷ source maximum × destination maximum, rounded to two decimals.</p>
      <div className="overflow-x-auto" role="region" aria-label="CBT transfer preview" tabIndex={0}>
        <table className="w-full text-left text-sm"><thead><tr><th className="p-2">Learner</th><th className="p-2">Source</th><th className="p-2">Converted</th><th className="p-2">Current</th><th className="p-2">Status</th></tr></thead>
          <tbody>{<RecordPages items={preview.rows} tableColumns={5} render={row => <tr key={row.learner_id} className="border-t">
            <th scope="row" className="p-2">{learners.find(learner => learner.id === row.learner_id)?.name ?? "Learner"}</th>
            <td className="p-2">{row.revision.earned == null ? "—" : `${row.revision.earned}/${row.revision.possible}`}</td><td className="p-2">{row.mark ?? "—"}</td>
            <td className="p-2">{row.existing ?? "—"}</td><td className="p-2">{status[row.state] ?? "Review required"}</td>
          </tr>} />}</tbody></table>
      </div>
      <button className={action} type="button" disabled={disabled || busy || ready === 0} onClick={() => void run(apply)}>Confirm import {ready} objective marks</button>
    </>}
  </section>;
}
