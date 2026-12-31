"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { learnerLoginReadiness } from "@/lib/learning/setup-readiness";

import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";

import { AnnualPromotion } from "@/components/workspace/annual-promotion";
import { LoginRegister } from "@/components/workspace/login-register";
import { learnerLoginDomain, schoolLoginUsername } from "@/lib/learning/school-login";
import type { LoginRegisterRow } from "@/lib/learning/login-register";
import { groupAccessLearners, LearnerAccessFilters } from "@/components/workspace/learner-access-filters";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type StudentRow = {
  id: string;
  display_name: string;
  class_id: string | null;
  active: boolean;
};

type ClassRow = { id: string; name: string };
type StudentAccountRow = { student_id: string; active: boolean; password_change_pending?: boolean };

type AccessContext = {
  workspaceId: string;
  workspaceName: string;
  role: string;
  students: StudentRow[];
  classes: ClassRow[];
  accounts: StudentAccountRow[];
  loginRegister: LoginRegisterRow[] | null;
};

type IssuedCode = {
  studentId: string;
  studentName: string;
  code: string;
  expiresAt: string;
};

async function loadAccessContext(
  supabase: SupabaseClient,
): Promise<AccessContext | null> {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session?.user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("default_workspace_id")
    .eq("id", session.user.id)
    .single();
  if (profileError) throw profileError;
  if (!profile.default_workspace_id) {
    throw new Error("Choose a school workspace before managing student access.");
  }

  const workspaceId = profile.default_workspace_id;
  const [workspaceResult, membershipResult, studentResult, classResult, accountResult, registerResult] =
    await Promise.all([
      supabase.from("workspaces").select("name,workspace_type").eq("id", workspaceId).single(),
      supabase
        .from("workspace_members")
        .select("role,status")
        .eq("workspace_id", workspaceId)
        .eq("user_id", session.user.id)
        .single(),
      supabase
        .from("students")
        .select("id,display_name,class_id,active")
        .eq("workspace_id", workspaceId)
        .order("display_name"),
      supabase.from("classes").select("id,name").eq("workspace_id", workspaceId).order("name"),
      supabase
        .from("student_accounts")
        .select("student_id,active,password_change_pending")
        .eq("workspace_id", workspaceId),
      supabase.rpc("get_school_learner_login_register",{school_id:workspaceId}),
    ]);

  const firstError =
    workspaceResult.error ??
    membershipResult.error ??
    studentResult.error ??
    classResult.error ??
    accountResult.error;
  if (firstError) throw firstError;

  const workspace = workspaceResult.data;
  const membership = membershipResult.data;
  if (!workspace || !membership) {
    throw new Error("Your active school membership could not be resolved.");
  }

  if (workspace.workspace_type !== "school") {
    throw new Error("Student access is available only inside a school workspace.");
  }
  if (membership.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    throw new Error("Only a school owner or admin can issue Student KSI access.");
  }

  return {
    workspaceId,
    workspaceName: workspace.name,
    role: membership.role,
    students: (studentResult.data ?? []) as StudentRow[],
    classes: (classResult.data ?? []) as ClassRow[],
    accounts: (accountResult.data ?? []) as StudentAccountRow[],
    loginRegister: registerResult.error || !Array.isArray(registerResult.data) ? null :
      registerResult.data.map((row:{id:string;name:string;className:string|null;username:string|null;status:string;canReset:boolean})=>({
        id:row.id,name:row.name,detail:row.className??"No class assigned",username:row.username?schoolLoginUsername(row.username,learnerLoginDomain):null,status:row.status,canReset:row.canReset,
      })),
  };
}

