"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";

type Overview = {
  authority: "custodian" | "guardian";
  learners: number; activeClasses: number; activeSubjects: number;
  activeTeachers: number; teachingStaff: number; teachingAssignments: number;
  activeDirectoryParents: number; linkedParents: number; contactsRecorded: number; activatedParents: number;
  activeLearnerLogins: number; temporaryLearnerLogins: number;
  learnersWithoutClass: number; learnersWithoutParent: number; learnersWithoutActivatedParent: number;
  learnersWithoutReadyLogin: number; learnersWithoutExplicitSubjects: number; teachersWithoutAssignment: number;
  assessments: number; validatedAssessments: number; assignedCbts: number; scheduledCbts: number; openCbts: number;
  pendingResultReview: number; publishedAssessmentResults: number; publishedLearnerReports: number;
};
type Candidate = { id: string; name: string; designated: boolean };
type RpcResult<T> = { data: T | null; error: {message: string} | null };
// The reviewed migration defines these three RPCs. Keep their typed surface
// isolated from other staged schema/type changes.
type OverviewRpc = {
  rpc(name: "get_school_custodian_overview", args: {school_id:string}): PromiseLike<RpcResult<Overview>>;
  rpc(name: "get_school_guardian_designations", args: {school_id:string}): PromiseLike<RpcResult<Candidate[]>>;
  rpc(name: "set_school_guardian_designation", args: {school_id:string;leader_id:string;designate:boolean}): PromiseLike<RpcResult<undefined>>;
};
function client() {
  return getBrowserSupabaseClient() as unknown as OverviewRpc;
}

const buttonStyle = "inline-flex min-h-11 min-w-0 items-center justify-center rounded-xl border border-[var(--ksi-line)] px-3 py-2 text-sm font-bold text-[var(--ksi-accent)] disabled:opacity-50";
function Tile({ label,value,detail,href }: {label:string;value:number;detail:string;href?:string}) {
  const content = <>
    <span className="block text-2xl font-bold tracking-tight text-[var(--ksi-ink)] sm:text-3xl">{value.toLocaleString("en-NG")}</span>
    <span className="mt-1 block text-sm font-semibold text-[var(--ksi-ink)]">{label}</span>
    <span className="mt-1 block text-xs leading-5 text-[var(--ksi-muted)]">{detail}</span>
    {href ? <span className="mt-2 block text-xs font-bold text-[var(--ksi-accent)]">Open records →</span> : null}
  </>;
  const className="min-w-0 rounded-xl border border-[var(--ksi-line)] p-3 [overflow-wrap:anywhere] sm:p-4";
  return href ? <Link href={href} className={className+" hover:border-[var(--ksi-accent)]"}>{content}</Link> : <div className={className}>{content}</div>;
}

