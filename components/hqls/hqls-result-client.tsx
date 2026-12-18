"use client";

import { SchoolLessonReader } from "./hqls-lesson-reader";
import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { readHqlsAdvice } from "@/lib/hqls/advisory-review";
import { ContentAdviceSummary, StageContentAdvice } from "./content-advice";
import { hqlsTimingLabel, hqlsPacingNotes } from "@/lib/hqls/timing";
import { hqlsStageDefinition, isCompleteHqlsStageCount } from "@/lib/domain/hqls";
import { parseHqlsStageContent, type HqlsStageContent } from "@/lib/hqls/engine";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

const schoolReaderPreview = process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_KSI_SCHOOL_READER_PREVIEW === "true" &&
  /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+\/?$/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

type Lesson = {
  id: string;
  workspace_id: string;
  title: string;
  topic: string;
  objective: string;
  status: "draft" | "validated" | "archived";
  age_range: string | null;
  duration_minutes: number | null;
  class_id: string | null;
  subject_id: string | null;
  source_context: unknown;
  updated_at: string;
};

type ResultState = {
  workspaceName: string;
  workspaceBrand?: { schoolName: string; logoDataUrl?: string | null };
  lesson: Lesson;
  subjectName: string;
  className: string;
  stages: HqlsStageContent[];
  fidelity: { passed: boolean; score: number } | null;
};

function sourceLabels(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;
      const title = (item as Record<string, unknown>).title;
      return typeof title === "string" ? title : null;
    })
    .filter((item): item is string => Boolean(item));
}

