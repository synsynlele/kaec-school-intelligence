"use client";
import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import { SchoolConnectionIds } from "./school-connection-ids";

import { KhposRosterImport } from "@/components/integrations/khpos-roster-import";
import { KhposRosterSharing } from "@/components/integrations/khpos-roster-sharing";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { AcademicRecordsDirectory } from "@/components/workspace/academic-records-directory";
import { studentPronounPreference, type StudentPronounPreference } from "@/lib/diagnosis/pronouns";
import { useRouter } from "next/navigation";

import { classNameValidationMessage } from "@/lib/domain/academic-context";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database";

type Subject = Database["public"]["Tables"]["subjects"]["Row"];
type SchoolClass = Database["public"]["Tables"]["classes"]["Row"];
type Student = Database["public"]["Tables"]["students"]["Row"];
type Workspace = Database["public"]["Tables"]["workspaces"]["Row"];

type SetupContext = {
  userId: string;
  workspace: Workspace;
  role: string;
  subjects: Subject[];
  classes: SchoolClass[];
  students: Student[];
  genderReady: boolean;
  pronounReady: boolean;
};

type EditingRecord =
  | { kind: "subject"; id: string; name: string; code: string }
  | {
      kind: "class";
      id: string;
      name: string;
      ageRange: string;
      academicSession: string;
    }
  | {
      kind: "student";
      id: string;
      name: string;
      classId: string;
      reference: string;
      gender: string;
      pronounPreference: StudentPronounPreference;
    };

type RecordKind = EditingRecord["kind"];

const SCHOOL_LOGO_MAX_BYTES = 5 * 1024 * 1024;
const SCHOOL_LOGO_MAX_DIMENSION = 480;

