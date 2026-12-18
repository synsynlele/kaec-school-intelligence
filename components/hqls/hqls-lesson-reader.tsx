import type { ReactNode } from "react";
import { hqlsStageDefinitions, isCompleteHqlsStageCount } from "@/lib/domain/hqls";

export type LessonBrand = { schoolName: string; logoDataUrl?: string | null };

export function DraftField({ label, value, ordered = false }: { label: string; value: unknown; ordered?: boolean }) {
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

export function ReaderBrand({ brand }: { brand?: LessonBrand }) {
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


export function LessonReaderSections({ id, intent, stages, stageExtras }: { id: string; intent: unknown; stages: Record<string, unknown>[]; stageExtras?: (index: number) => ReactNode }) {
  const stageTitles = isCompleteHqlsStageCount(stages.length) ? hqlsStageDefinitions(stages.length).map(stage => stage.title) : [];
  const stageId = (index: number) => "hqls-" + id + "-stage-" + (index + 1);
  return <>
      <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 pb-4">
        <DraftField label="Lesson intent" value={intent} />
      </div>
      <nav aria-label="Jump to lesson stage" className="mt-4">
        <p className="font-semibold text-[#0D3D61]">Classroom map</p>
        <ol className="mt-2 grid gap-2 sm:grid-cols-2">
          {stages.map((stage, index) => <li className="min-w-0" key={index}>
            <a href={"#" + stageId(index)} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-3 text-sm font-medium text-[#0D3D61] hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-700">
              <span aria-hidden="true" className="rounded bg-sky-100 px-2 py-1">{index + 1}</span>
              {stageTitles[index] ?? (typeof stage.title === "string" ? stage.title : "Lesson stage")}
            </a>
          </li>)}
        </ol>
      </nav>
      {stages.map((stage, index) => <section id={stageId(index)} className="mt-5 scroll-mt-6 overflow-hidden rounded-xl border border-slate-200" key={index}>
        <h3 className="bg-[#0D3D61] px-4 py-3 text-lg font-semibold text-white">
          {index + 1}. {stageTitles[index] ?? (typeof stage.title === "string" ? stage.title : "Lesson stage")}
        </h3>
        <div className="grid gap-x-7 px-4 pb-4 leading-relaxed text-slate-800">
          {stageExtras?.(index)}
          {lessonFields.map(([field, label]) => <DraftField key={field} label={label} value={stage[field]} />)}
        </div>
      </section>)}
  </>;
}

export function SchoolLessonReader({ id, title, intent, stages, brand, stageExtras }: {
  id: string; title: string; intent: unknown; stages: Record<string, unknown>[]; brand: LessonBrand; stageExtras?: (index: number) => ReactNode;
}) {
  return <article className="mt-4 min-w-0 break-words rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-label="HQLS lesson reader">
    <header className="rounded-xl border-b-4 border-sky-500 bg-[#0D3D61] p-4 text-white sm:p-6">
      <ReaderBrand brand={brand} />
      <h3 className="mt-4 text-2xl font-bold sm:text-3xl">{title}</h3>
    </header>
    <LessonReaderSections id={id} intent={intent} stages={stages} stageExtras={stageExtras} />
  </article>;
}
