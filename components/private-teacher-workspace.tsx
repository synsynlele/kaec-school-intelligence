"use client";

import { useRef, useState, type FormEvent } from "react";

type Kind = "hqls" | "assessment";
type Input = Record<string, string | number>;
type Request = { kind: Kind; requestId: string; input: Input };
type SavedDraft = { id: string; title: string; kind: Kind };
type Generation = { status: "saved"; draft: SavedDraft } | { status: "duplicate" | "unavailable" | "closed" | "ineligible" | "user_limit" | "pilot_limit" | "invalid" | "unauthenticated" };
type Props = {
  drafts: SavedDraft[];
  generate(request: Request): Promise<Generation>;
};
const guidance = {
  duplicate: "That request was already received. Check your drafts before starting another.",
  unavailable: "We couldn’t confirm the save. You can retry the same request without using another generation.",
  closed: "Private generation is not open yet.",
  ineligible: "This account does not have private workspace access.",
  user_limit: "You’ve reached your monthly limit for this type of draft.",
  pilot_limit: "The pilot has reached its generation limit for this month.",
  invalid: "Check the fields before generating your draft.",
  unauthenticated: "Sign in with your verified teacher account to continue.",
};
const fieldStyle = "mt-1 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950";

export function PrivateTeacherWorkspace({ drafts, generate }: Props) {
  const [kind, setKind] = useState<Kind>("hqls");
  const [saved, setSaved] = useState(drafts);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const last = useRef<{ fingerprint: string; requestId: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    const read = (name: string) => String(form.get(name) ?? "").trim();
    const input: Input = {
      subject: read("subject"), classLevel: read("classLevel"), ageRange: read("ageRange"),
      topic: read("topic"), objective: read("objective"),
      ...(kind === "hqls" ? {durationMinutes: Number(read("durationMinutes"))} : {
        title: read("title"), assessmentMode: read("assessmentMode"), totalItems: Number(read("totalItems")),
      }),
    };
    const fingerprint = JSON.stringify({ kind, input });
    const requestId = last.current?.fingerprint === fingerprint ? last.current.requestId : crypto.randomUUID();
    last.current = { fingerprint, requestId };
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await generate({ kind, input, requestId });
      if (result.status === "saved") {
        setSaved((old) => [result.draft, ...old.filter((draft) => draft.id !== result.draft.id)]);
        setMessage("Saved to your private drafts.");
        last.current = null;
      } else {
        setMessage(guidance[result.status]);
        if (result.status !== "duplicate" && result.status !== "unavailable") last.current = null;
      }
    } catch {
      setMessage(guidance.unavailable);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 py-6 text-slate-950 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <header className="md:col-span-2">
        <h1 className="text-2xl font-semibold text-[#0B3268]">Independent Teacher Workspace</h1>
        <p className="mt-2 text-sm text-slate-700">Plan an HQLS lesson or prepare an assessment. These drafts are private and aren’t attached to a school.</p>
      </header>
      <section aria-labelledby="create-draft" className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <h2 id="create-draft" className="text-lg font-semibold">Create a draft</h2>
        <form onSubmit={submit} className="mt-3 grid gap-3">
          <fieldset disabled={busy} className="grid gap-3">
            <label>Draft type<select value={kind} className={fieldStyle} onChange={(event) => setKind(event.target.value === "assessment" ? "assessment" : "hqls")}>
              <option value="hqls">HQLS lesson</option><option value="assessment">Assessment</option>
            </select></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>Subject<input name="subject" required maxLength={120} className={fieldStyle} /></label>
              <label>Class level<input name="classLevel" required maxLength={80} className={fieldStyle} placeholder="e.g. JSS 2" /></label>
              <label>Age range<input name="ageRange" required maxLength={80} className={fieldStyle} placeholder="e.g. 12–14" /></label>
              <label>Topic<input name="topic" required maxLength={200} className={fieldStyle} /></label>
            </div>
            <label>What should learners be able to do?<textarea name="objective" required maxLength={600} rows={3} className={fieldStyle} aria-describedby="no-learner-details" /></label>
            <p id="no-learner-details" className="text-sm text-slate-700">Do not include learner names or identifying information.</p>
            {kind === "hqls" ? (
              <label>Lesson duration (minutes)<input name="durationMinutes" type="number" required min={10} max={240} defaultValue={90} className={fieldStyle} /></label>
            ) : (
              <>
                <label>Assessment title<input name="title" required maxLength={200} className={fieldStyle} /></label>
                <label>Assessment mode<select name="assessmentMode" className={fieldStyle}><option value="objective">Objective</option><option value="subjective">Written response</option><option value="critical_thinking">Critical thinking</option><option value="project">Project</option></select></label>
                <label>Number of items<input name="totalItems" type="number" min={1} max={20} defaultValue={5} required className={fieldStyle} /></label>
              </>
            )}
            <button type="submit" className="min-h-11 rounded-lg bg-[#0B3268] px-4 py-2 text-white disabled:opacity-70">{busy ? "Generating…" : "Generate private draft"}</button>
          </fieldset>
        </form>
        <p role="status" className="mt-3 min-h-5 break-words text-sm text-slate-800">{message}</p>
      </section>
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4" aria-labelledby="private-drafts">
        <h2 id="private-drafts" className="text-lg font-semibold">Your private drafts</h2>
        {saved.length ? <ul className="mt-3 grid gap-2">{saved.map((draft) => <li className="break-words rounded-lg bg-slate-50 p-3" key={draft.id}>
          <p className="font-medium">{draft.title}</p><p className="text-sm text-slate-700">{draft.kind === "hqls" ? "HQLS lesson" : "Assessment"}</p>
        </li>)}</ul> : <p className="mt-3 text-sm text-slate-700">Your saved drafts will appear here.</p>}
      </section>
    </main>
  );
}