export function SchoolCustodianOverview({workspaceId,schoolRole}: {workspaceId:string;schoolRole:"owner"|"leader"}) {
  const request = useRef(0);
  const [summary,setSummary] = useState<Overview|null>(null);
  const [loading,setLoading] = useState(false);
  const [unavailable,setUnavailable] = useState(false);
  const [candidates,setCandidates] = useState<Candidate[]|null>(null);
  const candidateRequest=useRef(0);
  const [candidateBusy,setCandidateBusy] = useState(false);
  const [candidateError,setCandidateError] = useState<string|null>(null);

  const load=useCallback(async()=>{
    const serial=++request.current;
    setLoading(true);setUnavailable(false);
    // Never retain a previously granted result while rechecking authority.
    setSummary(null);
    try {
      const {data,error}=await client().rpc("get_school_custodian_overview",{school_id:workspaceId});
      if(serial!==request.current)return;
      if(error)throw error;
      if(data?.authority==="custodian"||data?.authority==="guardian")setSummary(data);else setUnavailable(true);
    } catch {
      if(serial===request.current)setUnavailable(true);
    } finally {
      if(serial===request.current)setLoading(false);
    }
  },[workspaceId]);
  const invalidateRequests=useCallback(()=>{++request.current;++candidateRequest.current;},[]);
  useEffect(()=>{
    let active=true;
    queueMicrotask(()=>{if(active)void load();});
    // A returning tab cannot display a previously granted result indefinitely.
    // No polling or idle background work.
    const visibility=()=>{
      if(document.visibilityState==="hidden") {
        invalidateRequests();setSummary(null);setCandidates(null);setCandidateBusy(false);
      } else if(active) void load();
    };
    document.addEventListener("visibilitychange",visibility);
    const {data:{subscription}}=getBrowserSupabaseClient().auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"){invalidateRequests();setSummary(null);setCandidates(null);setCandidateBusy(false);}
    });
    return ()=>{active=false;invalidateRequests();document.removeEventListener("visibilitychange",visibility);subscription.unsubscribe();};
  },[load,invalidateRequests]);
  async function viewCandidates(){
    const serial=++candidateRequest.current;
    setCandidateBusy(true);setCandidateError(null);
    try{
      const {data,error}=await client().rpc("get_school_guardian_designations",{school_id:workspaceId});
      if(serial!==candidateRequest.current)return;
      if(error)throw error;
      setCandidates(data??[]);
    }catch{if(serial===candidateRequest.current){setCandidates(null);setCandidateError("Guardian designations could not be checked. Access has not been changed.");}}
    finally{if(serial===candidateRequest.current)setCandidateBusy(false);}
  }
  async function changeCandidate(candidate:Candidate){
    const designate=!candidate.designated;
    if(!window.confirm(designate ? "Designate "+candidate.name+" as School Guardian? This grants the private academic overview only." : "Remove School Guardian overview access for "+candidate.name+"?"))return;
    setCandidateBusy(true);setCandidateError(null);
    try{
      const {error}=await client().rpc("set_school_guardian_designation",{school_id:workspaceId,leader_id:candidate.id,designate});
      if(error)throw error;
      await viewCandidates();
    }catch{setCandidateError("This change could not be confirmed. Reload the designations to check the current status.");}
    finally{setCandidateBusy(false);}
  }
  if(!summary){
    // Generic school leaders should not see or infer an owner-only feature.
    if(schoolRole!=="owner")return null;
    return <section className="ksi-surface mt-5 p-4 sm:p-6" aria-label="Custodian overview">
      <h2 className="text-lg font-bold text-[var(--ksi-ink)]">Custodian Overview</h2>
      {loading||!unavailable ? <p className="mt-2 text-sm text-[var(--ksi-muted)]" role="status">Checking private school overview…</p>:
        <div className="mt-2 flex flex-wrap items-center gap-3"><p className="text-sm text-[var(--ksi-muted)]">Overview unavailable. Your ordinary dashboard is unchanged.</p><button type="button" className={buttonStyle} onClick={()=>void load()}>Retry overview</button></div>}
    </section>;
  }
  const owner=summary.authority==="custodian";
  const learnerHref=owner?"/setup/learner-access":undefined;
  const familyHref=owner?"/setup/family-access":undefined;
  const staffHref=owner?"/setup/staff-access":undefined;
  const actions=[
    {label:"Learners without an active class",value:summary.learnersWithoutClass,href:learnerHref},
    {label:"Learners without a linked parent",value:summary.learnersWithoutParent,href:familyHref},
    {label:"Learners without an activated parent login",value:summary.learnersWithoutActivatedParent,href:familyHref},
    {label:"Learners without a ready login",value:summary.learnersWithoutReadyLogin,href:learnerHref},
    {label:"Learners without valid recorded subject selection",value:summary.learnersWithoutExplicitSubjects,href:"/setup/teaching-map"},
    {label:"Teachers without an active assignment",value:summary.teachersWithoutAssignment,href:"/setup/teaching-map"},
    {label:"Active directory parents without a learner link",value:Math.max(0,summary.activeDirectoryParents-summary.linkedParents),href:familyHref},
    {label:"Linked parents without contact details",value:Math.max(0,summary.linkedParents-summary.contactsRecorded),href:familyHref},
    {label:"Assessment results waiting for review",value:summary.pendingResultReview,href:"/assessment/class-results"},
  ];
  return <section className="ksi-surface mt-5 min-w-0 p-4 text-[var(--ksi-ink)] sm:p-6" aria-label={owner?"Custodian overview":"School Guardian overview"}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-bold tracking-wide text-[var(--ksi-accent)]">PRIVATE SCHOOL ACADEMIC OVERSIGHT</p>
        <h2 className="mt-1 text-xl font-semibold sm:text-2xl">{owner?"Custodian Overview":"School Guardian Overview"}</h2>
        <p className="mt-1 text-sm leading-6 text-[var(--ksi-muted)]">School-wide records for this school only. {owner?"You control Guardian access.":"Explicitly authorised by the School Custodian."}</p>
      </div>
      <button type="button" onClick={()=>void load()} className={buttonStyle}>Refresh overview</button>
    </div>
    <div className="mt-4 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 sm:gap-3">
      <Tile label="Active learners" value={summary.learners} detail={summary.activeLearnerLogins+" ready logins · "+summary.temporaryLearnerLogins+" temporary"} href={learnerHref}/>
      <Tile label="Active parent directory" value={summary.activeDirectoryParents} detail="Registered active school contacts" href={familyHref}/>
      <Tile label="Linked parent contacts" value={summary.linkedParents} detail={summary.contactsRecorded+" with recorded contact details"} href={familyHref}/>
      <Tile label="Activated parent accounts" value={summary.activatedParents} detail="Active linked family account, not current sign-in" href={familyHref}/>
      <Tile label="Active teachers" value={summary.activeTeachers} detail={summary.teachingStaff+" staff assigned to teach"} href={staffHref}/>
      <Tile label="Active classes" value={summary.activeClasses} detail={summary.teachingAssignments+" active teaching assignments"} href="/setup/teaching-map"/>
      <Tile label="Active subjects" value={summary.activeSubjects} detail="Current school subject directory" href="/setup/teaching-map"/>
      <Tile label="Saved assessments" value={summary.assessments} detail={summary.validatedAssessments+" validated · excludes archived"} href="/assessment"/>
      <Tile label="Assigned CBTs" value={summary.assignedCbts} detail={summary.openCbts+" open · "+summary.scheduledCbts+" scheduled"} href="/assessment/cbt"/>
      <Tile label="Published assessment results" value={summary.publishedAssessmentResults} detail="Latest recorded publication status" href="/assessment/class-results"/>
      <Tile label="Published learner reports" value={summary.publishedLearnerReports} detail="Non-withdrawn reports for active learners, all terms" href="/assessment/class-results"/>
    </div>
    <p className="mt-3 text-xs leading-5 text-[var(--ksi-muted)]">Contact details are recorded by the school; this is not proof of external phone/email verification. Assessment and report totals span recorded terms; these are not Second Term-only totals.</p>
    <div className="mt-5 rounded-xl border border-[var(--ksi-line)] p-3 sm:p-4">
      <h3 className="font-bold">Needs attention</h3>
      <p className="mt-1 text-xs text-[var(--ksi-muted)]">Counts may overlap. Missing explicit subject selection is a review cue, not proof that learning access is blocked.{owner?"":" Ask your authorised school administrator to correct family or login records."}</p>
      <ul className="mt-2 grid gap-1 sm:grid-cols-2">
        {actions.map(a=><li key={a.label} className="min-w-0 text-sm"><div className="flex min-w-0 items-center gap-2 py-1.5">
          <span className="min-w-8 shrink-0 text-center font-bold tabular-nums">{a.value}</span>
          {a.href?<Link href={a.href} className="min-w-0 text-[var(--ksi-accent)] underline decoration-1 underline-offset-2">{a.label} →</Link>:<span className="min-w-0 [overflow-wrap:anywhere]">{a.label}</span>}
        </div></li>)}
      </ul>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--ksi-line)] p-3 sm:p-4">
      <div className="min-w-0 flex-1"><h3 className="font-bold">School finance & operations</h3><p className="mt-1 text-xs text-[var(--ksi-muted)]">KHP-OS is the source of fees, payments and finance. Its own permissions apply; KSI shows no finance amounts here.</p></div>
      <a href="https://www.kshc.name.ng/khpos" target="_blank" rel="noopener noreferrer" className={buttonStyle}>Open KHP-OS ↗</a>
    </div>
    {owner?<div className="mt-4 rounded-xl border border-[var(--ksi-line)] p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="font-bold">School Guardian access</h3><p className="mt-1 text-xs text-[var(--ksi-muted)]">Only the Custodian can designate an existing active school leader. Ordinary leaders and administrators do not get this overview automatically.</p></div>
        <button type="button" disabled={candidateBusy} className={buttonStyle} onClick={()=>{if(candidates){setCandidates(null);setCandidateError(null);}else void viewCandidates();}}>{candidates?"Close access management":candidateBusy?"Checking…":"Manage Guardian access"}</button>
      </div>
      {candidateError?<p role="alert" className="mt-2 text-sm text-[var(--ksi-muted)]">{candidateError}</p>:null}
      {candidates && <ul className="mt-3 space-y-2">{candidates.length===0?<li className="text-sm text-[var(--ksi-muted)]">No eligible active school leaders. Create or restore a leader through Staff Access first.</li>:candidates.map(candidate=><li key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--ksi-line)] p-3"><div className="min-w-0"><p className="break-words text-sm font-semibold">{candidate.name}</p><p className="text-xs text-[var(--ksi-muted)]">{candidate.designated?"School Guardian · overview authorised":"School leader · no overview access"}</p></div><button type="button" className={buttonStyle} disabled={candidateBusy} onClick={()=>void changeCandidate(candidate)}>{candidate.designated?"Remove access":"Designate Guardian"}</button></li>)}</ul>}
    </div>:null}
  </section>;
}
