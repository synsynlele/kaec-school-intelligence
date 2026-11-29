"use client";
import { FamilySync } from "./family-sync";

import { useEffect, useState, type FormEvent } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
export type DirectoryLink = { learnerId: string; relationship: string; primaryContact: boolean; emergencyContact: boolean };
export type DirectoryParent = {
  id: string; name: string; accountId: string | null; active: boolean;
  email: string | null; phone: string | null; alternatePhone: string | null;
  preferredChannel: string; links: DirectoryLink[];
};
type Learner = { id: string; name: string; class_name: string | null };
const blank = () => ({ id: "", name: "", email: "", phone: "", alternatePhone: "", preferredChannel: "phone", active: true, links: [] as DirectoryLink[] });
const field = "mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 px-3 py-2";
const button = "min-h-11 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
async function request(schoolId: string, action: "list" | "save", parent?: unknown) {
  const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
  if (!session) throw new Error("Sign in as a school administrator.");
  const response = await fetch("/api/learning/family-directory", {
    method: "POST", headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ schoolId, action, parent }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Parent directory unavailable.");
  return result.parents as DirectoryParent[];
}
export function FamilyDirectory({ schoolId, learners, revision, onIssue, onChanged }: {
  schoolId: string; learners: Learner[]; revision: number;
  onIssue: (parent: DirectoryParent) => void; onChanged: () => void;
}) {
  const [parents, setParents] = useState<DirectoryParent[] | null>(null);
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [learnerSearch, setLearnerSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!schoolId) return;
    let current = true;
    void request(schoolId, "list").then(rows => { if (current) setParents(rows); }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : "Parent directory unavailable."); });
    return () => { current = false; };
  }, [schoolId, revision]);
  const names = new Map(learners.map(l => [l.id,l.name]));
  const classes = [...new Set(learners.map(l => l.class_name || "No class assigned"))].sort();
  const matches = (parents ?? []).filter(p => p.active !== archived && [p.name,p.email,p.phone,...p.links.map(l => names.get(l.learnerId))].some(s => s?.toLowerCase().includes(search.trim().toLowerCase())));
  const visibleLearners = learners.filter(l => (!classFilter || (l.class_name || "No class assigned") === classFilter) && l.name.toLowerCase().includes(learnerSearch.trim().toLowerCase()));
  function edit(parent?: DirectoryParent) {
    setForm(parent ? { ...parent, email: parent.email ?? "", phone: parent.phone ?? "", alternatePhone: parent.alternatePhone ?? "", links: parent.links.filter(l => names.has(l.learnerId)) } : blank());
    setOpen(true); setClassFilter(""); setLearnerSearch(""); setError("");
  }
  function toggle(id: string) {
    setForm(old => ({ ...old, links: old.links.some(l => l.learnerId === id) ? old.links.filter(l => l.learnerId !== id) : [...old.links,{ learnerId:id,relationship:"guardian",primaryContact:false,emergencyContact:false }] }));
  }
  function patch(id: string, update: Partial<DirectoryLink>) {
    setForm(old => ({ ...old, links: old.links.map(l => l.learnerId === id ? {...l,...update} : l) }));
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { setParents(await request(schoolId,"save",form)); setForm(blank()); setOpen(false); onChanged(); }
    catch(cause) { setError(cause instanceof Error ? cause.message : "Unable to save parent."); }
    finally { setBusy(false); }
  }
  return <details className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6">
    <summary className="cursor-pointer font-bold text-emerald-900">Parent directory ({parents?.filter(p => p.active).length ?? 0} active)</summary>
    <p className="mt-2 text-sm text-zinc-600">Register and manage family contacts independently from portal access. Changing directory relationships never grants access to results.</p>
    {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {!parents && !error && <p className="mt-3 text-sm">Loading directory…</p>}
    {parents && <div className="mt-3 space-y-3">
      <FamilySync workspace={schoolId} parents={parents} onChanged={()=>void request(schoolId,"list").then(setParents).catch(cause=>setError(cause.message))}/>
      <button type="button" className={button} disabled={busy} onClick={() => edit()}>Register parent</button>
      {open && <form onSubmit={save} className="grid gap-3 rounded-xl border border-zinc-200 p-3">
        <h3 className="font-bold">{form.id ? "Edit parent" : "New parent"}</h3>
        <label className="text-sm font-semibold">Name<input className={field} required maxLength={120} value={form.name} onChange={e => setForm(old => ({ ...old,name:e.target.value }))} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Email<input className={field} type="email" maxLength={254} value={form.email} onChange={e => setForm(old => ({ ...old,email:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Phone<input className={field} type="tel" maxLength={32} value={form.phone} onChange={e => setForm(old => ({ ...old,phone:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Alternative phone<input className={field} type="tel" maxLength={32} value={form.alternatePhone} onChange={e => setForm(old => ({ ...old,alternatePhone:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Preferred channel<select className={field} value={form.preferredChannel} onChange={e => setForm(old => ({ ...old,preferredChannel:e.target.value }))}>{["phone","whatsapp","email","in_person"].map(c => <option key={c} value={c}>{c.replace("_"," ")}</option>)}</select></label>
        </div>
        <details className="rounded-lg border border-zinc-200 p-3">
          <summary className="cursor-pointer font-semibold">Linked learners ({form.links.length})</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm">Class<select className={field} value={classFilter} onChange={e => setClassFilter(e.target.value)}><option value="">All classes</option>{classes.map(c => <option key={c}>{c}</option>)}</select></label><label className="text-sm">Search learner<input className={field} type="search" value={learnerSearch} onChange={e => setLearnerSearch(e.target.value)} /></label></div>
          {classes.filter(c => !classFilter || c === classFilter).map(c => <details key={c} className="mt-2 rounded-lg border border-zinc-200 p-2">
            <summary className="cursor-pointer text-sm font-semibold">{c}</summary>
            {visibleLearners.filter(l => (l.class_name || "No class assigned") === c).map(l => { const link=form.links.find(item=>item.learnerId===l.id); return <div key={l.id} className="border-t border-zinc-100 py-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(link)} onChange={() => toggle(l.id)} />{l.name}</label>
              {link && <div className="ml-5 mt-2 grid gap-2 sm:grid-cols-3"><label className="text-sm">Relationship<select className={field} value={link.relationship} onChange={e => patch(l.id,{relationship:e.target.value})}>{["mother","father","guardian","other"].map(r=><option key={r}>{r}</option>)}</select></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={link.primaryContact} onChange={e=>patch(l.id,{primaryContact:e.target.checked})}/>Primary contact</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={link.emergencyContact} onChange={e=>patch(l.id,{emergencyContact:e.target.checked})}/>Emergency contact</label></div>}
            </div>; })}
          </details>)}
        </details>
        {form.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={e=>setForm(old=>({...old,active:e.target.checked}))}/>Active family record (does not revoke portal access)</label>}
        <div className="flex flex-wrap gap-3"><button disabled={busy || !form.name.trim()} className={button}>Save parent</button><button type="button" disabled={busy} className="min-h-11 underline" onClick={()=>setOpen(false)}>Cancel</button></div>
      </form>}
      <label className="text-sm font-semibold">Search parents<input className={field} type="search" placeholder="Name, contact or learner" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <button type="button" className="min-h-11 text-sm font-semibold text-emerald-900 underline" onClick={()=>setArchived(old=>!old)}>{archived?"Show active records":"Show archived records"}</button>
      {matches.map(p => <details key={p.id} className="rounded-lg border border-zinc-200 p-3">
        <summary className="cursor-pointer break-words font-semibold">{p.name} · {p.links.length} learners</summary>
        <div className="mt-2 space-y-2 text-sm"><p className="break-all">{p.email || "No email"} · {p.phone || "No phone"}</p>{p.alternatePhone && <p>Alternative: {p.alternatePhone}</p>}
          {p.links.map(l=><p key={l.learnerId}>{names.get(l.learnerId) || "Inactive learner"} · {l.relationship}{l.primaryContact?" · Primary":""}{l.emergencyContact?" · Emergency":""}</p>)}
          <div className="flex flex-wrap gap-3"><button type="button" className="min-h-11 font-semibold text-emerald-900 underline" disabled={busy} onClick={()=>edit(p)}>Edit parent</button>
          {p.active && !p.accountId && p.links.some(l=>names.has(l.learnerId)) && <button type="button" className="min-h-11 font-semibold text-emerald-900 underline" disabled={busy} onClick={()=>onIssue(p)}>Issue portal login</button>}</div>
        </div>
      </details>)}
      {!matches.length && <p className="text-sm text-zinc-600">No matching parent records.</p>}
    </div>}
  </details>;
}
