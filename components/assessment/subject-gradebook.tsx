"use client";

import { RecordPages } from "@/components/shared/record-pages";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { CbtGradebookTransfer } from "@/components/assessment/cbt-gradebook-transfer";
import { ImprovementPlanEditor } from "@/components/assessment/improvement-plan-editor";
import { LearningSubjectEnrolment } from "@/components/assessment/learning-subject-enrolment";
import { academicTerms, isAcademicTerm, reportingScope } from "@/lib/learning/academic-term";
import { masteryPolicySummary, readSchoolMasteryPolicy, validMasteryCutoff, type MasteryPreset, type SchoolMasteryPolicy } from "@/lib/learning/mastery-policy";
import { resultSections } from "@/lib/learning/result-report";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { SubjectGradebookScope } from "@/lib/supabase/database";

type Marks = Partial<Record<(typeof resultSections)[number][0], number | null>>;
type Scores = { maxima: Marks; marks: Record<string, Marks> };
type Subject = { id: string; name: string; sheet: Scores | null };
type Learner = { id: string; name: string; subjects: string[] | null };
type Roster = { can_publish: boolean; historical?: boolean; can_download_published?: boolean; subjects: Subject[]; learners: Learner[] };
type Class = { id: string; name: string; academic_session: string | null };

const field = "rounded-lg border border-zinc-300 bg-white px-3 py-2";
const button = "rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-50";
const enrolled = (learner: Learner, subject: Subject) => learner.subjects?.includes(subject.id) === true;
function result(learner: Learner, subject: Subject) {
  if (!learner.subjects) return "Enrolment needed";
  if (!enrolled(learner, subject)) return "Not enrolled";
  if (!subject.sheet) return "Missing";
  const { maxima, marks } = subject.sheet;
  const scores = marks[learner.id];
  if (resultSections.some(([key]) => (maxima[key] ?? 0) > 0 && scores?.[key] == null)) return "Missing";
  return resultSections.reduce((total, [key]) => total + (scores?.[key] ?? 0), 0);
}