export function StudentAccessManager() {
  const [showArchived, setShowArchived] = useState(false);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const router = useRouter();
  const [context, setContext] = useState<AccessContext | null>(null);
  const [issuedLogin, setIssuedLogin] = useState<{ studentName: string; username: string; password: string } | null>(null);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase: SupabaseClient = getBrowserSupabaseClient();

    void loadAccessContext(supabase)
      .then((next) => {
        if (cancelled) return;
        if (!next) {
          router.replace("/sign-in");
          return;
        }
        setContext(next);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Student access could not be loaded.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [router]);

  const linkedStudentIds = useMemo(
    () => new Set(context?.accounts.filter((item) => item.active || item.password_change_pending).map((item) => item.student_id) ?? []),
    [context?.accounts],
  );
  const classNames = useMemo(
    () => new Map(context?.classes.map((item) => [item.id, item.name]) ?? []),
    [context?.classes],
  );

  async function issueCode(student: StudentRow) {
    setBusyId(student.id);
    setError(null);
    setIssued(null);
    setIssuedLogin(null);
    setCopied(false);

    try {
      const supabase: SupabaseClient = getBrowserSupabaseClient();
      const { data, error: rpcError } = await supabase.rpc("issue_student_access_code", {
        target_student_id: student.id,
        ttl_hours: 168,
      });
      if (rpcError) throw rpcError;

      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error("KSI did not return a Student Access Code.");

      setIssued({
        studentId: student.id,
        studentName: student.display_name,
        code: String(row.access_code),
        expiresAt: String(row.expires_at),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Student Access Code could not be issued.");
    } finally {
      setBusyId(null);
    }
  }

  async function manageLogin(student: StudentRow, action: "issue" | "reset", username?: string) {
    if (action === "reset" && !window.confirm(`Replace the school-issued password for ${student.display_name}?`)) return;
    setBusyId(student.id);
    setError(null);
    setIssued(null);
    setIssuedLogin(null);

    try {
      const supabase = getBrowserSupabaseClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in as a school administrator.");
      const response = await fetch("/api/learning/student-account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action, studentId: student.id, username }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not issue a learner login.");
      setIssuedLogin({ studentName: student.display_name, username: data.username, password: data.password });
      if(data.registerSaved===false)setError("Login issued. The register could not retain the password; copy it now.");
      try{setContext(await loadAccessContext(supabase));}catch{setError("Login created. Copy credentials, then refresh the register.");}
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not issue a learner login.");
    } finally {
      setBusyId(null);
    }
  }

  async function setArchived(student: StudentRow, archived: boolean) {
    if (!context || !window.confirm(archived
      ? `Archive ${student.display_name}? Their school records will be kept and learner portal access will stop.`
      : `Restore ${student.display_name} to the active learner list? Existing login access may resume.`)) return;

    setBusyId(student.id);
    setError(null);
    setNotice("");
    try {
      const { error } = await getBrowserSupabaseClient().from("students")
        .update({ active: !archived }).eq("workspace_id", context.workspaceId)
        .eq("id", student.id).eq("active", archived).select("id").single();
      if (error) throw error;
      setContext(await loadAccessContext(getBrowserSupabaseClient()));
      setIssued(null);
      setIssuedLogin(null);
      setNotice(archived ? "Learner archived. Their records are kept." : "Learner restored to the active list.");
    } catch {
      setError("Could not update learner status. Refresh and try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function copyCode() {
    if (!issued) return;
    await navigator.clipboard.writeText(issued.code);
    setCopied(true);
  }

  if (loading) {
    return <main className="mx-auto ksi-workspace-width px-5 py-10 sm:px-8"><p className="text-sm font-semibold text-zinc-600">Loading Student Access…</p></main>;
  }

  if (error && !context) {
    return <main className="mx-auto ksi-workspace-width px-5 py-10 sm:px-8"><div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{error}</div></main>;
  }

  if (!context) return null;
  const activeStudents = context.students.filter(item => item.active);
  const readiness = learnerLoginReadiness(activeStudents.map(student => student.id), context.accounts);
  const groups = groupAccessLearners(context.students.filter(item => item.active !== showArchived), (student) =>
    (student.class_id && classNames.get(student.class_id)) || "No class assigned");
  const query = search.trim().toLowerCase();
  const visibleGroups = groups.filter(([name]) => !classFilter || classFilter === name)
    .map(([name, students]) => [name, students.filter((student) => student.display_name.toLowerCase().includes(query))] as const)
    .filter(([, students]) => students.length);


  return (
    <main className="mx-auto ksi-workspace-width px-5 py-10 sm:px-8">
      <div className="ksi-workspace-banner flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
        <div>
          <Link href="/dashboard" className="text-sm font-semibold text-emerald-900">← Dashboard</Link>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.18em] text-emerald-800">Student Access</p>
          <h1 className="mt-2 text-3xl font-bold text-zinc-950"><KsiFeatureIcon feature="learner" size="lg" />{context.workspaceName}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
            Issue school usernames and passwords for learners. You can also issue an access code for a learner who already has a Google or email account.
          </p>
        </div>
        <Link href="/student/join" className="w-fit rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700">
          Learner join page
        </Link>
      </div>

      {error ? <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div> : null}

      {issuedLogin && (
        <section aria-label="Issued learner login" className="mt-6 space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="font-bold text-emerald-950">Login for {issuedLogin.studentName}</h2>
          <p className="text-sm text-emerald-900">Share these credentials privately. The learner must change the temporary password before opening KSI Learning.</p>
          <dl className="space-y-2 text-sm">
            <div><dt className="font-semibold">Username</dt><dd className="break-all font-mono">{issuedLogin.username}</dd></div>
            <div><dt className="font-semibold">Password</dt><dd className="break-all font-mono">{issuedLogin.password}</dd></div>
          </dl>
          <button type="button" className="mr-3 rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold"
            onClick={() => void navigator.clipboard.writeText(
              `Username: ${issuedLogin.username}\nTemporary password: ${issuedLogin.password}`
            ).catch(() => setError("Could not copy the credentials. Select and copy them manually."))}>
            Copy login details
          </button>
          <button type="button" className="rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold" onClick={() => setIssuedLogin(null)}>Hide credentials</button>
        </section>
      )}

      {issued ? (
        <section className="mt-6 rounded-3xl border border-emerald-200 bg-emerald-50 p-6">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800">Give this code to {issued.studentName}</p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <code className="rounded-xl bg-white px-4 py-3 text-xl font-black tracking-[0.1em] text-emerald-950">{issued.code}</code>
            <button type="button" onClick={() => void copyCode()} className="rounded-xl bg-emerald-950 px-4 py-3 text-sm font-bold text-white">
              {copied ? "Copied" : "Copy code"}
            </button>
          </div>
          <p className="mt-3 text-xs leading-5 text-emerald-900">
            Expires {new Date(issued.expiresAt).toLocaleString()}. Generating another code for this learner revokes this one. KSI stores only the code hash, so this raw code cannot be retrieved later.
          </p>
        </section>
      ) : null}

      <div className="mt-6"><AnnualPromotion key={context.workspaceId} schoolId={context.workspaceId} onChanged={async()=>setContext(await loadAccessContext(getBrowserSupabaseClient()))}/></div>
      <div className="mt-6">
        {context.loginRegister ? <LoginRegister key={context.workspaceId} kind="student" schoolId={context.workspaceId} rows={context.loginRegister}
          disabled={busyId!==null||Boolean(issuedLogin)||Boolean(issued)}/> :
          <p role="status" className="text-sm text-zinc-600">Student login register unavailable. Refresh to try again.</p>}
      </div>
      <section className="mt-8 overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm">
        <div className="border-b border-zinc-200 px-6 py-5">
          <h2 className="text-lg font-bold text-zinc-950">{showArchived ? "Archived learners" : "Active learners"}</h2>
          {!showArchived && <p className="mt-1 text-sm text-zinc-500">{activeStudents.filter(item => linkedStudentIds.has(item.id)).length} of {activeStudents.length} active learners linked. Account records: {readiness.activated} active, {readiness.pending} temporary password to change, {readiness.review} inactive or needing review, {readiness.noAccount} without an account record. Confirm sign-in with learners before rollout.</p>}
          <button type="button" disabled={busyId !== null} className="mt-2 min-h-11 font-semibold text-emerald-900 underline" onClick={() => {
            setClassFilter("");
            setSearch("");
            setShowArchived(current => !current);
          }}>{showArchived ? "Show active learners" : "Show archived learners"}</button>
          {notice && <p role="status" className="text-sm text-emerald-900">{notice}</p>}
        </div>
        <div className="px-6 py-4"><LearnerAccessFilters search={search} className={classFilter}
          classes={groups.map(([name]) => name)} onSearch={setSearch} onClass={setClassFilter} /></div>
        {visibleGroups.length === 0 && <p className="px-6 pb-5 text-sm text-zinc-600">No learners match these filters.</p>}
        {visibleGroups.map(([name, students]) => <details key={`${showArchived}:${name}`} className="group/class border-t border-zinc-200">
          <summary className="flex min-h-16 w-full cursor-pointer list-none items-center justify-between gap-3 bg-white px-4 py-3 text-left hover:bg-stone-50 group-open/class:bg-emerald-50/80 sm:px-6 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="block break-words text-sm font-semibold text-zinc-900">{name}</span>
              <span className="mt-1 block text-xs text-zinc-500">{students.length} {students.length === 1 ? "learner" : "learners"}{query ? " matching search" : ""}</span>
            </span>
            <span aria-hidden="true" className="shrink-0 text-lg text-zinc-400 transition-transform group-open/class:rotate-90">›</span>
          </summary>
          <div className="divide-y divide-zinc-100 border-t border-emerald-100 bg-emerald-50/20">
          {<RecordPages items={students} resetKey={JSON.stringify([search,classFilter,showArchived])} keepMounted  render={(student) => {
            const linked = linkedStudentIds.has(student.id);
            return (
              <div key={student.id} className="flex flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-zinc-950">{student.display_name}</p>
                    {student.active && <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${linked ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                      {linked ? "Linked" : "Not linked"}
                    </span>}
                    {!student.active ? <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-bold text-zinc-500">Archived</span> : null}
                  </div>
                  <p className="mt-1 text-sm text-zinc-500">
                    {student.class_id ? classNames.get(student.class_id) ?? "Assigned class" : "No class assigned"}
                  </p>
                </div>
                <details className="text-sm">
                  <summary className="cursor-pointer py-2 font-semibold text-emerald-900">Student actions</summary>
                  <Link href={`/setup?student=${encodeURIComponent(student.id)}`} className="mb-2 block w-fit py-2 font-semibold text-emerald-900 underline">Edit details or change class</Link>
                  <button type="button" disabled={busyId !== null} onClick={() => void setArchived(student, student.active)}
                    className="mb-2 block min-h-11 font-semibold text-emerald-900 underline">
                    {student.active ? "Archive learner" : "Restore learner"}
                  </button>
                  {student.active && (linked ? (
                    <button type="button" disabled={!student.active || busyId !== null}
                      onClick={() => void manageLogin(student, "reset")}
                      className="w-fit rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-60">
                      Reset school password
                    </button>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <form className="flex flex-col gap-2" onSubmit={(event) => {
                        event.preventDefault();
                        const username = String(new FormData(event.currentTarget).get("username") ?? "");
                        void manageLogin(student, "issue", username);
                      }}>
                        <label className="text-sm font-semibold">School username
                          <input required name="username" type="email" maxLength={58} placeholder="tosin@kaec.com"
                            className="mt-1 block w-full rounded-lg border px-3 py-2" />
                        </label>
                        <button type="submit" disabled={!student.active || busyId !== null}
                          className="rounded-xl bg-emerald-950 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                          Issue school login
                        </button>
                      </form>
                      <button type="button" disabled={!student.active || busyId !== null}
                        onClick={() => void issueCode(student)}
                        className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold disabled:opacity-60">
                        {busyId === student.id ? "Please wait…" : "Generate access code"}
                      </button>
                    </div>
                  ))}
                </details>
              </div>
            );
          }} />}
          </div>
        </details>)}
      </section>
    </main>
  );
}
