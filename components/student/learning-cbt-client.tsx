"use client";

import { SchoolPolicies } from "@/components/student/school-policies";

import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { PortalLoading } from "@/components/student/portal-access-shell";
import { LearningTimetable } from "@/components/student/learning-timetable";
import { LearningPortalHeader, parsePortalIdentity, type PortalIdentity } from "@/components/student/learning-portal-header";
import { LearningImprovementPlan } from "@/components/student/learning-improvement-plan";
import { classWorkDate, classWorkLabels, LearningClassWork, useLearningClassWork } from "@/components/student/learning-class-work";
import { LearningPublishedResults } from "@/components/student/learning-published-results";
import { formatCbtTime } from "@/lib/learning/cbt-time";
import { nextCbtRefreshDelay, partitionLearnerCbts } from "@/lib/learning/cbt-visibility";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type Question = {
  id: string;
  prompt: string;
  type: string;
  marks: number;
  options: string[] | null;
};

type Feedback = {
  earned: number;
  possible: number;
  awaitingMarking: number;
  review?: (Question & { correct: string | null; answer: string | null; earned: number | null })[];
};

type Cbt = {
  id: string;
  title: string;
  feedback: Feedback | null;
  questions: Question[] | null;
  opensAt: string | null;
  closesAt: string | null;
  availability: "scheduled" | "open" | "closed";
};

const activeLearnerRequired = "An active learner account is required.";

