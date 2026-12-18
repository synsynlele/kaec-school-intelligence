"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { hqlsStageDefinitions, isCompleteHqlsStageCount } from "@/lib/domain/hqls";

type Kind = "hqls" | "assessment";
type Input = Record<string, string | number>;
type Request = { kind: Kind; requestId: string; input: Input };
type SavedDraft = { id: string; title: string; kind: Kind };
type Generation = { status: "saved"; draft: SavedDraft } | { status: "duplicate" | "unavailable" | "closed" | "ineligible" | "user_limit" | "pilot_limit" | "invalid" | "unauthenticated" };
type LessonBrand = { schoolName: string; logoDataUrl?: string | null };
type Props = {
  lessonBrand?: LessonBrand;
  drafts: SavedDraft[];
  openDraft(id: string, signal: AbortSignal): Promise<unknown>;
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

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function DraftField({ label, value, ordered = false }: { label: string; value: unknown; ordered?: boolean }) {
  const lines = Array.isArray(value) ? value.filter((line): line is string => typeof line === "string" && Boolean(line.trim())) : [];
  const List = ordered ? "ol" : "ul";
  return typeof value === "string" && value.trim() ? (
    <div className="mt-3"><h4 className="font-semibold">{label}</h4><p className="whitespace-pre-wrap">{value}</p></div>
  ) : lines.length ? (
    <div className="mt-3"><h4 className="font-semibold">{label}</h4><List className={ordered ? "list-[upper-alpha] pl-5" : "list-disc pl-5"}>{lines.map((line, index) => <li className="whitespace-pre-wrap" key={index}>{line}</li>)}</List></div>
  ) : null;
}

const lessonFields = [
  ["purpose", "Purpose"], ["experience", "Activity and materials"], ["teacherPrompts", "Prompts to use"],
  ["learnerActions", "Learner actions"], ["guideGuardrails", "Teacher guidance"], ["evidenceToNotice", "Evidence to notice"],
  ["productiveStruggle", "Productive struggle"], ["teachingContent", "Teaching content"],
  ["respondsToFirstAttempt", "Responding to the first attempt"], ["reflectionPrompt", "Reflection"],
  ["transferTask", "Independent transfer task"],
] as const;

function ReaderBrand({ brand }: { brand?: LessonBrand }) {
  const school = brand?.schoolName.trim();
  const schoolLogo = school && brand?.logoDataUrl &&
    brand.logoDataUrl.length <= 900_024 && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(brand.logoDataUrl) ? brand.logoDataUrl : null;
  return <div className="flex min-w-0 items-center gap-3">
    {/* eslint-disable-next-line @next/next/no-img-element -- School branding is an already-authorised local image; KSI uses a bundled SVG. */}
    <img src={schoolLogo || "/ksi-mark.svg"} width={48} height={48} alt="" className="h-12 w-12 shrink-0 rounded-md bg-white object-contain p-1" />
    <div className="min-w-0">
      <p className="break-words text-sm font-semibold text-white">{school || "KAEC School Intelligence"}</p>
      <p className="text-xs uppercase tracking-widest text-sky-200">HQLS lesson plan{school ? " · by KSI" : ""}</p>
    </div>
  </div>;
}

function OpenDraft({ draft, openDraft, onClose, brand }: { draft: SavedDraft; openDraft: Props["openDraft"]; onClose(): void; brand?: LessonBrand }) {
  const [result, setResult] = useState<{ pending?: boolean; content?: Record<string, unknown> }>(() => ({ pending: true }));
  const heading = useRef<HTMLHeadingElement>(null);
  const loader = useRef(openDraft);
  useEffect(() => {
    heading.current?.focus();
    const abort = new AbortController();
    void loader.current(draft.id, abort.signal).then((content) => {
      if (!abort.signal.aborted) setResult({ content: record(content) ?? undefined });
    }).catch(() => { if (!abort.signal.aborted) setResult({}); });
    return () => abort.abort();
  }, [draft.id]);
  const content = result.content;
  const rows = draft.kind === "hqls" ? content?.stages : content?.items;
  const sections = Array.isArray(rows) ? rows.map(record).filter((row): row is Record<string, unknown> => row !== null) : [];
  const isLesson = draft.kind === "hqls";
  const stageTitles = isLesson && isCompleteHqlsStageCount(sections.length)
    ? hqlsStageDefinitions(sections.length).map(stage => stage.title) : [];
  const stageId = (index: number) => "hqls-" + draft.id + "-stage-" + (index + 1);
  return <section aria-labelledby="opened-draft" className="min-w-0 break-words rounded-xl border border-slate-200 bg-white p-4 md:col-span-2">
    <button type="button" onClick={onClose} className="min-h-11 text-[#0B3268] underline">Close draft</button>
    <header className={isLesson ? "mt-2 rounded-xl border-b-4 border-sky-500 bg-[#0D3D61] p-4 text-white sm:p-6" : ""}>
      {isLesson && <ReaderBrand brand={brand} />}
      <h2 ref={heading} tabIndex={-1} id="opened-draft" className={isLesson ? "mt-4 text-2xl font-bold sm:text-3xl" : "text-xl font-bold"}>{draft.title}</h2>
      <p className={isLesson ? "mt-2 text-sm text-sky-100" : "mt-2 text-sm text-slate-700"}>Private teacher copy. Review before using in class.</p>
    </header>
    {result.pending ? <p role="status" className="mt-3">Opening your draft…</p> : !sections.length ? (
      <p role="status" className="mt-3">This draft couldn’t be opened. Close it and try again.</p>
    ) : draft.kind === "hqls" ? <>
      <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 pb-4">
        <DraftField label="Lesson intent" value={content?.lessonIntent} />
      </div>
      <nav aria-label="Jump to lesson stage" className="mt-4">
        <p className="font-semibold text-[#0D3D61]">Classroom map</p>
        <ol className="mt-2 grid gap-2 sm:grid-cols-2">
          {sections.map((stage, index) => <li className="min-w-0" key={index}>
            <a href={"#" + stageId(index)} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-[#0D3D61] hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-700">
              <span aria-hidden="true" className="rounded bg-sky-100 px-2 py-1">{index + 1}</span>
              {stageTitles[index] ?? (typeof stage.title === "string" ? stage.title : "Lesson stage")}
            </a>
          </li>)}
        </ol>
      </nav>
      {sections.map((stage, index) => <section id={stageId(index)} className="mt-5 scroll-mt-6 overflow-hidden rounded-xl border border-slate-200" key={index}>
        <h3 className="bg-[#0D3D61] px-4 py-3 text-lg font-semibold text-white">
          {index + 1}. {stageTitles[index] ?? (typeof stage.title === "string" ? stage.title : "Lesson stage")}
        </h3>
        <div className="grid gap-x-7 px-4 pb-4 leading-relaxed text-slate-800">
          {lessonFields.map(([field, label]) => <DraftField key={field} label={label} value={stage[field]} />)}
        </div>
      </section>)}
    </> : <>
      <DraftField label="Learner instructions" value={content?.studentInstructions} />
      {sections.map((item, index) => <section className="mt-5 border-t pt-4" key={index}>
        <h3 className="text-lg font-semibold">Question {index + 1}{typeof item.marks === "number" ? " · " + item.marks + " marks" : ""}</h3>
        <DraftField label="Question" value={item.prompt} />
        <DraftField label="Options" value={item.options} ordered />
        <DraftField label="What to submit" value={item.deliverable} />
        <DraftField label="Constraints" value={item.constraints} />
      </section>)}
      <details className="mt-6 rounded-lg border border-slate-300 p-3">
        <summary className="cursor-pointer font-semibold">Teacher only: answers and marking guide</summary>
        {sections.map((item, index) => <section className="mt-4 border-t pt-3" key={index}>
          <h3 className="font-semibold">Question {index + 1}</h3>
          <DraftField label="Answer" value={item.correctAnswer} />
          <DraftField label="Why" value={item.answerRationale} />
          <DraftField label="Expected evidence" value={item.expectedEvidence} />
          <DraftField label="Marking guide" value={item.markingGuide} />
        </section>)}
      </details>
    </>}
  </section>;
}

export function PrivateTeacherWorkspace({ drafts, generate, openDraft, lessonBrand }: Props) {
  const [kind, setKind] = useState<Kind>("hqls");
  const [saved, setSaved] = useState(drafts);
  const [opened, setOpened] = useState<SavedDraft | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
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
        if (result.draft.kind === "hqls") setOpened(result.draft);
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
          <button type="button" aria-label={"Open " + draft.title} className="min-h-11 text-[#0B3268] underline" onClick={(event) => {
            opener.current = event.currentTarget;
            setOpened(draft);
          }}>Open draft</button>
        </li>)}</ul> : <p className="mt-3 text-sm text-slate-700">Your saved drafts will appear here.</p>}
      </section>
      {opened && <OpenDraft key={opened.id} draft={opened} openDraft={openDraft} brand={lessonBrand} onClose={() => {
        setOpened(null);
        opener.current?.focus();
      }} />}
    </main>
  );
}
