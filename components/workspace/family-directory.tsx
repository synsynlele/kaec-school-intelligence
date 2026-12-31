"use client";

import { RecordPages } from "@/components/shared/record-pages";
import { FamilySync } from "./family-sync";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { parentLoginDomain, schoolLoginUsername, schoolLoginEmail } from "@/lib/learning/school-login";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
export type DirectoryLink = { learnerId: string; relationship: string; primaryContact: boolean; emergencyContact: boolean };
export type DirectoryParent = {
  id: string; name: string; accountId: string | null; active: boolean;
  email: string | null; phone: string | null; alternatePhone: string | null;
  preferredChannel: string; links: DirectoryLink[];
};
type Learner = { id: string; name: string; class_name: string | null };
export type DirectoryPortalAccount = { id: string; name: string; username: string; status: string; learners: string[]; learner_ids?: string[] };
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
export function FamilyDirectory({ schoolId, learners, revision, accounts, onDirectoryLoaded, onDirectoryUnavailable, renderPortalAccess, onChanged, onNewLogin, credentialsVisible }: {
  schoolId: string; learners: Learner[]; revision: number;
  accounts: DirectoryPortalAccount[];
  onDirectoryLoaded: (parents: DirectoryParent[]) => void;
  onDirectoryUnavailable: (unavailable: boolean) => void;
  renderPortalAccess: (parent: DirectoryParent, account: DirectoryPortalAccount | undefined) => ReactNode;
  onChanged: () => void;
  onNewLogin: (parent: ReturnType<typeof blank>, username: string) => Promise<void>;
  credentialsVisible: boolean;
}) {
  const [parents, setParents] = useState<DirectoryParent[] | null>(null);
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [issueAfterSave, setIssueAfterSave] = useState(true);
  const [username, setUsername] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [learnerSearch, setLearnerSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [archived, setArchived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!schoolId) return;
    let current = true;
    void request(schoolId, "list").then(rows => { if (current) { setParents(rows); onDirectoryLoaded(rows); onDirectoryUnavailable(false); setError(""); } }).catch(cause => { if (current) {onDirectoryUnavailable(true);setError(cause instanceof Error ? cause.message : "Parent directory unavailable.");} });
    return () => { current = false; };
  }, [schoolId, revision, onDirectoryLoaded, onDirectoryUnavailable]);
  const names = new Map(learners.map(l => [l.id,l.name]));
  const classes = [...new Set(learners.map(l => l.class_name || "No class assigned"))].sort();
  const accountMap = new Map(accounts.map(account => [account.id, account]));
  const matches = (parents ?? []).filter(p => p.active !== archived && [p.name,p.email,p.phone,p.alternatePhone,p.accountId ? accountMap.get(p.accountId)?.username : null,...p.links.map(l => names.get(l.learnerId)),...(p.accountId ? accountMap.get(p.accountId)?.learners ?? [] : [])].some(s => s?.toLowerCase().includes(search.trim().toLowerCase())));
  const visibleLearners = learners.filter(l => (!classFilter || (l.class_name || "No class assigned") === classFilter) && l.name.toLowerCase().includes(learnerSearch.trim().toLowerCase()));
  function edit(parent?: DirectoryParent) {
    setIssueAfterSave(!parent); setUsername("");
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
    try {
      if (!form.id && issueAfterSave) {
        if (credentialsVisible || !schoolLoginEmail(username, parentLoginDomain) || form.links.length < 1 || form.links.length > 30) throw new Error("Enter a school-issued username and choose 1–30 learners.");
        await onNewLogin(form, username.trim().toLowerCase());
        setSearch(""); setArchived(false); setForm(blank()); setUsername(""); setOpen(false); setIssueAfterSave(true);
        return;
      }
      const previousIds = new Set((parents ?? []).map(parent => parent.id));
      const rows = await request(schoolId,"save",form);
      setParents(rows); onDirectoryLoaded(rows);
      const added = rows.filter(parent => !previousIds.has(parent.id));
      const target = form.id || (added.length === 1 && added[0].name === form.name.trim() ? added[0].id : "");
      if (target) setExpanded(previous => previous.includes(target) ? previous : [...previous,target]);
      setSearch(""); setArchived(!form.active); setForm(blank()); setOpen(false); onChanged();
      setIssueAfterSave(false);
    }
    catch(cause) { setError(cause instanceof Error ? cause.message : "Unable to save parent."); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-6" aria-label="Parent directory">
    <h2 className="text-lg font-bold text-emerald-900">Parent directory {parents && <span className="text-sm font-semibold text-zinc-600">({parents.filter(p=>p.active).length} active)</span>}</h2>
    <p className="mt-2 text-sm text-zinc-600">Register a parent once, then manage their contact details and portal login from the same record. Contact links alone never grant access to results.</p>
    {error && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {!parents && !error && <p className="mt-3 text-sm">Loading directory…</p>}
    {parents && <div className="mt-3 space-y-3">
      <FamilySync workspace={schoolId} parents={parents} onChanged={()=>void request(schoolId,"list").then(rows=>{setParents(rows);onDirectoryLoaded(rows);onChanged();}).catch(cause=>setError(cause.message))}/>
      <button type="button" className={button} disabled={busy || credentialsVisible} onClick={() => edit()}>Register parent and issue login</button>
      <p className="text-sm text-zinc-600">Already registered? Open the parent&apos;s card below to issue or reset a login.</p>
      {open && <form onSubmit={save} className="grid gap-3 rounded-xl border border-zinc-200 p-3">
        <h3 className="font-bold">{form.id ? "Edit parent" : "Register parent"}</h3>
        <label className="text-sm font-semibold">Name<input className={field} required maxLength={120} value={form.name} onChange={e => setForm(old => ({ ...old,name:e.target.value }))} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Email<input className={field} type="email" maxLength={254} value={form.email} onChange={e => setForm(old => ({ ...old,email:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Phone<input className={field} type="tel" maxLength={32} value={form.phone} onChange={e => setForm(old => ({ ...old,phone:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Alternative phone<input className={field} type="tel" maxLength={32} value={form.alternatePhone} onChange={e => setForm(old => ({ ...old,alternatePhone:e.target.value }))} /></label>
          <label className="text-sm font-semibold">Preferred channel<select className={field} value={form.preferredChannel} onChange={e => setForm(old => ({ ...old,preferredChannel:e.target.value }))}>{["phone","whatsapp","email","in_person"].map(c => <option key={c} value={c}>{c.replace("_"," ")}</option>)}</select></label>
        </div>
        <details open={!form.id || undefined} className="rounded-lg border border-zinc-200 p-3">
          <summary className="cursor-pointer font-semibold">Linked learners ({form.links.length})</summary>
          <div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-sm">Class<select className={field} value={classFilter} onChange={e => setClassFilter(e.target.value)}><option value="">All classes</option>{classes.map(c => <option key={c}>{c}</option>)}</select></label><label className="text-sm">Search learner<input className={field} type="search" value={learnerSearch} onChange={e => setLearnerSearch(e.target.value)} /></label></div>
          {classes.filter(c => !classFilter || c === classFilter).map(c => <details key={c} className="mt-2 rounded-lg border border-zinc-200 p-2">
            <summary className="cursor-pointer text-sm font-semibold">{c}</summary>
            {<RecordPages items={visibleLearners.filter(l => (l.class_name || "No class assigned") === c)} resetKey={JSON.stringify([learnerSearch,classFilter])}  render={l => { const link=form.links.find(item=>item.learnerId===l.id); return <div key={l.id} className="border-t border-zinc-100 py-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(link)} onChange={() => toggle(l.id)} />{l.name}</label>
              {link && <div className="ml-5 mt-2 grid gap-2 sm:grid-cols-3"><label className="text-sm">Relationship<select className={field} value={link.relationship} onChange={e => patch(l.id,{relationship:e.target.value})}>{["mother","father","guardian","other"].map(r=><option key={r}>{r}</option>)}</select></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={link.primaryContact} onChange={e=>patch(l.id,{primaryContact:e.target.checked})}/>Primary contact</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={link.emergencyContact} onChange={e=>patch(l.id,{emergencyContact:e.target.checked})}/>Emergency contact</label></div>}
            </div>; }} />}
          </details>)}
        </details>
        {!form.id && <section className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={issueAfterSave} onChange={e=>setIssueAfterSave(e.target.checked)}/>Issue parent portal login now</label>
          {issueAfterSave && <>
            <label className="text-sm font-semibold">School-issued username<input required type="email" autoComplete="off" maxLength={58} className={field} value={username} onChange={e=>setUsername(e.target.value)} placeholder="parentname@kaec.com"/></label>
            <p className="text-sm">Use your own school-issued username. KSI generates a secure temporary password when you save. Only the selected learners will be visible in the parent portal.</p>
          </>}
          {!issueAfterSave && <p className="text-sm">Save the contact only; no portal access will be issued.</p>}
        </section>}
        {form.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={e=>setForm(old=>({...old,active:e.target.checked}))}/>Active family record (does not revoke portal access)</label>}
        <div className="flex flex-wrap gap-3"><button disabled={busy || !form.name.trim() || (!form.id && issueAfterSave && (credentialsVisible || !form.links.length || form.links.length > 30 || !schoolLoginEmail(username, parentLoginDomain)))} className={button}>{!form.id && issueAfterSave ? "Save parent and issue login" : "Save parent"}</button><button type="button" disabled={busy} className="min-h-11 underline" onClick={()=>setOpen(false)}>Cancel</button></div>
      </form>}
      <label className="text-sm font-semibold">Search parents<input className={field} type="search" placeholder="Name, contact, username or learner" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <button type="button" className="min-h-11 text-sm font-semibold text-emerald-900 underline" onClick={()=>setArchived(old=>!old)}>{archived?"Show active records":"Show archived records"}</button>
      {<RecordPages items={matches} resetKey={JSON.stringify([search,archived])}  render={p => {
        const account=p.accountId ? accountMap.get(p.accountId) : undefined;
        const portalStatus=account?.status ?? (p.accountId?"Status unavailable":"No login");
        return <details key={p.id} open={expanded.includes(p.id)} onToggle={e=>{
          const isOpen=e.currentTarget.open;
          setExpanded(old=>isOpen?(old.includes(p.id)?old:[...old,p.id]):old.filter(id=>id!==p.id));
        }} className="rounded-xl border border-zinc-200 p-3">
        <summary className="cursor-pointer break-words font-semibold"><span>{p.name}</span><span className="ml-2 inline-block rounded-full bg-stone-100 px-2 py-1 text-xs font-medium text-zinc-700">{portalStatus}</span>{account && account.status !== "Revoked" && <span className="mt-1 block break-all text-xs font-normal text-zinc-700">Username: {schoolLoginUsername(account.username, parentLoginDomain)}</span>}</summary>
        <div className="mt-3 space-y-3 text-sm">
          <section aria-label="Family contact details" className="space-y-2">
            <h3 className="font-bold">Contact and family relationships ({p.links.length})</h3>
            <p className="break-all">{p.email || "No email"} · {p.phone || "No phone"}</p>{p.alternatePhone && <p>Alternative: {p.alternatePhone}</p>}
            {p.links.map(l=><p key={l.learnerId}>{names.get(l.learnerId) || "Inactive learner"} · {l.relationship}{l.primaryContact?" · Primary":""}{l.emergencyContact?" · Emergency":""}</p>)}
            <button type="button" className="min-h-11 font-semibold text-emerald-900 underline" disabled={busy} onClick={()=>edit(p)}>Edit contact and family links</button>
          </section>
          <section aria-label="Parent portal access" className="space-y-2 rounded-lg border border-zinc-200 bg-stone-50 p-3">
            <h3 className="font-bold">Parent portal access</h3>
            {renderPortalAccess(p,account)}
          </section>
        </div>
      </details>}} />}
      {!matches.length && <p className="text-sm text-zinc-600">No matching parent records.</p>}
    </div>}
  </section>;
}