export function LearningCbtClient() {
  const focusAssessmentHeading = useCallback((heading: HTMLHeadingElement | null) => {
    heading?.focus();
  }, []);
  const learnerId = useRef<string | null>(null);

  function draftKey(assessmentId: string) {
    return `ksi:cbt-draft:${learnerId.current}:${assessmentId}`;
  }

  function restoreAnswers(cbt: Cbt): Record<string, string> {
    if (!learnerId.current || !cbt.questions) return {};
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey(cbt.id)) ?? "{}");
      return Object.fromEntries(cbt.questions.flatMap(({ id }) =>
        typeof saved?.[id] === "string" ? [[id, saved[id]]] : []));
    } catch {
      return {};
    }
  }

  function saveAnswers(assessmentId: string, next: Record<string, string>) {
    if (!learnerId.current) return;
    try {
      if (Object.keys(next).length) sessionStorage.setItem(draftKey(assessmentId), JSON.stringify(next));
      else sessionStorage.removeItem(draftKey(assessmentId));
    } catch {
      // Keep the live form usable when browser storage is unavailable.
    }
  }

  function answerQuestion(questionId: string, value: string) {
    if (!current) return;
    const next = { ...answers, [questionId]: value };
    setAnswers(next);
    saveAnswers(current.id, next);
  }

  const [list, setList] = useState<Cbt[]>([]);
  const [clock, setClock] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [current, setCurrent] = useState<Cbt | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(true);
  const [identity, setIdentity] = useState<PortalIdentity | null>(null);
  const [identityError, setIdentityError] = useState("");
  const [identityAttempt, setIdentityAttempt] = useState(0);
  const [cbtStatus, setCbtStatus] = useState<"loading" | "ready" | "error">("loading");
  const retryCbt = useRef<(() => void) | null>(null);

  const invalidateLearner = useCallback(() => {
    learnerId.current = null;
    setIdentity(null);
    setNeedsCode(true);
    setList([]);
    setCurrent(null);
    setAnswers({});
    setError("");
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let identityConfirmed = false;
    let sessionUserId: string | null = null;
    const client = getBrowserSupabaseClient();
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (sessionUserId && session?.user.id && session.user.id !== sessionUserId)) {
        controller.abort();
        invalidateLearner();
        window.location.replace("/learner-sign-in");
      }
    });
    async function load() {
      try {
        const { data: { session }, error: authError } = await client.auth.getSession();
        if (authError) throw new Error(authError.message);
        if (controller.signal.aborted) return;
        if (!session) {
          window.location.replace("/learner-sign-in");
          return;
        }
        sessionUserId = session.user.id;
        // This existing identity RPC uses the same active learner, school and
        // membership check as CBT. A browser session alone is not permission.
        const { data: identityData, error: identityFailure } = await client
          .rpc("get_my_learning_portal_identity", { viewer: "learner" })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (identityFailure) throw new Error(identityFailure.message);
        const verified = parsePortalIdentity(identityData);
        if (identityData === null) {
          invalidateLearner();
          return;
        }
        if (!verified || verified.learnerNames.length !== 1) throw new Error("Invalid school identity.");
        learnerId.current = session.user.id;
        identityConfirmed = true;
        setIdentity(verified);
        setClock(Date.now());
        // Other learner panels can mount as soon as identity is verified.
        const { data, error: failure } = await client.rpc("get_learning_cbts")
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (failure?.message === activeLearnerRequired) {
          invalidateLearner();
          return;
        }
        if (failure || !Array.isArray(data)) throw new Error("Assessments unavailable.");
        setList(data as unknown as Cbt[]);
        setClock(Date.now());
        setCbtStatus("ready");
      } catch {
        if (!controller.signal.aborted) {
          if (identityConfirmed) setCbtStatus("error");
          else setIdentityError("Could not verify your school access. Please retry.");
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => {
      controller.abort();
      subscription.unsubscribe();
    };
  }, [identityAttempt, invalidateLearner]);

  // Refresh the dashboard at schedule boundaries and when returning to the tab.
  // Never poll or replace an assessment while a learner is answering questions.
  useEffect(() => {
    if (current || busy || needsCode || !identity) return;
    const controller = new AbortController();
    let refreshing = false;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      if (!controller.signal.aborted) timer = setTimeout(() => void refresh(), nextCbtRefreshDelay(list, Date.now()));
    }
    async function refresh() {
      if (controller.signal.aborted || refreshing) return;
      setClock(Date.now());
      refreshing = true;
      try {
        const { data, error: failure } = await getBrowserSupabaseClient()
          .rpc("get_learning_cbts")
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (failure?.message === activeLearnerRequired) {
          invalidateLearner();
          return;
        }
        if (failure || !Array.isArray(data)) {
          setCbtStatus("error");
          return;
        }
        setList(data as unknown as Cbt[]);
        setClock(Date.now());
        setCbtStatus("ready");
      } catch {
        if (!controller.signal.aborted) setCbtStatus("error");
      } finally {
        refreshing = false;
        schedule();
      }
    }
    function onVisible() { if (document.visibilityState === "visible") void refresh(); }
    retryCbt.current = () => {
      if (refreshing) return;
      setCbtStatus("loading");
      void refresh();
    };
    const syncClock = setTimeout(() => setClock(Date.now()), 0);
    schedule();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      retryCbt.current = null;
      clearTimeout(syncClock);
      clearTimeout(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [list, current, busy, needsCode, identity, invalidateLearner]);

  async function open(id: string) {
    const actor = learnerId.current;
    if (!actor) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: failure } = await getBrowserSupabaseClient().rpc("get_learning_cbts", { target_id: id });
      if (learnerId.current !== actor) return;
      if (failure?.message === activeLearnerRequired) {
        invalidateLearner();
        return;
      }
      if (failure) throw new Error(failure.message);
      const [cbt] = data as unknown as Cbt[];
      if (!cbt) throw new Error("This assessment is unavailable.");
      setList(previous => previous.map(item => item.id === cbt.id ? { ...cbt, questions: null } : item));
      if (!cbt.questions && cbt.feedback) saveAnswers(cbt.id, {});
      setAnswers(restoreAnswers(cbt));
      setCurrent(cbt);
    } catch (caught) {
      if (learnerId.current === actor) setError(caught instanceof Error ? caught.message : "Unable to open the assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(cbt: Cbt) {
    const actor = learnerId.current;
    if (!actor) return;
    if (!window.confirm("Submit your answers? Your objective score is available immediately.")) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: failure } = await getBrowserSupabaseClient().rpc("submit_learning_cbt", {
        target_id: cbt.id,
        responses: answers,
      });
      if (learnerId.current !== actor) return;
      if (failure?.message === activeLearnerRequired) {
        invalidateLearner();
        return;
      }
      if (failure) throw new Error(failure.message);
      const submitted = { ...cbt, feedback: data as unknown as Feedback, questions: null };
      setCurrent(submitted);
      setList((previous) => previous.map((item) => item.id === cbt.id ? submitted : item));
      setAnswers({});
      saveAnswers(cbt.id, {});
    } catch (caught) {
      if (learnerId.current === actor) setError(caught instanceof Error ? caught.message : "Unable to submit. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const button = "rounded-xl bg-emerald-900 px-4 py-3 font-semibold text-white disabled:opacity-60";
  const cbtReady = cbtStatus === "ready";
  const { active: activeCbts, completed: completedCbts } = partitionLearnerCbts(cbtReady ? list : [], clock);
  const showDashboard = !current && !needsCode && identity !== null;
  const classWork = useLearningClassWork(showDashboard);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(clock);
  const dueNext = [
    ...(classWork.items ?? []).flatMap(item => item.due_on && item.due_on >= today ? [{
      key: `work:${item.id}`,
      title: item.title,
      category: [classWorkLabels[item.kind], item.subject].filter(Boolean).join(" · "),
      timestamp: Date.parse(`${item.due_on}T23:59:59+01:00`),
      schedule: `Due ${classWorkDate.format(new Date(item.due_on))}`,
      assessmentId: null,
    }] : []),
    ...activeCbts.flatMap(item => {
      const opening = item.availability === "scheduled" && item.opensAt;
      const nextTime = opening || item.closesAt;
      return nextTime ? [{
        key: `cbt:${item.id}`,
        title: item.title,
        category: "CBT",
        timestamp: Date.parse(nextTime),
        schedule: `${opening ? "Opens" : "Closes"} ${formatCbtTime(nextTime)} WAT`,
        assessmentId: item.id,
      }] : [];
    }),
  ].sort((a, b) => a.timestamp - b.timestamp);
  const available = activeCbts.filter(item => item.availability === "open").length;
  const submitted = completedCbts.length;
  const historyPageSize = 10;
  const lastHistoryPage = Math.max(0, Math.ceil(submitted / historyPageSize) - 1);
  const visibleHistoryPage = Math.min(historyPage, lastHistoryPage);
  if (busy && !identity && !needsCode && !identityError) return <PortalLoading viewer="learner" />;
  return (
    <main className="ksi-portal">
      <div className={current ? "ksi-exam-content space-y-5" : "ksi-portal-inner"}>
      {!current && <LearningPortalHeader viewer="learner" verifiedIdentity={identity} onSignOut={async () => {
        await getBrowserSupabaseClient().auth.signOut({ scope: "local" });
        window.location.replace("/learner-sign-in");
      }} />}
      {current && <h1 tabIndex={-1} ref={focusAssessmentHeading} className="text-3xl font-bold tracking-tight">{current.title}</h1>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error}</p>}
      {needsCode && <Link className={button} href="/learning/join">Enter your school access code</Link>}
      {identityError && <div role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">
        <p>{identityError}</p>
        <button type="button" className="mt-2 font-semibold underline" onClick={() => {
          setIdentityError("");
          setBusy(true);
          setIdentityAttempt(value => value + 1);
        }}>Retry school access</button>
      </div>}
      {busy && current && <p role="status" className="text-sm font-medium text-slate-600">Loading…</p>}
      {showDashboard && (
        <>
          <div className="ksi-portal-grid ksi-portal-grid--learner">
          <div className="ksi-portal-column">
          <section aria-labelledby="due-next-heading" className="space-y-3 rounded-3xl border border-indigo-100 bg-white p-5 sm:p-6">
            <h2 id="due-next-heading" className="text-xl font-bold tracking-tight">What’s due next?</h2>
            {!classWork.items && !classWork.error && <p role="status" className="text-sm text-slate-600">Checking assignment and project dates…</p>}
            {classWork.error && <p className="text-sm text-slate-600">Assignment and project dates are temporarily unavailable.</p>}
            {cbtStatus === "error" && <p className="text-sm text-slate-600">CBT dates are temporarily unavailable. Assignment and project dates below are separate.</p>}
            {cbtReady && dueNext.length === 0 && classWork.items && !classWork.error && <p className="text-sm text-slate-600">No upcoming deadlines or scheduled CBTs.</p>}
            {dueNext.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {dueNext.slice(0, 5).map(item => {
                  const assessmentId = item.assessmentId;
                  return (
                    <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div className="min-w-0 break-words">
                        <p className="text-xs font-semibold text-slate-600">{item.category}</p>
                        <p className="font-semibold">{item.title}</p>
                        <p className="text-sm text-slate-600">{item.schedule}</p>
                      </div>
                      {assessmentId ? (
                        <button type="button" disabled={busy} onClick={() => void open(assessmentId)} className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-900 hover:bg-indigo-50">View CBT</button>
                      ) : (
                        <a href="#class-work" className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-900 hover:bg-indigo-50">View class work</a>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-indigo-100 bg-white p-4 sm:p-5">
              <dt className="text-sm font-semibold text-slate-600">Open to take</dt>
              <dd className="mt-1 text-3xl font-bold text-indigo-900">{cbtReady ? available : "—"}</dd>
            </div>
            <div className="rounded-2xl border border-indigo-100 bg-white p-4 sm:p-5">
              <dt className="text-sm font-semibold text-slate-600">Submitted</dt>
              <dd className="mt-1 text-3xl font-bold text-indigo-900">{cbtReady ? submitted : "—"}</dd>
            </div>
          </dl>
          <section id="assessments" className="scroll-mt-5 space-y-3 rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="text-xl font-bold tracking-tight"><KsiFeatureIcon feature="cbt" size="md" />Assessments</h2>
            {cbtStatus === "loading" && <p role="status" className="text-sm text-slate-600">Loading assessments…</p>}
            {cbtStatus === "error" && <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-900">
              <p>Assessments are temporarily unavailable. Your other school work is still available.</p>
              <button type="button" onClick={() => retryCbt.current?.()} className="mt-2 font-semibold underline">Retry assessments</button>
            </div>}
            {cbtReady && activeCbts.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No open or upcoming assessments.</p>}
            {activeCbts.map((item) => (
              <button key={item.id} disabled={busy} onClick={() => void open(item.id)}
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-4 text-left hover:bg-indigo-50 disabled:opacity-60">
                <span className="min-w-0 break-words font-semibold">{item.title}{item.closesAt && <span className="mt-1 block text-xs font-normal text-slate-600">Closes {formatCbtTime(item.closesAt)} WAT</span>}</span>
                <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-950">
                  {item.availability === "scheduled" ? "Scheduled" : "Open assessment"}
                </span>
              </button>
            ))}
          </section>
          {submitted > 0 && (
            <details id="completed-assessments" className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
              <summary className="font-semibold text-slate-800">Completed assessments ({submitted})</summary>
              <p className="mt-2 text-sm text-slate-600">Your submitted work and feedback remain available here.</p>
              <div className="mt-3 space-y-2">
                {completedCbts.slice(visibleHistoryPage * historyPageSize, (visibleHistoryPage + 1) * historyPageSize).map(item => (
                  <button key={item.id} type="button" disabled={busy} onClick={() => void open(item.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-left hover:bg-indigo-50 disabled:opacity-60">
                    <span className="min-w-0 break-words font-semibold">{item.title}</span>
                    <span className="text-sm font-semibold text-indigo-900">View feedback</span>
                  </button>
                ))}
              </div>
              {lastHistoryPage > 0 && (
                <nav aria-label="Completed assessment pages" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <button type="button" disabled={visibleHistoryPage === 0} onClick={() => setHistoryPage(visibleHistoryPage - 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Previous</button>
                  <span>Page {visibleHistoryPage + 1} of {lastHistoryPage + 1}</span>
                  <button type="button" disabled={visibleHistoryPage === lastHistoryPage} onClick={() => setHistoryPage(visibleHistoryPage + 1)} className="rounded-lg border px-3 py-2 disabled:opacity-50">Next</button>
                </nav>
              )}
            </details>
          )}
          <LearningClassWork {...classWork} />
          <LearningPublishedResults />
          </div>
          <div className="ksi-portal-column">
            <LearningTimetable />
            <SchoolPolicies viewer="learner" />
            <LearningImprovementPlan viewer="learner" />
          </div>
          </div>
        </>
      )}
      {current && <button type="button" disabled={busy} onClick={() => {
        if (Object.keys(answers).length > 0 && !window.confirm("Leave this assessment? Your unsubmitted answers will be cleared.")) return;
        saveAnswers(current.id, {});
        setCurrent(null);
        setError("");
      }} className="font-semibold text-emerald-900 underline">Back to assessments</button>}
      {current?.opensAt && current.closesAt && (
        <p className="text-sm">CBT window {formatCbtTime(current.opensAt)} to {formatCbtTime(current.closesAt)} WAT.</p>
      )}
      {current && !current.feedback && !current.questions && (
        <p>{current.availability === "scheduled" ? "This CBT has not opened yet." : "This CBT is closed."}</p>
      )}
      {current?.feedback && (
        <section className="space-y-4">
          {current.feedback.possible > 0 && (
            <p className="rounded-xl bg-emerald-50 p-4 text-xl font-semibold">
              Objective score {current.feedback.earned} / {current.feedback.possible}
            </p>
          )}
          {current.feedback.awaitingMarking > 0 && <p>Written responses are awaiting marking.</p>}
          {!current.feedback.review && <p>Correct answers will be available here after the CBT closes.</p>}
          {current.feedback.review?.map((question, index) => (
            <article key={question.id} className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4">
              <h2 className="font-semibold">{index + 1}. {question.prompt}</h2>
              <p className="whitespace-pre-wrap break-words">Your answer: {question.answer || "Unanswered"}</p>
              {question.type === "objective" && (
                <>
                  <p>Correct answer: {question.correct}</p>
                  <p>{question.earned} / {question.marks} marks</p>
                </>
              )}
            </article>
          ))}
        </section>
      )}
      {current?.questions && (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(current); }}>
          {current.questions.map((question, index) => (
            <fieldset key={question.id} disabled={busy} className="space-y-2 rounded-xl border border-zinc-200 bg-white p-4">
              <legend className="px-1 font-semibold">{index + 1}. {question.prompt} ({question.marks} marks)</legend>
              {question.options ? question.options.map((option, optionIndex) => (
                <label key={optionIndex} className="flex items-center gap-3 rounded-lg border border-zinc-200 p-3">
                  <input type="radio" name={question.id} checked={answers[question.id] === option}
                    onChange={() => answerQuestion(question.id, option)} />
                  {option}
                </label>
              )) : (
                <textarea aria-label={`Answer for question ${index + 1}`} rows={4} maxLength={8000}
                  className="w-full rounded-lg border border-zinc-300 p-3" value={answers[question.id] ?? ""}
                  onChange={(event) => answerQuestion(question.id, event.target.value)} />
              )}
            </fieldset>
          ))}
          <button type="submit" className={button} disabled={busy}>Submit assessment</button>
        </form>
      )}
      </div>
    </main>
  );
}
