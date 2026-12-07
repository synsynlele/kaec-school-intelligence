"use client";

import { GenerationStatusCard } from "@/components/shared/generation-status-card";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { CURRICULUM_PDF_BUCKET, MAX_CURRICULUM_PDF_BYTES } from "@/lib/curriculum/pdf-source";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type DocumentRow = {
  id: string;
  filename: string;
  subject: string;
  education_level: string;
  class_scope: string[];
  extraction_status: string;
  archived_at?: string | null;
  framework_retired?: boolean;
  metadata?: Record<string, unknown>;
  entries: number;
  pending: number;
  promoted: number;
};

type ConsoleData = { documents?: DocumentRow[] };
const inputClass = "mt-1 block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-sm";
const metadataFields = [
  ["name", "Curriculum name", "e.g. Lagos Unified Scheme of Work"],
  ["authority", "Issuing authority", "e.g. Lagos State Ministry of Education"],
  ["jurisdiction", "Jurisdiction", "e.g. Lagos State, Nigeria"],
  ["version", "Edition or version", "e.g. 2027 revised edition"],
  ["subject", "Subject in this PDF", "e.g. Mathematics"],
] as const;

function actionMessage(caught: unknown) {
  if (caught && typeof caught === "object" && "message" in caught && typeof caught.message === "string") {
    return caught.message;
  }
  return "The curriculum source could not be processed.";
}

type Progress = { current: number; total: number; label: string; rows: number };

async function responseMessage(response: Response) {
  const payload = (await response.json().catch(() => ({}))) as {
    error?: string;
    rows?: number;
  };
  if (!response.ok) throw new Error(payload.error || "Scheme repair failed.");
  return payload;
}

