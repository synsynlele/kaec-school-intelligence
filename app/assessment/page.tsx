import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { WorldClassAssessmentClient } from "@/components/assessment/world-class-assessment-client";
import { KaecBrand } from "@/components/branding/kaec-brand";
import { ArtifactResultRedirect } from "@/components/workflow/artifact-result-redirect";

export default async function AssessmentPage({ searchParams }: { searchParams: Promise<{ assessment?: string; edit?: string }> }) {
  const { assessment, edit } = await searchParams;
  if (assessment && edit === "1") redirect(`/assessment/edit?assessment=${encodeURIComponent(assessment)}`);
  return (
    <div className="ksi-assessment-shell min-h-screen min-w-0 max-w-full overflow-x-hidden bg-stone-50">
      <Suspense fallback={null}>
        <ArtifactResultRedirect queryKey="assessment" resultPath="/assessment/result" />
      </Suspense>
      <div className="border-b border-emerald-900/10 bg-white">
        <div className="mx-auto flex ksi-workspace-width flex-col gap-3 px-5 py-4 sm:px-8 md:flex-row md:items-center md:justify-between">
          <KaecBrand compact />
          <div className="flex flex-wrap gap-2">
          <Link href="/assessment/cbt" className="rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white">
            Manage CBT
          </Link>
          <Link href="/assessment/class-results" className="rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white"><KsiFeatureIcon feature="report" size="sm" inverse /> Class scores and results</Link>
          <Link href="/setup/teaching-map" className="rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold"><KsiFeatureIcon feature="score" size="sm" /> Class subjects and enrolment</Link>
          <Link
            href="/saved-work"
            className="inline-flex w-fit items-center justify-center rounded-xl border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800 transition hover:bg-stone-50"
          >
            Manage Saved Work
          </Link>
          </div>
        </div>
      </div>
      <WorldClassAssessmentClient />
    </div>
  );
}