async function prepareSchoolLogo(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error("Use a PNG, JPEG or WebP school logo.");
  }
  if (file.size > SCHOOL_LOGO_MAX_BYTES) {
    throw new Error("School logo must be 5 MB or smaller.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const next = new window.Image();
      next.onload = () => resolve(next);
      next.onerror = () => reject(new Error("The school logo could not be read."));
      next.src = objectUrl;
    });

    const scale = Math.min(
      1,
      (SCHOOL_LOGO_MAX_DIMENSION * 0.82) /
        Math.max(image.naturalWidth, image.naturalHeight),
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = SCHOOL_LOGO_MAX_DIMENSION;
    canvas.height = SCHOOL_LOGO_MAX_DIMENSION;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The school logo could not be prepared.");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const x = Math.round((canvas.width - width) / 2);
    const y = Math.round((canvas.height - height) / 2);
    context.drawImage(image, x, y, width, height);
    return canvas.toDataURL("image/jpeg", 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function loadSetupContext(): Promise<SetupContext | null> {
  const supabase = getBrowserSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("default_workspace_id")
    .eq("id", user.id)
    .single();

  if (profileError) throw profileError;
  if (!profile.default_workspace_id) {
    throw new Error("No active workspace is configured for this account.");
  }

  const workspaceId = profile.default_workspace_id;
  const [workspaceResult, membershipResult, subjectResult, classResult, studentResult] =
    await Promise.all([
      supabase.from("workspaces").select("*").eq("id", workspaceId).single(),
      supabase
        .from("workspace_members")
        .select("role,status")
        .eq("workspace_id", workspaceId)
        .eq("user_id", user.id)
        .single(),
      supabase
        .from("subjects")
        .select("*")
        .eq("workspace_id", workspaceId)
        .order("name"),
      supabase
        .from("classes")
        .select("*")
        .eq("workspace_id", workspaceId)
        .order("name"),
      supabase
        .from("students")
        .select("*")
        .eq("workspace_id", workspaceId)
        .order("display_name"),
    ]);

  const firstError =
    workspaceResult.error ??
    membershipResult.error ??
    subjectResult.error ??
    classResult.error ??
    studentResult.error;
  if (firstError) throw firstError;

  const workspace = workspaceResult.data;
  const membership = membershipResult.data;
  if (!workspace || !membership || membership.status !== "active") {
    throw new Error("Active workspace membership could not be resolved.");
  }

  return {
    userId: user.id,
    workspace,
    role: membership.role,
    subjects: subjectResult.data ?? [],
    classes: classResult.data ?? [],
    students: studentResult.data ?? [],
    genderReady: !(await supabase.from("students").select("gender").eq("workspace_id", workspaceId).limit(1)).error,
    pronounReady: !(await supabase.from("students").select("pronoun_preference").eq("workspace_id", workspaceId).limit(1)).error,
  };
}

function studentEditRecord(item: Student): EditingRecord {
  return {
    kind: "student",
    id: item.id,
    name: item.display_name,
    classId: item.class_id ?? "",
    reference: item.external_reference ?? "",
    gender: item.gender ?? "",
    pronounPreference: studentPronounPreference(item.pronoun_preference),
  };
}

export function AcademicSetupClient({ initialStudentId }: { initialStudentId?: string } = {}) {
  const router = useRouter();
  const [context, setContext] = useState<SetupContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditingRecord | null>(null);

  const [subjectName, setSubjectName] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [className, setClassName] = useState("");
  const [ageRange, setAgeRange] = useState("");
  const [academicSession, setAcademicSession] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentClassId, setStudentClassId] = useState("");
  const [studentReference, setStudentReference] = useState("");
  const [studentGender, setStudentGender] = useState("");
  const [studentPronouns, setStudentPronouns] = useState<StudentPronounPreference>("name_only");

  const canManage = useMemo(
    () => context?.role === "owner" || context?.role === "admin",
    [context?.role],
  );

  const refresh = useCallback(async () => {
    const next = await loadSetupContext();
    if (!next) {
      router.replace("/sign-in");
      return;
    }
    setContext(next);
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    void loadSetupContext()
      .then((next) => {
        if (cancelled) return;
        if (!next) {
          router.replace("/sign-in");
          return;
        }
        setContext(next);
        if (initialStudentId && ["owner", "admin"].includes(next.role)) {
          const student = next.students.find(({ id }) => id === initialStudentId);
          if (student) setEditing(studentEditRecord(student));
          else setError("This student is unavailable in the current workspace.");
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Workspace setup could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialStudentId, router]);

  async function addSubject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context || !canManage || !subjectName.trim()) return;
    setSaving("subject");
    setError(null);
    setSuccess(null);
    try {
      const { error: insertError } = await getBrowserSupabaseClient()
        .from("subjects")
        .insert({
          workspace_id: context.workspace.id,
          created_by: context.userId,
          name: subjectName.trim(),
          code: subjectCode.trim() || null,
        });
      if (insertError) throw insertError;
      setSubjectName("");
      setSubjectCode("");
      setSuccess("Subject added.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Subject could not be added.");
    } finally {
      setSaving(null);
    }
  }

  async function addClass(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context || !canManage || !className.trim()) return;
    const classNameError = classNameValidationMessage(className);
    if (classNameError) {
      setError(classNameError);
      setSuccess(null);
      return;
    }
    setSaving("class");
    setError(null);
    setSuccess(null);
    try {
      const { error: insertError } = await getBrowserSupabaseClient()
        .from("classes")
        .insert({
          workspace_id: context.workspace.id,
          created_by: context.userId,
          name: className.trim(),
          age_range: ageRange.trim() || null,
          academic_session: academicSession.trim() || null,
        });
      if (insertError) throw insertError;
      setClassName("");
      setAgeRange("");
      setAcademicSession("");
      setSuccess("Class added.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Class could not be added.");
    } finally {
      setSaving(null);
    }
  }

  async function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context || !canManage || !studentName.trim()) return;
    setSaving("student");
    setError(null);
    setSuccess(null);
    try {
      const { error: insertError } = await getBrowserSupabaseClient()
        .from("students")
        .insert({
          workspace_id: context.workspace.id,
          created_by: context.userId,
          display_name: studentName.trim(),
          class_id: studentClassId || null,
          external_reference: studentReference.trim() || null,
          ...(context.genderReady ? { gender: studentGender || null } : {}),
          ...(context.pronounReady ? { pronoun_preference: studentPronouns } : {}),
        });
      if (insertError) throw insertError;
      setStudentName("");
      setStudentClassId("");
      setStudentReference("");
      setStudentGender("");
      setStudentPronouns("name_only");
      setSuccess("Student added.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Student could not be added.");
    } finally {
      setSaving(null);
    }
  }

  async function saveSchoolLogo(file: File) {
    if (!context || !canManage) return;
    setSaving("school-logo");
    setError(null);
    setSuccess(null);
    try {
      const logoUrl = await prepareSchoolLogo(file);
      const { error: updateError } = await getBrowserSupabaseClient()
        .from("workspaces")
        .update({ logo_url: logoUrl })
        .eq("id", context.workspace.id);
      if (updateError) throw updateError;
      setSuccess("School logo saved. Parent and learner portals and new KSI PDFs will use this school branding.");
      await refresh();
      window.dispatchEvent(new Event("ksi-workspace-change"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "School logo could not be saved.");
    } finally {
      setSaving(null);
    }
  }

  async function removeSchoolLogo() {
    if (!context || !canManage) return;
    setSaving("school-logo");
    setError(null);
    setSuccess(null);
    try {
      const { error: updateError } = await getBrowserSupabaseClient()
        .from("workspaces")
        .update({ logo_url: null })
        .eq("id", context.workspace.id);
      if (updateError) throw updateError;
      setSuccess("School logo removed. KSI will be used as the fallback brand.");
      await refresh();
      window.dispatchEvent(new Event("ksi-workspace-change"));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "School logo could not be removed.");
    } finally {
      setSaving(null);
    }
  }

  function revealEditor() {
    window.setTimeout(() => {
      document
        .getElementById("academic-record-editor")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  function beginSubjectEdit(item: Subject) {
    setEditing({
      kind: "subject",
      id: item.id,
      name: item.name,
      code: item.code ?? "",
    });
    setError(null);
    setSuccess(null);
    revealEditor();
  }

  function beginClassEdit(item: SchoolClass) {
    setEditing({
      kind: "class",
      id: item.id,
      name: item.name,
      ageRange: item.age_range ?? "",
      academicSession: item.academic_session ?? "",
    });
    setError(null);
    setSuccess(null);
    revealEditor();
  }

  function beginStudentEdit(item: Student) {
    setEditing(studentEditRecord(item));
    setError(null);
    setSuccess(null);
    revealEditor();
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!context || !canManage || !editing || !editing.name.trim()) return;

    if (editing.kind === "class") {
      const classNameError = classNameValidationMessage(editing.name);
      if (classNameError) {
        setError(classNameError);
        setSuccess(null);
        return;
      }
    }

    setSaving(`edit:${editing.kind}:${editing.id}`);
    setError(null);
    setSuccess(null);

    try {
      const supabase = getBrowserSupabaseClient();
      if (editing.kind === "subject") {
        const { error: updateError } = await supabase
          .from("subjects")
          .update({
            name: editing.name.trim(),
            code: editing.code.trim() || null,
          })
          .eq("id", editing.id)
          .eq("workspace_id", context.workspace.id);
        if (updateError) throw updateError;
      } else if (editing.kind === "class") {
        const { error: updateError } = await supabase
          .from("classes")
          .update({
            name: editing.name.trim(),
            age_range: editing.ageRange.trim() || null,
            academic_session: editing.academicSession.trim() || null,
          })
          .eq("id", editing.id)
          .eq("workspace_id", context.workspace.id);
        if (updateError) throw updateError;
      } else {
        const { error: updateError } = await supabase
          .from("students")
          .update({
            display_name: editing.name.trim(),
            class_id: editing.classId || null,
            external_reference: editing.reference.trim() || null,
            ...(context.genderReady ? { gender: editing.gender || null } : {}),
            ...(context.pronounReady ? { pronoun_preference: editing.pronounPreference } : {}),
          })
          .eq("id", editing.id)
          .eq("workspace_id", context.workspace.id);
        if (updateError) throw updateError;
      }

      setSuccess(`${recordLabel(editing.kind)} updated.`);
      setEditing(null);
      await refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : `${recordLabel(editing.kind)} could not be updated.`,
      );
    } finally {
      setSaving(null);
    }
  }

  async function setRecordActive(
    kind: RecordKind,
    id: string,
    nextActive: boolean,
  ) {
    if (!context || !canManage) return;

    setSaving(`active:${kind}:${id}`);
    setError(null);
    setSuccess(null);

    try {
      const supabase = getBrowserSupabaseClient();
      let updateError = null;

      if (kind === "subject") {
        ({ error: updateError } = await supabase
          .from("subjects")
          .update({ active: nextActive })
          .eq("id", id)
          .eq("workspace_id", context.workspace.id));
      } else if (kind === "class") {
        ({ error: updateError } = await supabase
          .from("classes")
          .update({ active: nextActive })
          .eq("id", id)
          .eq("workspace_id", context.workspace.id));
      } else {
        ({ error: updateError } = await supabase
          .from("students")
          .update({ active: nextActive })
          .eq("id", id)
          .eq("workspace_id", context.workspace.id));
      }

      if (updateError) throw updateError;
      setSuccess(`${recordLabel(kind)} ${nextActive ? "reactivated" : "deactivated"}.`);
      await refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : `${recordLabel(kind)} status could not be changed.`,
      );
    } finally {
      setSaving(null);
    }
  }

  async function deleteRecord(kind: RecordKind, id: string, name: string) {
    if (!context || !canManage) return;
    if (!window.confirm(`Delete ${name}? This cannot be undone.`)) return;

    setSaving(`delete:${kind}:${id}`);
    setError(null);
    setSuccess(null);

    try {
      const supabase = getBrowserSupabaseClient();

      if (kind === "subject") {
        const [lessonResult, assessmentResult] = await Promise.all([
          supabase
            .from("lessons")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("subject_id", id),
          supabase
            .from("assessments")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("subject_id", id),
        ]);
        const dependencyError = lessonResult.error ?? assessmentResult.error;
        if (dependencyError) throw dependencyError;
        if ((lessonResult.count ?? 0) + (assessmentResult.count ?? 0) > 0) {
          throw new Error(
            "This subject is already linked to learning records. Deactivate it instead of deleting it.",
          );
        }
        const { error: deleteError } = await supabase
          .from("subjects")
          .delete()
          .eq("id", id)
          .eq("workspace_id", context.workspace.id);
        if (deleteError) throw deleteError;
      } else if (kind === "class") {
        const [studentResult, lessonResult, assessmentResult] = await Promise.all([
          supabase
            .from("students")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("class_id", id),
          supabase
            .from("lessons")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("class_id", id),
          supabase
            .from("assessments")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("class_id", id),
        ]);
        const dependencyError =
          studentResult.error ?? lessonResult.error ?? assessmentResult.error;
        if (dependencyError) throw dependencyError;
        if (
          (studentResult.count ?? 0) +
            (lessonResult.count ?? 0) +
            (assessmentResult.count ?? 0) >
          0
        ) {
          throw new Error(
            "This class is already in use. Reassign its students or deactivate the class instead of deleting it.",
          );
        }
        const { error: deleteError } = await supabase
          .from("classes")
          .delete()
          .eq("id", id)
          .eq("workspace_id", context.workspace.id);
        if (deleteError) throw deleteError;
      } else {
        const [evidenceResult, diagnosisResult] = await Promise.all([
          supabase
            .from("student_evidence")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("student_id", id),
          supabase
            .from("diagnoses")
            .select("id", { count: "exact", head: true })
            .eq("workspace_id", context.workspace.id)
            .eq("student_id", id),
        ]);
        const dependencyError = evidenceResult.error ?? diagnosisResult.error;
        if (dependencyError) throw dependencyError;
        if ((evidenceResult.count ?? 0) + (diagnosisResult.count ?? 0) > 0) {
          throw new Error(
            "This student already has learning evidence or diagnoses. Deactivate the student instead of deleting their history.",
          );
        }
        const { error: deleteError } = await supabase
          .from("students")
          .delete()
          .eq("id", id)
          .eq("workspace_id", context.workspace.id);
        if (deleteError) throw deleteError;
      }

      if (editing?.id === id) setEditing(null);
      setSuccess(`${recordLabel(kind)} deleted.`);
      await refresh();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : `${recordLabel(kind)} could not be deleted.`,
      );
    } finally {
      setSaving(null);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-50 px-6">
        <p className="text-sm font-medium text-zinc-500">Loading academic setup…</p>
      </main>
    );
  }

  if (!context) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-50 px-6">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-sm text-red-700">
          {error ?? "Academic setup could not be loaded."}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-50 text-zinc-950">
      <div className="mx-auto ksi-workspace-width px-5 py-8 sm:px-8 sm:py-10">
        <div className="ksi-workspace-banner flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-7">
          <div>
            <Link href="/dashboard" className="text-sm font-medium text-emerald-900">
              ← Dashboard
            </Link>
            <p className="mt-5 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-800">
              Academic Setup
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight"><KsiFeatureIcon feature="setup" size="lg" />
              {context.workspace.name}
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              Define the school context used across HQLS lessons, assessments and diagnoses.
            </p>
          </div>
          <span className="w-fit rounded-full bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-600">
            Role: {context.role}
          </span>
        </div>

        {error ? <Message tone="error">{error}</Message> : null}
        {success ? <Message tone="success">{success}</Message> : null}

        {["owner", "admin"].includes(context.role) && (
          <nav aria-label="School setup" className="mt-5 flex flex-wrap gap-3">
            <Link href="/setup/teaching-map" className="rounded-xl border border-emerald-900 px-4 py-2 font-semibold text-emerald-950">Teaching Map and subject enrolment</Link>
            <Link href="/setup/learner-access" className="rounded-xl border border-emerald-900 px-4 py-2 font-semibold text-emerald-950"><KsiFeatureIcon feature="learner" size="sm" /> Learner Access</Link>
            <Link href="/setup/family-access" className="rounded-xl border border-emerald-900 px-4 py-2 font-semibold text-emerald-950"><KsiFeatureIcon feature="family" size="sm" /> Family Access</Link>
          </nav>
        )}

        {context.workspace.workspace_type === "school" && ["owner", "admin"].includes(context.role) && (
          <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-4 text-sm">
            <h2 className="font-semibold">Before term assessments</h2>
            <p className="mt-2">Review class and learner records, assign teachers and confirm each class’s subject enrolment in Teaching Map, then check Learner and Family Access.</p>
            <p className="mt-2">{context.classes.filter(item => item.active && !item.academic_session?.trim()).length} active classes without a session · {context.students.filter(item => item.active && !context.classes.some(c => c.active && c.id === item.class_id)).length} active learners without an active class.</p>
          </section>
        )}

        <AcademicRecordsDirectory
          classes={context.classes}
          students={context.students}
          subjects={context.subjects}
          canManage={canManage}
          busy={saving !== null}
          onEditSubject={beginSubjectEdit}
          onEditClass={beginClassEdit}
          onEditStudent={beginStudentEdit}
          onToggle={(kind, id, active) => void setRecordActive(kind, id, active)}
          onDelete={(kind, id, name) => void deleteRecord(kind, id, name)}
        />

        {canManage && editing ? (
          <form
            id="academic-record-editor"
            ref={(node) => {
              if (node && initialStudentId === editing.id) node.scrollIntoView({ block: "start" });
            }}
            onSubmit={saveEdit}
            className="mb-8 scroll-mt-6 rounded-3xl border border-emerald-900/10 bg-emerald-50/70 p-6"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-800">
                  Edit {recordLabel(editing.kind)}
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight"><KsiFeatureIcon feature="score" />Update academic record</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-fit rounded-xl border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-700"
              >
                Cancel
              </button>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-3">
              <Input
                label={editing.kind === "student" ? "Student name" : `${recordLabel(editing.kind)} name`}
                value={editing.name}
                onChange={(value) => setEditing({ ...editing, name: value })}
                placeholder="Name"
                required
              />

              {editing.kind === "subject" ? (
                <Input
                  label="Code (optional)"
                  value={editing.code}
                  onChange={(value) => setEditing({ ...editing, code: value })}
                  placeholder="MATH"
                />
              ) : null}

              {editing.kind === "class" ? (
                <>
                  <Input
                    label="Age range"
                    value={editing.ageRange}
                    onChange={(value) => setEditing({ ...editing, ageRange: value })}
                    placeholder="10–12"
                  />
                  <Input
                    label="Academic session"
                    value={editing.academicSession}
                    onChange={(value) => setEditing({ ...editing, academicSession: value })}
                    placeholder="2026/2027"
                  />
                </>
              ) : null}

              {editing.kind === "student" ? (
                <>
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-zinc-800">Class</span>
                    <select
                      value={editing.classId}
                      onChange={(event) =>
                        setEditing({ ...editing, classId: event.target.value })
                      }
                      className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 outline-none focus:border-emerald-700"
                    >
                      <option value="">Not assigned</option>
                      {context.classes.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {context.genderReady ? (
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-zinc-800">Gender (optional)</span>
                      <select value={editing.gender} onChange={(event) => setEditing({ ...editing, gender: event.target.value })} className="min-h-11 w-full rounded-xl border border-zinc-300 bg-white px-3">
                        <option value="">Not recorded</option>
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="another_gender">Another gender</option>
                      </select>
                    </label>
                  ) : null}
                  {context.pronounReady ? (
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium text-zinc-800">Pronouns for diagnosis reports</span>
                      <select
                        value={editing.pronounPreference}
                        onChange={(event) => setEditing({ ...editing, pronounPreference: studentPronounPreference(event.target.value) })}
                        className="min-h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-zinc-900"
                      >
                        <option value="name_only">Use learner’s name (no pronouns recorded)</option>
                        <option value="she_her">She / her</option>
                        <option value="he_him">He / him</option>
                        <option value="they_them">They / them</option>
                      </select>
                    </label>
                  ) : null}
                  <Input
                    label="Admission number (optional)"
                    value={editing.reference}
                    onChange={(value) => setEditing({ ...editing, reference: value })}
                    placeholder="School-issued admission number"
                  />
                </>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={saving !== null}
              className="mt-5 rounded-xl bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {saving?.startsWith("edit:") ? "Updating…" : "Save changes"}
            </button>
          </form>
        ) : null}

        <details className="mt-6 rounded-2xl border border-zinc-200 bg-white">
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-zinc-800">
            School branding <span className="ml-2 text-xs font-normal text-zinc-500">Logo and document identity</span>
          </summary>
          <div className="px-4 pb-4 sm:px-5">
        <section className="rounded-2xl border border-[#0B3268]/10 bg-white p-4 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 bg-white p-2">
                <Image
                  src={context.workspace.logo_url || "/ksi-mark.svg"}
                  alt={context.workspace.logo_url ? `${context.workspace.name} logo` : "KSI fallback mark"}
                  width={72}
                  height={72}
                  unoptimized
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#0B3268]">
                  School document branding
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">
                  {context.workspace.name}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">
                  This school logo appears beside learner names in the parent and learner portals, and on Exam, HQLS, Diagnosis and Intervention PDFs.
                  If no logo is uploaded, KSI is used as the fallback mark.
                </p>
              </div>
            </div>
            {canManage ? (
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer rounded-xl bg-[#0B3268] px-4 py-2.5 text-sm font-semibold text-white">
                  {saving === "school-logo" ? "Saving…" : context.workspace.logo_url ? "Replace logo" : "Upload school logo"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={saving === "school-logo"}
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.currentTarget.value = "";
                      if (file) void saveSchoolLogo(file);
                    }}
                  />
                </label>
                {context.workspace.logo_url ? (
                  <button
                    type="button"
                    disabled={saving === "school-logo"}
                    onClick={() => void removeSchoolLogo()}
                    className="rounded-xl border border-zinc-300 px-4 py-2.5 text-sm font-semibold text-zinc-700 disabled:opacity-50"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
          </div>
        </details>

        {canManage && context.workspace.workspace_type === "school" && <SchoolConnectionIds key={context.workspace.id} workspace={context.workspace.id} />}
        {canManage && <KhposRosterImport key={context.workspace.id} workspace={context.workspace.id} classes={context.classes} refresh={refresh} />}
        {canManage && <KhposRosterSharing key={context.workspace.id} workspace={context.workspace.id} />}

        <details className="mt-6 rounded-2xl border border-zinc-200 bg-white">
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-zinc-800">
            Add records <span className="ml-2 text-xs font-normal text-zinc-500">New subject, class or student</span>
          </summary>
          <div className="px-3 pb-4 sm:px-4">
        {!canManage ? (
          <section className="mt-8 rounded-3xl border border-amber-200 bg-amber-50 p-6 text-sm leading-6 text-amber-900">
            Teachers can view this setup, but only workspace owners and admins can change subjects, classes or students.
          </section>
        ) : (
          <section className="grid gap-5 py-8 lg:grid-cols-3">
            <SetupForm title="Add subject" onSubmit={addSubject} busy={saving === "subject"}>
              <Input
                label="Subject name"
                value={subjectName}
                onChange={setSubjectName}
                placeholder="Mathematics"
                required
              />
              <Input
                label="Code (optional)"
                value={subjectCode}
                onChange={setSubjectCode}
                placeholder="MATH"
              />
            </SetupForm>

            <SetupForm title="Add class" onSubmit={addClass} busy={saving === "class"}>
              <Input
                label="Class name"
                value={className}
                onChange={setClassName}
                placeholder="JSS 1"
                required
              />
              <Input
                label="Age range"
                value={ageRange}
                onChange={setAgeRange}
                placeholder="10–12"
              />
              <Input
                label="Academic session"
                value={academicSession}
                onChange={setAcademicSession}
                placeholder="2026/2027"
              />
            </SetupForm>

            <SetupForm title="Add student" onSubmit={addStudent} busy={saving === "student"}>
              <Input
                label="Student name"
                value={studentName}
                onChange={setStudentName}
                placeholder="Student name"
                required
              />
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-zinc-800">Class</span>
                <select
                  value={studentClassId}
                  onChange={(event) => setStudentClassId(event.target.value)}
                  className="w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 outline-none focus:border-emerald-700"
                >
                  <option value="">Not assigned</option>
                  {context.classes.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              {context.genderReady ? (
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-zinc-800">Gender (optional)</span>
                  <select value={studentGender} onChange={(event) => setStudentGender(event.target.value)} className="min-h-11 w-full rounded-xl border border-zinc-300 bg-white px-3">
                    <option value="">Not recorded</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="another_gender">Another gender</option>
                  </select>
                </label>
              ) : null}
              {context.pronounReady ? (
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-zinc-800">Pronouns for diagnosis reports</span>
                  <select
                    value={studentPronouns}
                    onChange={(event) => setStudentPronouns(studentPronounPreference(event.target.value))}
                    className="min-h-11 w-full rounded-xl border border-zinc-300 bg-white px-3.5 py-2.5 text-zinc-900"
                  >
                    <option value="name_only">Use learner’s name (not recorded)</option>
                    <option value="she_her">She / her</option>
                    <option value="he_him">He / him</option>
                    <option value="they_them">They / them</option>
                  </select>
                  <span className="mt-1 block text-xs text-zinc-500">Optional. KSI never guesses a student’s pronouns from their name.</span>
                </label>
              ) : (
                <p className="text-xs text-zinc-500">Reports use neutral wording until the student-record database update is installed.</p>
              )}
              <Input
                label="Admission number (optional)"
                value={studentReference}
                onChange={setStudentReference}
                placeholder="Generated for JSS and SS if left blank"
              />
            </SetupForm>
          </section>
        )}
          </div>
        </details>
      </div>
    </main>
  );
}

function recordLabel(kind: RecordKind) {
  if (kind === "class") return "Class";
  if (kind === "student") return "Student";
  return "Subject";
}

function Message({
  tone,
  children,
}: {
  tone: "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <div
      className={`mt-6 rounded-2xl px-4 py-3 text-sm ${
        tone === "error"
          ? "border border-red-200 bg-red-50 text-red-700"
          : "border border-emerald-200 bg-emerald-50 text-emerald-800"
      }`}
    >
      {children}
    </div>
  );
}

function SetupForm({
  title,
  onSubmit,
  busy,
  children,
}: {
  title: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  busy: boolean;
  children: React.ReactNode;
}) {
  return (
    <form onSubmit={onSubmit} className="rounded-3xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-5 space-y-4">{children}</div>
      <button
        type="submit"
        disabled={busy}
        className="mt-5 w-full rounded-xl bg-emerald-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  required?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-zinc-800">{label}</span>
      <input
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 outline-none focus:border-emerald-700"
      />
    </label>
  );
}