export function SchemeSourceRepairClient() {
  const router = useRouter();
  const [workspaceId, setWorkspaceId] = useState("");
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [repairClassLevel, setRepairClassLevel] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewDocumentId, setReviewDocumentId] = useState("");
  const [progress, setProgress] = useState<Progress | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = getBrowserSupabaseClient();
    void (async () => {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) {
        router.replace("/sign-in");
        return;
      }

      const { data: access, error: accessError } = await supabase.rpc(
        "get_scheme_review_access",
      );
      if (accessError) throw accessError;
      if (!access) return;

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("default_workspace_id")
        .eq("id", user.id)
        .single();
      if (profileError) throw profileError;
      if (!profile.default_workspace_id) {
        throw new Error("Choose a school workspace first.");
      }

      const nextWorkspaceId = profile.default_workspace_id as string;
      const { data, error: consoleError } = await supabase.rpc(
        "get_scheme_review_console",
        { target_workspace_id: nextWorkspaceId },
      );
      if (consoleError) throw consoleError;
      if (cancelled) return;

      const nextDocuments = ((data ?? {}) as ConsoleData).documents ?? [];
      setAllowed(true);
      setWorkspaceId(nextWorkspaceId);
      setDocuments(nextDocuments);
      setDocumentId(
        nextDocuments.find(
          (item) => item.metadata?.stage12_review_required !== true,
        )?.id ?? nextDocuments[0]?.id ?? "",
      );
    })()
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Scheme repair console could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const document = useMemo(
    () => documents.find((item) => item.id === documentId) ?? null,
    [documents, documentId],
  );
  const quarantined = document?.metadata?.stage12_review_required === true || document?.extraction_status === "blocked";
  const unavailable = quarantined || Boolean(document?.archived_at || document?.framework_retired);
  const hasStoredPdf = typeof document?.metadata?.pdf_storage_key === "string";

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    setFile(next);
    setError(null);
    setNotice(null);
  }

  async function extractClasses(
    targetDocumentId: string,
    classes: string[],
    source?: File,
  ) {
    const { data: { session }, error: sessionError } = await getBrowserSupabaseClient().auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.access_token) throw new Error("Your session has expired. Sign in again.");

    let rows = 0;
    for (const [index, classLevel] of classes.entries()) {
      setProgress({ current: index, total: classes.length, label: classLevel, rows });
      const body = new FormData();
      body.set("workspaceId", workspaceId);
      body.set("documentId", targetDocumentId);
      body.set("classLevel", classLevel);
      if (source) body.set("source", source);

      const response = await fetch("/api/curriculum/scheme-repair", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body,
      });
      const payload = await responseMessage(response);
      rows += payload.rows ?? 0;
      setProgress({ current: index + 1, total: classes.length, label: classLevel, rows });
    }
    return rows;
  }

  async function uploadCurriculum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const source = form.get("source");
    const classes = String(form.get("classes") ?? "").split(",").map((value) => value.trim()).filter(Boolean);

    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(null);
    setReviewDocumentId("");
    let registeredDocumentId = "";
    try {
      if (!(source instanceof File) || source.type !== "application/pdf" || !source.name.toLowerCase().endsWith(".pdf")) {
        throw new Error("Choose a PDF file.");
      }
      if (!source.size || source.size > MAX_CURRICULUM_PDF_BYTES) throw new Error("Choose a PDF up to 20 MB.");
      const bytes = await source.arrayBuffer();
      if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes("%PDF-")) throw new Error("The file is not a readable PDF.");
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const sourceKey = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("") + ".pdf";
      const supabase = getBrowserSupabaseClient();
      const bucket = supabase.storage.from(CURRICULUM_PDF_BUCKET);
      const { error: uploadError } = await bucket.upload(sourceKey, source, { contentType: "application/pdf", upsert: false });
      if (uploadError) {
        const { data: stored, error: lookupError } = await bucket.exists(sourceKey);
        if (lookupError || !stored) throw uploadError;
      }

      const { data, error: registerError } = await supabase.rpc("register_curriculum_pdf", {
        target_workspace_id: workspaceId,
        details: {
          name: String(form.get("name") ?? ""),
          authority: String(form.get("authority") ?? ""),
          jurisdiction: String(form.get("jurisdiction") ?? ""),
          version: String(form.get("version") ?? ""),
          year: String(form.get("year") ?? ""),
          education_level: String(form.get("education_level") ?? ""),
          subject: String(form.get("subject") ?? ""),
          url: String(form.get("url") ?? ""),
          classes,
          filename: source.name,
          source_key: sourceKey,
        },
      });
      if (registerError || !data) throw registerError ?? new Error("The document could not be registered.");
      registeredDocumentId = data;
      const { data: updated } = await supabase.rpc("get_scheme_review_console", { target_workspace_id: workspaceId });
      if (updated) setDocuments(((updated ?? {}) as ConsoleData).documents ?? []);
      setDocumentId(data);
      setRepairClassLevel("");
      const rows = await extractClasses(data, classes);
      setNotice(`${rows} entries extracted. Review the topics and objectives against the PDF before approving and promoting.`);
      setReviewDocumentId(data);
    } catch (caught) {
      setError(registeredDocumentId
        ? `PDF saved. Use Resume extraction for the class that failed. ${actionMessage(caught)}`
        : actionMessage(caught));
      setReviewDocumentId(registeredDocumentId);
    } finally {
      setBusy(false);
    }
  }

  async function repairDocument() {
    if (!document || (!file && !hasStoredPdf) || unavailable) return;
    if (!hasStoredPdf && file?.name.trim().toLowerCase() !== document.filename.trim().toLowerCase()) {
      setError(`Choose the exact registered file: ${document.filename}`);
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(null);
    setReviewDocumentId("");
    try {
      const rows = await extractClasses(
        document.id,
        repairClassLevel ? [repairClassLevel] : document.class_scope,
        hasStoredPdf ? undefined : file ?? undefined,
      );
      setNotice(`${rows} entries extracted and ready for review.`);
      setReviewDocumentId(document.id);
    } catch (caught) {
      setError(actionMessage(caught));
      setReviewDocumentId(document.id);
    } finally {
      setBusy(false);
    }
  }

  if (loading || !allowed) return null;

  return (
    <section className="mx-auto mt-8 max-w-7xl px-5 sm:px-8">
      <GenerationStatusCard message={busy ? progress ? "Extracting scheme of work…" : "Preparing curriculum source…" : null} />
      <details className="rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-7">
        <summary className="cursor-pointer text-xl font-bold text-emerald-950">Upload new curriculum</summary>
        <p className="mt-2 text-sm text-zinc-600">
          Upload one subject PDF at a time. Use the same curriculum name, authority and edition to group related subjects.
        </p>
        <form onSubmit={(event) => void uploadCurriculum(event)} className="mt-4">
          <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {metadataFields.map(([name, label, placeholder]) => (
              <label key={name} className="text-sm font-semibold">{label}
                <input className={inputClass} name={name} required maxLength={250} placeholder={placeholder} />
              </label>
            ))}
            <label className="text-sm font-semibold">Effective year
              <input className={inputClass} name="year" type="number" required min={1000} max={2999} placeholder="2027" />
            </label>
            <label className="text-sm font-semibold">Education level
              <select className={inputClass} name="education_level" required defaultValue="">
                <option value="" disabled>Choose a level</option>
                <option>Primary</option><option>Junior Secondary</option><option>Senior Secondary</option>
              </select>
            </label>
            <label className="text-sm font-semibold">Classes in this PDF, separated by commas
              <input className={inputClass} name="classes" required maxLength={960} placeholder="JSS1, JSS2, JSS3" />
            </label>
            <label className="text-sm font-semibold">Source link (optional)
              <input className={inputClass} name="url" type="url" maxLength={2048} />
            </label>
            <label className="text-sm font-semibold">Curriculum PDF (up to 20 MB)
              <input className={inputClass} name="source" type="file" accept="application/pdf,.pdf" required />
            </label>
          </fieldset>
          <button type="submit" disabled={busy} className="mt-4 rounded-xl bg-emerald-950 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
            {busy ? "Processing source…" : "Upload and extract"}
          </button>
        </form>
      </details>

      <div aria-live="polite">
        {error ? (
          <div className="mt-5 rounded-2xl border border-red-200 bg-white px-4 py-3 text-sm font-semibold text-red-800">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mt-5 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-900">
            {notice}
          </div>
        ) : null}

        {progress ? (
          <p className="mt-3 text-sm text-zinc-600">Classes extracted {progress.current}/{progress.total} · {progress.label} · {progress.rows} entries</p>
        ) : null}
        {reviewDocumentId ? (
          <a href={`?document=${encodeURIComponent(reviewDocumentId)}#scheme-review`} className="mt-3 inline-block rounded-xl bg-emerald-950 px-4 py-2 text-sm font-bold text-white">
            Review extracted entries
          </a>
        ) : null}
      </div>

      <details className="mt-4 rounded-3xl border border-amber-200 bg-amber-50 p-5 sm:p-7">
        <summary className="cursor-pointer text-lg font-bold text-amber-950">Repair or resume extraction</summary>
        <p className="mt-2 text-sm text-amber-900">Choose a registered PDF and the class you want to extract again.</p>
        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.1em] text-amber-900">
              Registered source
            </span>
            <select
              value={documentId}
              disabled={busy}
              onChange={(event) => {
                setDocumentId(event.target.value);
                setFile(null);
                setRepairClassLevel("");
                setError(null);
                setNotice(null);
                setProgress(null);
              }}
              className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-3 text-sm font-semibold text-zinc-800"
            >
              {documents.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.subject} · {item.filename}
                  {item.metadata?.stage12_review_required === true
                    ? " · QUARANTINED"
                    : ""}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm font-semibold">Class
            <select className={inputClass} value={repairClassLevel} disabled={busy || unavailable}
              onChange={(event) => setRepairClassLevel(event.target.value)}>
              <option value="">All classes</option>
              {document?.class_scope.map((level) => <option key={level}>{level}</option>)}
            </select>
          </label>

          {!hasStoredPdf ? <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.1em] text-amber-900">
              Original PDF
            </span>
            <input
              type="file"
              accept="application/pdf"
              disabled={busy || unavailable}
              onChange={chooseFile}
              className="block w-full rounded-xl border border-amber-300 bg-white px-3 py-2.5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-amber-950 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
            />
          </label> : null}

          <button
            type="button"
            disabled={(!file && !hasStoredPdf) || busy || unavailable}
            onClick={() => void repairDocument()}
            className="rounded-xl bg-amber-950 px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? "Extracting…" : hasStoredPdf ? "Resume extraction" : "Repair source"}
          </button>
        </div>

        {document ? (
          <div className="mt-4 flex flex-wrap gap-2 text-xs text-amber-900">
            <span className="rounded-full bg-white px-3 py-1.5 font-bold">
              {document.class_scope.join(" · ")}
            </span>
            <span className="rounded-full bg-white px-3 py-1.5">
              {document.class_scope.length} extraction passes
            </span>
            <span className="rounded-full bg-white px-3 py-1.5">
              Current rows: {document.entries}
            </span>
            <span className="rounded-full bg-white px-3 py-1.5">
              Pending: {document.pending}
            </span>
            <span className="rounded-full bg-white px-3 py-1.5">
              Promoted: {document.promoted}
            </span>
          </div>
        ) : null}

        {quarantined ? (
          <p className="mt-4 text-sm font-bold text-red-800">
            This source remains quarantined because the registered PDF contains mixed/misbundled subject content. It must be resolved manually before any extraction repair.
          </p>
        ) : null}

      </details>
    </section>
  );
}