export function HqlsResultClient({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const [state, setState] = useState<ResultState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const supabase = getBrowserSupabaseClient();
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        router.replace("/sign-in");
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("default_workspace_id")
        .eq("id", user.id)
        .single();
      if (profileError) throw profileError;
      if (!profile.default_workspace_id) {
        throw new Error("Choose an active workspace before opening this HQLS lesson.");
      }
      const workspaceId = profile.default_workspace_id;

      const [workspaceResult, lessonResult, stageResult, fidelityResult] = await Promise.all([
        schoolReaderPreview
          ? supabase.from("workspaces").select("name,workspace_type,logo_url").eq("id", workspaceId).single()
          : supabase.from("workspaces").select("name").eq("id", workspaceId).single(),
        supabase
          .from("lessons")
          .select("id,workspace_id,title,topic,objective,status,age_range,duration_minutes,class_id,subject_id,source_context,updated_at")
          .eq("workspace_id", workspaceId)
          .eq("id", lessonId)
          .single(),
        supabase
          .from("lesson_stages")
          .select("stage_number,content")
          .eq("lesson_id", lessonId)
          .order("stage_number"),
        supabase
          .from("hqls_fidelity_checks")
          .select("passed,score,created_at")
          .eq("workspace_id", workspaceId)
          .eq("lesson_id", lessonId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const firstError =
        workspaceResult.error ?? lessonResult.error ?? stageResult.error ?? fidelityResult.error;
      if (firstError) throw firstError;
      if (!workspaceResult.data || !lessonResult.data || !stageResult.data || !isCompleteHqlsStageCount(stageResult.data.length)) {
        throw new Error("This HQLS lesson is unavailable or incomplete in the active workspace.");
      }

      let subjectName = "Subject not linked";
      let className = "Class not linked";
      if (lessonResult.data.subject_id) {
        const { data } = await supabase
          .from("subjects")
          .select("name")
          .eq("workspace_id", workspaceId)
          .eq("id", lessonResult.data.subject_id)
          .maybeSingle();
        if (data?.name) subjectName = data.name;
      }
      if (lessonResult.data.class_id) {
        const { data } = await supabase
          .from("classes")
          .select("name")
          .eq("workspace_id", workspaceId)
          .eq("id", lessonResult.data.class_id)
          .maybeSingle();
        if (data?.name) className = data.name;
      }

      if (!cancelled) {
        setState({
          workspaceName: workspaceResult.data.name,
          workspaceBrand: schoolReaderPreview && "workspace_type" in workspaceResult.data && workspaceResult.data.workspace_type === "school"
            ? { schoolName: workspaceResult.data.name, logoDataUrl: "logo_url" in workspaceResult.data && typeof workspaceResult.data.logo_url === "string" ? workspaceResult.data.logo_url : null }
            : undefined,
          lesson: lessonResult.data as Lesson,
          subjectName,
          className,
          stages: stageResult.data.map((row, index) =>
            parseHqlsStageContent(row.content, index + 1),
          ),
          fidelity: fidelityResult.data
            ? {
                passed: fidelityResult.data.passed,
                score: Number(fidelityResult.data.score ?? 0),
              }
            : null,
        });
      }
    }

    void load()
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "The HQLS lesson could not be opened.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, router]);

  async function validateLesson() {
    if (!state || validating || state.lesson.status !== "draft") return;
    if (!window.confirm(
      "Have you personally reviewed all HQLS stages, the examples, activities, answers and AI suggestions? Select OK to validate this lesson as the teacher. AI feedback is advisory.",
    )) return;

    setValidating(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getBrowserSupabaseClient();
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session) throw new Error("Your session has expired. Sign in again.");

      const response = await fetch("/api/hqls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          action: "save_edits",
          lessonId: state.lesson.id,
          stages: state.stages,
          markReviewed: true,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(
        typeof payload.error === "string" ? payload.error : "Teacher validation could not be saved.",
      );
      if (!payload.lesson || payload.lesson.status !== "validated") {
        throw new Error("The server did not confirm teacher validation. Please retry.");
      }
      setState((current) => current ? {
        ...current,
        lesson: payload.lesson as Lesson,
      } : current);
      // The download control is a sibling of this result view, so update it
      // immediately after the authenticated server confirms teacher approval.
      window.dispatchEvent(new CustomEvent("ksi:hqls-lesson-validated", {
        detail: { lessonId: state.lesson.id },
      }));
      setNotice("Lesson validated by you. Download Lesson PDF is now available. Automated suggestions remain advisory.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Teacher validation failed.");
    } finally {
      setValidating(false);
    }
  }

  function lessonActions(position: "top" | "bottom") {
    return (
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap" role="group" aria-label={`Lesson result actions at the ${position}`}>
        {state?.lesson.status === "draft" ? (
          <button type="button" onClick={() => void validateLesson()} disabled={validating}
            className="min-h-11 rounded-xl bg-emerald-950 px-4 py-2.5 text-center text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">
            {validating ? "Validating…" : "Validate Lesson"}
          </button>
        ) : null}
        {state?.lesson.status === "validated" ? (
          <Link href={`/assessment?lesson=${encodeURIComponent(state.lesson.id)}`}
            className="min-h-11 rounded-xl bg-emerald-950 px-4 py-2.5 text-center text-sm font-semibold text-white">
            Build Assessment
          </Link>
        ) : null}
        {state?.lesson.status !== "archived" && state ? (
          <Link href={`/hqls/edit?lesson=${encodeURIComponent(state.lesson.id)}`}
            className="min-h-11 rounded-xl border border-zinc-300 px-4 py-2.5 text-center text-sm font-semibold text-zinc-800">
            Edit / Improve
          </Link>
        ) : null}
        <Link href="/hqls" className="min-h-11 rounded-xl border border-zinc-300 px-4 py-2.5 text-center text-sm font-semibold text-zinc-800">New Lesson</Link>
      </div>
    );
  }

  if (loading) {
    return <div className="flex min-h-[55vh] items-center justify-center px-5 text-sm text-zinc-500">Opening HQLS lesson…</div>;
  }
  if (!state) {
    return <div className="mx-auto max-w-3xl px-5 py-10"><div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{error ?? "HQLS lesson unavailable."}</div></div>;
  }

  const advice = readHqlsAdvice(state.lesson.source_context);
  const sources = sourceLabels(state.lesson.source_context);
  const pacingNotes = hqlsPacingNotes(state.lesson.source_context);

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
      <div className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase text-emerald-900">{state.lesson.status === "validated" ? "Ready" : state.lesson.status}</span>
              {state.fidelity ? (
                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${state.fidelity.passed ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                  {state.fidelity.passed ? "HQLS sequence checks passed" : "HQLS sequence needs review"}
                </span>
              ) : null}
            </div>
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800">HQLS Lesson Result</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl"><KsiFeatureIcon feature="lesson" size="lg" />{state.lesson.title}</h1>
            <p className="mt-3 text-sm leading-6 text-zinc-600">{state.lesson.objective}</p>
            <p className="mt-3 text-xs text-zinc-500">
              {state.subjectName} · {state.className} · {state.lesson.age_range || "Age not recorded"} · {state.lesson.duration_minutes ?? "—"} minutes
            </p>
            <p className="mt-1 text-xs text-zinc-400">{state.workspaceName} · Updated {new Date(state.lesson.updated_at).toLocaleDateString()}</p>
            {sources.length ? <p className="mt-3 text-xs text-zinc-500">Sources: {sources.join(", ")}</p> : null}
          </div>
          {lessonActions("top")}
        </div>
      </div>

      {error ? <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p> : null}
      <p className="mt-4 text-sm text-zinc-600">Suggested timings total the lesson duration. Adjust pacing to your class. Automated sequence checks do not certify subject accuracy; review examples, tasks and answers before teaching.</p>
      <ContentAdviceSummary advice={advice} />
      {pacingNotes.length ? (
        <aside className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
          <h2 className="font-semibold">Teacher pacing notes</h2>
          <p className="mt-1">Use the suggested stage timings below. Adjust the pace to your learners.</p>
          <ul className="mt-2 list-disc pl-5">{pacingNotes.map((note, index) => <li key={index}>{note}</li>)}</ul>
        </aside>
      ) : null}
      {state.workspaceBrand ? <SchoolLessonReader id={state.lesson.id} title={state.lesson.title} intent={state.lesson.objective}
        stages={state.stages} brand={state.workspaceBrand}
        stageExtras={(index) => <>
          <p className="mt-3 text-sm font-semibold text-[#0D3D61]">{hqlsTimingLabel(state.lesson.duration_minutes, index + 1, state.stages.length === 6 ? 6 : 7)}</p>
          <StageContentAdvice advice={advice} stageNumber={index + 1} />
        </>} /> : <div className="mt-5 grid gap-4">
        {state.stages.map((stage) => {
          const definition = hqlsStageDefinition(stage.stageNumber, stage.stageKey);
          return (
            <article key={stage.stageKey} className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800">Stage {stage.stageNumber}</p>
              <h2 className="mt-1 text-xl font-semibold text-zinc-950 sm:text-2xl">{definition.title}</h2>
              <p className="mt-2 text-sm leading-6 text-zinc-500">{definition.purpose}</p>
              <p className="mt-2 text-sm font-medium text-emerald-800">{hqlsTimingLabel(state.lesson.duration_minutes, stage.stageNumber, state.stages.length === 6 ? 6 : 7)}</p>
              <StageContentAdvice advice={advice} stageNumber={stage.stageNumber} />
              <ClassroomStage stage={stage} />
            </article>
          );
        })}
      </div>}

      <div className="mt-6 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5">
        <p className="mb-3 text-sm text-zinc-600">Teacher validation is manual. Check all stages and any suggestions before approving.</p>
        {lessonActions("bottom")}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/saved-work" className="rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800">Manage Saved Work</Link>
        <Link href="/dashboard" className="rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-800">Dashboard</Link>
      </div>
    </main>
  );
}

function ClassroomStage({ stage }: { stage: HqlsStageContent }) {
  const hasGuidance = stage.evidenceToNotice.length > 0 || stage.guideGuardrails.length > 0 ||
    Boolean(stage.respondsToFirstAttempt) || (stage.stageNumber !== 4 && Boolean(stage.productiveStruggle));
  return (
    <>
      <div className={`mt-5 grid gap-4 ${stage.stageNumber === 5 ? "" : "md:grid-cols-2"}`}>
        {stage.stageNumber === 1 ? <>
          <ResultBlock title="Curiosity hook - teacher says / shows" text={stage.experience} />
          <ResultList title="One question to leave open" items={stage.teacherPrompts} />
          <ResultList title="Learners notice / wonder" items={stage.learnerActions} />
        </> : null}
        {stage.stageNumber === 2 ? <>
          <ResultBlock title="What learners already think" text={stage.experience} />
          <ResultList title="Ask briefly (no task yet)" items={stage.teacherPrompts} />
          <ResultList title="Crude ideas to listen for" items={stage.learnerActions} />
          <ResultList title="Do not correct yet" items={stage.guideGuardrails} />
        </> : null}
        {stage.stageNumber === 3 ? <>
          <ResultBlock title="Only the clarity needed to continue" text={stage.experience} />
          <ResultList title="Teacher says" items={stage.teacherPrompts} />
        </> : null}
        {stage.stageNumber === 4 ? <>
          <ResultBlock title="Team first attempt - shared task" text={stage.experience} />
          <ResultList title="How everyone contributes / shared output" items={stage.learnerActions} />
          <ResultBlock title="Expected struggle" text={stage.productiveStruggle} />
          <ResultList title="What the teacher must not do" items={stage.guideGuardrails} />
        </> : null}
        {stage.stageNumber === 5 ? <ResultBlock title="Complete teaching note" text={stage.teachingContent} /> : null}
        {stage.stageKey === "trial_second" ? <>
          <ResultBlock title="Second attempt - improve the first work" text={stage.experience} />
          <ResultList title="What learners do differently" items={stage.learnerActions} />
          <ResultList title="Teacher feedback / questions" items={stage.teacherPrompts} />
          <ResultList title="Improvement to notice" items={stage.evidenceToNotice} />
        </> : null}
        {stage.stageKey === "integration" ? <>
          <ResultBlock title={stage.stageNumber === 6 ? "Independent demonstration & identity connection" : "Bring the learning together"} text={stage.experience} />
          {stage.stageNumber === 6 && <ResultList title="What each learner demonstrates" items={stage.learnerActions} />}
          <ResultList title="Teacher asks" items={stage.teacherPrompts} />
          <ResultBlock title="Reflection questions" text={stage.reflectionPrompt} />
          <ResultBlock title="Real-life assignment / transfer task" text={stage.transferTask} />
        </> : null}
      </div>
      {hasGuidance ? <details className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-emerald-900">More teaching guidance</summary>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <ResultList title="Evidence to notice" items={stage.evidenceToNotice} />
          <ResultList title="Guide guardrails" items={stage.guideGuardrails} />
          {stage.respondsToFirstAttempt ? <ResultBlock title="Connection to the first attempt" text={stage.respondsToFirstAttempt} /> : null}
          {stage.productiveStruggle && stage.stageNumber !== 4 ? <ResultBlock title="Productive struggle" text={stage.productiveStruggle} /> : null}
        </div>
      </details> : null}
    </>
  );
}

function ResultBlock({ title, text }: { title: string; text: string }) {
  if (!text.trim()) return null;
  return <div className="rounded-2xl bg-stone-50 p-4"><h3 className="text-sm font-semibold text-zinc-900">{title}</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-700">{text}</p></div>;
}

function ResultList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="rounded-2xl bg-stone-50 p-4">
      <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
      <ul className="mt-2 grid gap-2 text-sm leading-6 text-zinc-700">
        {items.map((item, index) => <li key={index}>• {item}</li>)}
      </ul>
    </div>
  );
}
