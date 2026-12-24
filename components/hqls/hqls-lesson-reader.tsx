"use client";

import { useState, type ReactNode } from "react";
import { hqlsStageDefinition } from "@/lib/domain/hqls";
import type { HqlsStageContent } from "@/lib/hqls/engine";

export type LessonBrand = { schoolName: string; logoDataUrl?: string | null };

// Only bounded, locally stored raster logos from the authorised school.
// Never load an external tracking URL or active image content.
export function ReaderBrand({ brand }: { brand: LessonBrand }) {
  const school = brand.schoolName.trim();
  const source = brand.logoDataUrl?.trim();
  const logo = source && source.length <= 900_024 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(source) ? source : null;
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const assigned = !!logo && failedLogo !== logo;

  return <div className="flex min-w-0 items-center gap-3">
    {/* eslint-disable-next-line @next/next/no-img-element -- Assigned school logo is an authorised, bounded raster image; fallback is bundled. */}
    <img src={assigned ? logo : "/ksi-mark.svg"} width={56} height={56}
      alt={assigned ? `${school || "School"} logo` : "KSI fallback mark"}
      onError={() => { if (logo) setFailedLogo(logo); }}
      className="size-14 shrink-0 rounded-lg bg-white object-contain p-1" />
    <div className="min-w-0">
      <p className="break-words text-sm font-semibold text-white">{school || "KAEC School Intelligence"}</p>
      <p className="text-xs uppercase tracking-widest text-sky-200">HQLS lesson plan · by KSI</p>
    </div>
  </div>;
}

/** Branded classroom map from the private reader prototype; keep the existing
 * school teacher-specific stage content supplied by the result view. */
export function SchoolLessonReader({ id, stages, renderStage }: {
  id: string;
  stages: HqlsStageContent[];
  renderStage: (stage: HqlsStageContent) => ReactNode;
}) {
  const stageId = (stage: HqlsStageContent) => `hqls-${id}-stage-${stage.stageNumber}`;
  const titleId = (stage: HqlsStageContent) => `${stageId(stage)}-heading`;

  return <section aria-label="HQLS classroom reader" className="mt-5 min-w-0">
    <nav aria-label="Jump to lesson stage" className="ksi-hqls-print-hidden rounded-2xl border border-sky-200 bg-white p-4 sm:p-5">
      <h2 className="text-lg font-semibold text-[#0D3D61]">Classroom map</h2>
      <p className="mt-1 text-sm text-slate-600">Jump directly to the stage you are teaching.</p>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {stages.map(stage => <li className="min-w-0" key={stage.stageKey}>
          <a href={"#" + stageId(stage)} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-[#0D3D61] hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-700">
            <span aria-hidden="true" className="shrink-0 rounded bg-sky-100 px-2 py-1">{stage.stageNumber}</span>
            {hqlsStageDefinition(stage.stageNumber, stage.stageKey).title}
          </a>
        </li>)}
      </ol>
    </nav>
    <div className="ksi-hqls-reader-stages mt-5 grid gap-4">
      {stages.map(stage => {
        const definition = hqlsStageDefinition(stage.stageNumber, stage.stageKey);
        return <article id={stageId(stage)} data-stage-number={stage.stageNumber} key={stage.stageKey}
          aria-labelledby={titleId(stage)} tabIndex={-1}
          className="min-w-0 scroll-mt-6 rounded-2xl border border-slate-200 bg-white focus-visible:outline-2 focus-visible:outline-sky-700">
          <h2 id={titleId(stage)} className="ksi-hqls-reader-stage-heading rounded-t-2xl bg-[#0D3D61] px-4 py-3 text-lg font-semibold text-white sm:text-xl">
            <span aria-hidden="true" className="mr-2 text-sky-200">{stage.stageNumber}.</span>{definition.title}
          </h2>
          <div className="min-w-0 px-4 pb-5 pt-3 sm:px-6">
            <p className="text-sm leading-6 text-slate-600">{definition.purpose}</p>
            {stage.purpose && stage.purpose !== definition.purpose && <p className="mt-2 text-sm text-slate-700"><strong>Lesson-specific purpose:</strong> {stage.purpose}</p>}
            {renderStage(stage)}
          </div>
        </article>;
      })}
    </div>
  </section>;
}