export function SubjectGradebook() {
  const router = useRouter();
  const [school, setSchool] = useState("");
  const [classes, setClasses] = useState<Class[]>([]);
  const [policy, setPolicy] = useState<SchoolMasteryPolicy | null>(null);
  const [policyCutoff, setPolicyCutoff] = useState("");
  const [policyPreset, setPolicyPreset] = useState<MasteryPreset>("custom");
  const [policyError, setPolicyError] = useState("");
  const [policyBusy, setPolicyBusy] = useState(false);
  const [selectionChanged, setSelectionChanged] = useState(false);
  const [scope, setScope] = useState<SubjectGradebookScope | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [subject, setSubject] = useState<Subject | null>(null);
  const [scores, setScores] = useState<Scores>({ maxima: {}, marks: {} });
  const [resumptionDate, setResumptionDate] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    async function load() {
      const client = getBrowserSupabaseClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) { router.replace("/sign-in"); return; }
      const { data: profile } = await client.from("profiles").select("default_workspace_id").eq("id", user.id).single();
      if (!profile?.default_workspace_id) throw new Error("Choose your school workspace first.");
      const id = profile.default_workspace_id;
      const { data, error } = await client.from("classes").select("id,name,academic_session").eq("workspace_id", id).order("name");
      if (error) throw new Error(error.message);
      setSchool(id);
      setClasses(data ?? []);
      try {
        const response = await client.rpc("get_learning_school_mastery_policy", { school_id: id });
        if (response.error) throw new Error(response.error.message);
        const current = readSchoolMasteryPolicy(response.data, id);
        setPolicy(current);
        setPolicyCutoff(String(current.progressing_at));
        setPolicyPreset(current.preset === "kns" ? "kns" : "custom");
      } catch (cause) {
        setPolicy(null);
        setPolicyError(cause instanceof Error ? cause.message : "Could not verify school grading policy.");
      }
    }
    void load().catch((error: Error) => setFeedback({ error: true, text: error.message }));
  }, [router]);

  function applyPolicy(current: SchoolMasteryPolicy) {
    setPolicy(current);
    setPolicyCutoff(String(current.progressing_at));
    setPolicyPreset(current.preset === "kns" ? "kns" : "custom");
    setPolicyError("");
  }

  async function refreshPolicy() {
    if (!school || policyBusy || busy) return;
    setPolicyBusy(true); setPolicyError(""); setPolicy(null);
    try {
      const response = await getBrowserSupabaseClient().rpc("get_learning_school_mastery_policy", { school_id: school });
      if (response.error) throw new Error(response.error.message);
      applyPolicy(readSchoolMasteryPolicy(response.data, school));
    } catch (cause) { setPolicyError(cause instanceof Error ? cause.message : "Could not verify school grading policy."); }
    finally { setPolicyBusy(false); }
  }

  const desiredCutoff = Number(policyCutoff);
  const policyDirty = Boolean(policy?.can_configure && (desiredCutoff !== policy.progressing_at || policyPreset !== (policy.preset === "kns" ? "kns" : "custom")));

  async function configurePolicy() {
    if (!policy?.can_configure || policyBusy || busy || !validMasteryCutoff(desiredCutoff) || (policyPreset === "kns" && desiredCutoff !== 50)) return;
    if (!window.confirm(`Set the grading policy for ${policy.school_name} only? ${masteryPolicySummary(desiredCutoff)}. Published reports stay unchanged.`)) return;
    setPolicyBusy(true); setPolicyError("");
    try {
      const response = await getBrowserSupabaseClient().rpc("set_learning_school_mastery_policy", { school_id: school, desired_cutoff: desiredCutoff, desired_preset: policyPreset, expected_revision: policy.revision });
      if (response.error) {
        if (response.error.code === "40001") setPolicy(null);
        throw new Error(response.error.message);
      }
      applyPolicy(readSchoolMasteryPolicy(response.data, school));
      setFeedback({ error: false, text: "School grading policy saved for future publications. Existing reports were not changed." });
    } catch (cause) { setPolicyError(cause instanceof Error ? cause.message : "Could not save school grading policy."); }
    finally { setPolicyBusy(false); }
  }

  async function perform(task: () => Promise<void>) {
    setBusy(true);
    setFeedback(null);
    try { await task(); }
    catch (error) { setFeedback({ error: true, text: error instanceof Error ? error.message : "The action failed." }); }
    finally { setBusy(false); }
  }

  async function open(next: SubjectGradebookScope) {
    const { data, error } = await getBrowserSupabaseClient().rpc("get_learning_subject_gradebook", next);
    if (error) throw new Error(error.message);
    const loaded = data as unknown as Roster;
    setRoster(loaded);
    setScope(next);
    return loaded;
  }

  function select(item: Subject | null) {
    setSubject(item);
    setScores(item?.sheet ?? { maxima: {}, marks: {} });
    setDirty(false);
  }

  function loadClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty && !window.confirm("Discard unsaved marks?")) return;
    const form = new FormData(event.currentTarget);
    const selected = classes.find(({ id }) => id === form.get("class"));
    const term = form.get("term");
    if (!isAcademicTerm(term)) {
      setFeedback({ error: true, text: "Choose the academic term explicitly." });
      return;
    }
    if (!selected?.academic_session) {
      setFeedback({ error: true, text: "Set the academic session for this class in Academic Setup first." });
      return;
    }
    void perform(async () => {
      await open({ school_id: school, target_class: selected.id, school_session: selected.academic_session!,
        school_term: term, report_period: String(form.get("period")) });
      setSelectionChanged(false);
      setResumptionDate("");
      select(null);
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scope || !subject || !roster || roster.historical || selectionChanged) return;
    const marks = Object.fromEntries(roster.learners.filter(item => enrolled(item, subject) && scores.marks[item.id])
      .map(item => [item.id, scores.marks[item.id]]));
    void perform(async () => {
      const { error } = await getBrowserSupabaseClient().rpc("save_learning_subject_gradebook", {
        ...scope, target_subject: subject.id, new_sheet: { maxima: scores.maxima, marks }, previous_sheet: subject.sheet,
      });
      if (error) throw new Error(error.message);
      const updated = await open(scope);
      select(updated.subjects.find(({ id }) => id === subject.id) ?? null);
      setFeedback({ error: false, text: "Subject marks saved." });
    });
  }

  function publish() {
    if (!scope || !roster || roster.historical || !policy || policy.school_id !== scope.school_id || policyDirty || policyBusy || selectionChanged || dirty || !window.confirm(`Approve and publish ${reportingScope(classes.find(c => c.id === scope.target_class)?.name ?? "Class", scope.school_session, scope.school_term, scope.report_period)}? Grading: ${masteryPolicySummary(policy.progressing_at)}. Previously published reports for these learners in this exact period will be replaced.`)) return;
    void perform(async () => {
      const { data, error } = await getBrowserSupabaseClient().rpc("approve_learning_subject_gradebook_with_policy", { ...scope, expected_revision: policy.revision, expected_cutoff: policy.progressing_at, next_resumption_date: resumptionDate || null, reviewed_sheet: { ...roster, subjects: roster.subjects.map(item => ({ ...item })), learners: roster.learners.map(item => ({ ...item })) } });
      if (error) {
        if (error.code === "40001") {
          setPolicy(null);
          setPolicyError("Grading policy changed. Reload the school policy and review it before publishing. Nothing was published.");
        }
        throw new Error(error.message);
      }
      setFeedback({ error: false, text: `${data} class reports published.` });
    });
  }

  function withdraw() {
    if (!scope || !roster?.can_publish || selectionChanged) return;
    const reason = window.prompt(`Unpublish ${reportingScope(classes.find(c => c.id === scope.target_class)?.name ?? "Class", scope.school_session, scope.school_term, scope.report_period)} from both portals? Enter the reason for withdrawal.`)?.trim();
    if (!reason) return;
    void perform(async () => {
      const { report_period, ...period } = scope;
      const { data, error } = await getBrowserSupabaseClient().rpc("withdraw_learning_class_reports", {
        ...period, report_kind: report_period, reason,
      });
      if (error) throw new Error(error.message);
      setFeedback({ error: false, text: data ? `${data} reports unpublished from both portals.` : "No published reports to withdraw for this class and period." });
    });
  }

  function download() {
    if (!scope) return;
    void perform(async () => {
      const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
      if (!session) throw new Error("Sign in again to download reports.");
      const query = new URLSearchParams({ ...scope, report_kind: scope.report_period });
      const response = await fetch(`/api/learning/term-report?${query}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
      if (!response.ok) throw new Error("No published class report is available.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "ksi-class-results.pdf";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  const ready = Boolean(roster?.learners.length) && roster?.learners.every(learner =>
    roster.subjects.some(item => enrolled(learner, item)) && roster.subjects.every(item => result(learner, item) !== "Missing"));

  return (
    <main className="mx-auto ksi-workspace-width space-y-5 px-4 py-6 sm:px-8">
      <nav className="flex gap-4 text-sm font-semibold text-emerald-900"><Link href="/assessment">Assess</Link><Link href="/assessment/cbt">Manage CBT</Link><Link href="/setup/teaching-map">Class subjects and enrolment</Link></nav>
      <h1 className="text-3xl font-bold">Class scores and results</h1>
      <section aria-label="School grading policy" className="space-y-2 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">School grading policy{policy ? ` · ${policy.school_name}` : ""}</h2>
          <button type="button" className={field} disabled={!school || policyBusy || busy} onClick={() => void refreshPolicy()}>Reload school policy</button>
        </div>
        {policyError && <p role="alert" className="text-sm text-red-800">{policyError}</p>}
        {!policy ? <p className="text-sm">Publication waits until the school grading policy is verified.</p> : <>
          <p className="text-sm font-semibold">Current: {masteryPolicySummary(policy.progressing_at)}</p>
          {!policy.configured && <p className="text-sm text-zinc-600">Legacy 60% setting. School administrators can explicitly choose a policy for future reports.</p>}
          {policy.can_configure && <details className="space-y-2">
            <summary className="cursor-pointer font-semibold text-emerald-900">Change policy for this school</summary>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={field} aria-pressed={policyPreset==="kns"} disabled={policyBusy || busy} onClick={() => { setPolicyPreset("kns"); setPolicyCutoff("50"); }}>Use KNS preset (50%)</button>
              <button type="button" className={field} aria-pressed={policyPreset==="custom"} disabled={policyBusy || busy} onClick={() => setPolicyPreset("custom")}>Custom threshold</button>
            </div>
            <label className="grid gap-1 text-sm font-semibold">Progressing starts at (%)
              <input className={field} type="number" min={1} max={99} step={1} disabled={policyPreset==="kns" || policyBusy || busy} value={policyCutoff} onChange={event => setPolicyCutoff(event.target.value)} />
            </label>
            <p className="text-sm">{validMasteryCutoff(desiredCutoff) ? masteryPolicySummary(desiredCutoff) : "Enter a whole percentage between 1 and 99."}</p>
            <p className="text-sm text-zinc-600">This setting changes future approved reports only. Previously published reports retain their original mastery guide.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} disabled={policyBusy || busy || !validMasteryCutoff(desiredCutoff) || (policy.configured && !policyDirty)} onClick={() => void configurePolicy()}>Save school grading policy</button>
              <button type="button" className={field} disabled={policyBusy || busy || !policyDirty} onClick={() => applyPolicy(policy)}>Cancel unsaved policy changes</button>
            </div>
          </details>}
        </>}
      </section>
      <form onSubmit={loadClass} onChange={(event) => { if (scope) { const selected = new FormData(event.currentTarget); setSelectionChanged(selected.get("class") !== scope.target_class || selected.get("term") !== scope.school_term || selected.get("period") !== scope.report_period); } }} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1">Class<select name="class" required disabled={busy} className={field}><option value="">Choose a class</option>{classes.map(item =>
          <option key={item.id} value={item.id}>{item.name}{item.academic_session ? ` · ${item.academic_session}` : ""}</option>)}</select></label>
        <label className="grid gap-1">Term<select name="term" required defaultValue="" disabled={busy} className={field}><option value="">Choose term</option>{academicTerms.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="grid gap-1">Period<select name="period" disabled={busy} className={field}><option value="midterm">Mid-Term</option><option value="term">Terminal</option></select></label>
        <button className={button} disabled={!school || busy}>Open class</button>
      </form>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      {selectionChanged && <p role="status">Selection changed. Open the class again before saving or publishing. Return to the loaded selection to recover unsaved marks, or confirm a reload.</p>}
      {roster && scope && !selectionChanged && <>
        <h2 className="text-xl font-semibold">{reportingScope(classes.find(c => c.id === scope.target_class)?.name ?? "Class", scope.school_session, scope.school_term, scope.report_period)}</h2>
        {roster.historical && <section className="rounded-xl border bg-slate-50 p-4 text-sm"><p className="font-bold">Previous session — read-only history</p><p>These are the original learner and subject records. Promotion does not rewrite these marks or published reports.</p>{roster.can_download_published&&<button type="button" className={field} disabled={busy} onClick={download}>Download published class PDF</button>}</section>}
        {roster.can_publish && <>
          <Link href={`/setup/teaching-map?class=${encodeURIComponent(scope.target_class)}`} className="font-semibold text-emerald-900 underline">Assign subjects and teachers</Link>
          <LearningSubjectEnrolment key={scope.target_class} schoolId={school} classes={classes.filter(item => item.id === scope.target_class)} />
        </>}
        {roster.can_publish && <ImprovementPlanEditor key={`${scope.target_class}:${scope.school_session}`} scope={scope} learners={roster.learners} />}
        {!roster.subjects.length && <p>No teaching assignments are available for this class.</p>}
        <div className="flex flex-wrap gap-2">{roster.subjects.map(item => <button type="button" key={item.id}
          disabled={busy} aria-pressed={subject?.id === item.id} className={subject?.id === item.id ? button : field}
          onClick={() => { if (!dirty || window.confirm("Discard unsaved marks?")) select(item); }}>{item.name}</button>)}</div>
        {subject && <form onSubmit={save} className="space-y-3 rounded-xl border p-4">
          <h3 className="font-semibold">{subject.name} score sheet</h3>
          {!roster.learners.some(item => enrolled(item, subject)) && <p className="text-sm">No learners are enrolled in this subject. Set their subject enrolment first.</p>}
          <p className="text-sm">Set maxima that total 100. Use 0 for an unused component. Leave missing marks blank.</p>
          <fieldset disabled={busy || roster.historical} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <legend className="sr-only">Component maxima</legend>
            {resultSections.map(([key, label]) => <label className="grid content-end gap-1 text-sm" key={key}>{label} maximum
              <input className={field} type="number" min={0} max={100} step="any" required value={scores.maxima[key] ?? ""}
                onChange={(e) => { setScores({ ...scores, maxima: { ...scores.maxima, [key]: e.target.value === "" ? null : e.target.valueAsNumber } }); setDirty(true); }} /></label>)}
          </fieldset>
          <p className="text-sm text-zinc-600 md:hidden">Swipe the table to see all marks.</p>
          <div role="region" aria-label="Subject marks" tabIndex={0} className="overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-emerald-900"><table className="ksi-gradebook-table w-full text-left text-sm">
            <thead><tr><th scope="col" className="p-2">Learner</th>{resultSections.map(([key,label]) => <th scope="col" className="p-2" key={key}>{label}</th>)}</tr></thead>
            <tbody>{<RecordPages items={roster.learners.filter(item => enrolled(item, subject))} tableColumns={resultSections.length + 1} render={learner => (
              <tr key={learner.id} className="border-t"><th scope="row" className="p-2">{learner.name}</th>
                {resultSections.map(([key,label]) => <td className="p-1" key={key}><input aria-label={`${learner.name} ${label}`} className={`${field} w-24`} type="number" min={0} max={scores.maxima[key] ?? 100} step="any"
                  disabled={busy || roster.historical} value={scores.marks[learner.id]?.[key] ?? ""} onChange={(e) => {
                    const value = e.target.value === "" ? null : e.target.valueAsNumber;
                    setScores(current => ({ ...current, marks: { ...current.marks, [learner.id]: { ...current.marks[learner.id], [key]: value } } }));
                    setDirty(true);
                  }} /></td>)}</tr>)} />}</tbody>
          </table></div>
          {!roster.historical&&<button className={button} disabled={!dirty || busy}>Save subject marks</button>}
        </form>}
        {subject && !roster.historical && (dirty || !(subject.sheet?.maxima.objective ?? 0)) && <p className="text-sm">Save the subject marks and set an Objective maximum above zero to import CBT marks.</p>}
        {subject && !roster.historical && !dirty && (subject.sheet?.maxima.objective ?? 0)>0 && <CbtGradebookTransfer
          key={`${scope.target_class}:${scope.school_session}:${scope.school_term}:${scope.report_period}:${subject.id}:${JSON.stringify(subject.sheet)}`}
          scope={scope} subjectId={subject.id} learners={roster.learners} disabled={busy || selectionChanged} onBusyChange={setBusy}
          onImported={async count => { await perform(async () => {
            const updated = await open(scope);
            select(updated.subjects.find(({ id }) => id === subject.id) ?? null);
            setFeedback({ error: false, text: `${count} CBT objective marks imported. Official reports were not published.` });
          }); }} />}
        {roster.can_publish && <section className="space-y-3 rounded-xl border p-4">
          <h3 className="font-semibold">Review and publish class results</h3>
          {roster.learners.some(item => !item.subjects) && <p role="status" className="text-sm text-amber-900">Confirm subject enrolment for every learner before publishing. Only selected subjects appear on each report.</p>}
          <p className="text-sm">To correct a published report, save the revised subject marks and approve the class again.</p>
          <p className="text-sm text-zinc-600 md:hidden">Swipe the table to see all subjects.</p>
          <div role="region" aria-label="Class results review" tabIndex={0} className="overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-emerald-900"><table className="ksi-gradebook-table w-full text-left text-sm">
            <thead><tr><th scope="col" className="p-2">Learner</th>{roster.subjects.map(item => <th scope="col" className="p-2" key={item.id}>{item.name}</th>)}</tr></thead>
            <tbody>{<RecordPages items={roster.learners} tableColumns={roster.subjects.length + 1} render={learner => <tr className="border-t" key={learner.id}><th scope="row" className="p-2">{learner.name}</th>
              {roster.subjects.map(item => <td className="p-2" key={item.id}>{result(learner, item)}</td>)}</tr>} />}</tbody>
          </table></div>
          <label className="grid max-w-sm gap-1 text-sm font-semibold">
            Resumption date
            <input type="date" className={field} value={resumptionDate} disabled={busy}
              onChange={event => setResumptionDate(event.target.value)} />
            <span className="font-normal text-zinc-600">Applies to every report in this release. Leave blank to keep the previously published date, if any.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy || policyBusy || !policy || policyDirty || dirty || !ready} onClick={publish}>Approve and publish whole class</button>
            <button type="button" className={field} disabled={busy} onClick={download}>Download published class PDF</button>
            <button type="button" className={`${field} font-semibold text-red-800`} disabled={busy} onClick={withdraw}>Unpublish class reports</button>
          </div>
        </section>}
      </>}
    </main>
  );
}
