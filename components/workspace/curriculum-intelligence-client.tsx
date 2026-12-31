"use client";

import { RecordPages } from "@/components/shared/record-pages";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { resolveKsiRuntimeAccess } from "@/lib/supabase/runtime-access";

type Framework = { id: string; name: string; version_label: string; status: string; node_count: number };
type Alignment = { ksi_objectives: number; verified_links: number; proposed_links: number; unmapped_objectives: number };
type Overview = { frameworks: Framework[]; alignment: Alignment };
type SchemeDocument = { id: string; subject_name: string; education_level: string; curriculum_name: string; version_label: string };
type SchemeEntry = {
  id: string;
  class_level: string;
  term: string;
  week_label: string;
  topic: string;
  component_name: string | null;
  learning_objectives: string[];
  source_reference: string | null;
};
type Library = { documents: SchemeDocument[]; classes: string[]; entries: SchemeEntry[] };

function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Curriculum Intelligence could not be loaded.";
}

const filterClass = "mt-1 w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm";

export function CurriculumIntelligenceClient() {
  const router = useRouter();
  const [school, setSchool] = useState<{ id: string; name: string } | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [library, setLibrary] = useState<Library | null>(null);
  const [documentId, setDocumentId] = useState("");
  const [classLevel, setClassLevel] = useState("");
  const [term, setTerm] = useState("");
  const [revision, setRevision] = useState(0);
  const [pageError, setPageError] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = getBrowserSupabaseClient();

    async function loadSchool() {
      const access = await resolveKsiRuntimeAccess(supabase);
      if (cancelled) return;
      if (!access) {
        router.replace("/sign-in");
        return;
      }
      if (!access.activeSchool) throw new Error("Choose an active school workspace from your dashboard.");
      setSchool({ id: access.activeSchool.workspace_id, name: access.activeSchool.workspace_name });
    }

    void loadSchool().catch((error) => {
      if (!cancelled) setPageError(errorMessage(error));
    });
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    if (!school) return;
    let cancelled = false;
    const supabase = getBrowserSupabaseClient();
    void Promise.all([
      supabase.rpc("get_curriculum_intelligence", { target_workspace_id: school.id }),
      supabase.rpc("get_scheme_review_access"),
    ]).then(([curriculum, permission]) => {
      if (cancelled) return;
      if (curriculum.error) throw curriculum.error;
      setOverview(curriculum.data as unknown as Overview);
      setCanManage(permission.data === true);
    }).catch((error) => {
      if (!cancelled) setPageError(errorMessage(error));
    });
    return () => { cancelled = true; };
  }, [school, revision]);

  useEffect(() => {
    if (!school) return;
    let cancelled = false;
    const supabase = getBrowserSupabaseClient();
    void Promise.resolve(supabase.rpc("browse_promoted_schemes", {
      target_workspace_id: school.id,
      target_document_id: documentId || null,
      target_class: classLevel || null,
      target_term: term || null,
    })).then(({ data, error }) => {
      if (cancelled) return;
      if (error) throw error;
      setLibrary(data as unknown as Library);
      setLibraryError(null);
    }).catch((error) => {
      if (!cancelled) setLibraryError(errorMessage(error));
    });
    return () => { cancelled = true; };
  }, [school, documentId, classLevel, term, revision]);

  async function changeFrameworkArchive(framework: Framework) {
    const archived = framework.status !== "retired";
    if (!window.confirm(`${archived ? "Archive" : "Restore"} ${framework.name}?`)) return;
    setArchiving(true);
    setActionError(null);
    try {
      const { error } = await getBrowserSupabaseClient().rpc("set_curriculum_archive", {
        target_id: framework.id,
        target_kind: "framework",
        archived,
      });
      if (error) throw error;
      setDocumentId("");
      setClassLevel("");
      setTerm("");
      setRevision((value) => value + 1);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setArchiving(false);
    }
  }

  const frameworks = overview?.frameworks.filter((framework) => framework.status !== "retired" || canManage);

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-5 py-8 sm:px-8">
      <Link href="/dashboard" className="text-sm font-semibold text-emerald-900">← Dashboard</Link>
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-emerald-950 p-6 text-white">
        <div>
          <h1 className="text-3xl font-bold">Curriculum Intelligence</h1>
          {school ? <p className="mt-1 text-sm text-emerald-100">{school.name}</p> : null}
        </div>
        {canManage ? <Link href="/setup/curriculum/schemes" className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-emerald-950">Manage scheme imports</Link> : null}
      </header>

      {pageError ? <p role="alert" className="text-sm text-red-800">{pageError}</p> : null}
      <section className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6">
        <h2 className="text-xl font-bold">Schemes of work</h2>
        <p className="mt-1 text-sm text-zinc-600">Browse published topics and learning objectives from the supplied scheme documents.</p>
        {libraryError ? <p role="alert" className="mt-3 text-sm text-red-800">{libraryError}</p> : null}
        {!library && !libraryError && !pageError ? <p className="mt-3 text-sm">Loading schemes…</p> : null}
        {library && !library.documents.length ? <p className="mt-3 text-sm">No published schemes are available yet.</p> : null}
        {library?.documents.length ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <label className="text-sm font-semibold">Scheme
                <select className={filterClass} value={documentId} onChange={(event) => {
                  setDocumentId(event.target.value);
                  setClassLevel("");
                  setTerm("");
                  setLibrary({ ...library, classes: [], entries: [] });
                }}>
                  <option value="">Choose a scheme</option>
                  {library.documents.map((document) => <option key={document.id} value={document.id}>{document.subject_name} · {document.education_level} · {document.curriculum_name} ({document.version_label})</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold">Class
                <select className={filterClass} disabled={!documentId} value={classLevel} onChange={(event) => setClassLevel(event.target.value)}>
                  <option value="">All classes</option>
                  {library.classes.map((level) => <option key={level}>{level}</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold">Term
                <select className={filterClass} disabled={!documentId} value={term} onChange={(event) => setTerm(event.target.value)}>
                  <option value="">All terms</option>
                  <option>First Term</option><option>Second Term</option><option>Third Term</option>
                </select>
              </label>
            </div>
            {documentId && library.classes.length && !library.entries.length ? <p className="mt-4 text-sm text-zinc-600">No topics match these filters.</p> : null}
            <div className="mt-4 divide-y divide-zinc-200">
              {<RecordPages items={library.entries}  render={(entry) => (
                <details key={entry.id} className="py-3">
                  <summary className="cursor-pointer font-semibold">
                    {entry.topic}
                    <span className="ml-2 text-xs font-normal text-zinc-600">{entry.class_level} · {entry.term} · {entry.week_label}{entry.component_name ? ` · ${entry.component_name}` : ""}</span>
                  </summary>
                  {entry.learning_objectives.length ? (
                    <ul className="ml-5 mt-2 list-disc space-y-1 text-sm">
                      {entry.learning_objectives.map((objective, index) => <li key={index}>{String(objective)}</li>)}
                    </ul>
                  ) : null}
                  {entry.source_reference ? <p className="mt-2 text-xs text-zinc-600">{entry.source_reference}</p> : null}
                </details>
              )} />}
            </div>
          </>
        ) : null}
      </section>

      {overview && frameworks ? (
        <details className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-6" open={canManage || undefined}>
          <summary className="cursor-pointer text-lg font-bold">Frameworks and school alignment</summary>
          <p className="mt-2 text-sm text-zinc-600">Verified links {overview.alignment.verified_links} · Proposed links {overview.alignment.proposed_links} · Unmapped objectives {overview.alignment.unmapped_objectives}</p>
          {actionError ? <p role="alert" className="mt-2 text-sm text-red-800">{actionError}</p> : null}
          <ul className="mt-3 divide-y divide-zinc-200">
            {<RecordPages items={frameworks}  listItem render={(framework) => (
              <li key={framework.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold">{framework.name}</p>
                  <p className="mt-1 text-xs text-zinc-600">{framework.version_label} · {framework.status === "retired" ? "Archived" : framework.status} · {framework.node_count} curriculum nodes</p>
                </div>
                {canManage ? <button type="button" disabled={archiving} onClick={() => void changeFrameworkArchive(framework)} className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold disabled:opacity-50">{framework.status === "retired" ? "Restore framework" : "Archive framework"}</button> : null}
              </li>
            )} />}
          </ul>
        </details>
      ) : null}
    </main>
  );
}
