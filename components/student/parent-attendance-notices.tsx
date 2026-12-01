"use client";
import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import {useEffect,useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";

type Period="day"|"week"|"month"|"term";
type Status="present"|"late"|"absent"|"excused"|"pending"|"unrecorded";
type Day={day:string;status:Status};
type History={from:string;to:string;term:{name:string;session:string}|null;fallback:boolean;days:Day[]};
type Child={id:string;name:string;history:History|null};
type Report={today:string;anchor:string;learners:Child[]};
const labels:Record<Status,string>={present:"Present",late:"Late (recorded)",absent:"Absent",excused:"Excused absence",pending:"Awaiting confirmation",unrecorded:"Not yet recorded"};
const colors:Record<Status,string>={present:"text-emerald-800",late:"text-amber-800",absent:"text-red-800",excused:"text-sky-800",pending:"text-slate-600",unrecorded:"text-slate-500"};
const periodNames:Record<Period,string>={day:"Daily",week:"Weekly",month:"Monthly",term:"Termly"};
const formatter=new Intl.DateTimeFormat("en-NG",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
function dateLabel(day:string){return formatter.format(new Date(day+"T00:00:00Z"));}
function Metric({label,value}:{label:string;value:string|number}){
 return <div className="min-w-0 rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-600">{label}</p><p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{value}</p></div>;
}
export function ParentAttendanceNotices(){
 const [period,setPeriod]=useState<Period>("term");
 const [day,setDay]=useState("");
 const [childId,setChildId]=useState("");
 const [revision,setRevision]=useState(0);
 const [expanded,setExpanded]=useState(false);
 const query=JSON.stringify({period,day,revision});
 const [loaded,setLoaded]=useState<{query:string;data?:Report;error?:string}>();
 const current=loaded?.query===query?loaded:undefined;
 const report=current?.data;
 const learner=report?.learners.find(c=>c.id===childId)??report?.learners[0];
 const history=learner?.history;
 const days=history?.days??[];
 const attended=days.filter(d=>d.status==="present"||d.status==="late").length;
 const late=days.filter(d=>d.status==="late").length;
 const absent=days.filter(d=>d.status==="absent").length;
 const excused=days.filter(d=>d.status==="excused").length;
 const unrecorded=days.filter(d=>d.status==="unrecorded"||d.status==="pending").length;
 const recorded=attended+absent+excused;
 const rate=recorded?((attended/recorded)*100).toFixed(1)+"%":"—";
 const includesToday=Boolean(report&&history&&report.today>=history.from&&report.today<=history.to);
 const todayMark=report?days.find(d=>d.day===report.today):undefined;
 const todayWeekend=report?[0,6].includes(new Date(report.today+"T00:00:00Z").getUTCDay()):false;
 useEffect(()=>{
  const controller=new AbortController();
  void(async()=>{try{
   const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();
   if(controller.signal.aborted)return;
   if(!session)throw new Error("Sign in to view attendance.");
   const params=new URLSearchParams({period});
   if(day)params.set("day",day);
   const response=await fetch("/api/learning/parent-attendance-history?"+params,{headers:{Authorization:"Bearer "+session.access_token},cache:"no-store",signal:controller.signal});
   const body=await response.json();
   if(!response.ok)throw new Error(body.error||"Attendance history is temporarily unavailable.");
   if(!controller.signal.aborted)setLoaded({query,data:body});
  }catch(error){if(!controller.signal.aborted)setLoaded({query,error:error instanceof Error?error.message:"Attendance history is temporarily unavailable."});}})();
  return()=>controller.abort();
 },[query,period,day]);
 return <section id="attendance" aria-label="My child's attendance" className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
  <div className="flex flex-wrap items-start justify-between gap-2">
   <div><h2 className="text-lg font-semibold"><KsiFeatureIcon feature="attendance" size="md" />My Child&apos;s Attendance</h2><p className="mt-1 text-sm text-slate-600">Recorded by your school. Weekends and published school closures are excluded.</p></div>
   <button type="button" onClick={()=>setRevision(v=>v+1)} className="min-h-11 rounded-lg border px-3 text-sm font-semibold">Refresh</button>
  </div>
  <div className="flex flex-wrap gap-2" aria-label="Attendance period">
   {(["day","week","month","term"] as Period[]).map(p=><button type="button" key={p} aria-pressed={period===p} onClick={()=>{setPeriod(p);setExpanded(false);}} className={"min-h-11 rounded-lg border px-3 text-sm font-semibold "+(period===p?"border-emerald-900 bg-emerald-900 text-white":"bg-white text-slate-700")}>{periodNames[p]}</button>)}
  </div>
  <label className="block text-sm font-medium">{period==="term"?"Choose a date in the term":"Choose a date"}<input type="date" value={day||report?.anchor||""} max={report?.today} onChange={e=>{setDay(e.target.value);setExpanded(false);}} className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border p-2 text-base sm:max-w-xs"/></label>
  {!current&&<p role="status" className="text-sm text-slate-600">Loading attendance…</p>}
  {current?.error&&<p role="alert" className="text-sm text-slate-700">{current.error}</p>}
  {report&&report.learners.length===0&&<p className="text-sm text-slate-600">No active learners are linked to this parent account. Contact your school.</p>}
  {report&&report.learners.length>1&&<label className="block text-sm font-medium">Select child<select value={learner?.id??""} onChange={e=>{setChildId(e.target.value);setExpanded(false);}} className="mt-1 block min-h-11 w-full rounded-lg border p-2">{report.learners.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
  {learner&&<p className="break-words font-semibold text-slate-900">{learner.name}</p>}
  {learner&&!history&&<p className="text-sm text-slate-600">Attendance is not connected for this learner. Ask your school to enable family sharing and link the learner on KHP-OS.</p>}
  {history&&<>
   <div className="space-y-1">
    <p className="text-sm font-semibold">{history.term?history.term.name+" · "+history.term.session:history.fallback?"Last 30 days — no term configured for this date":periodNames[period]+" attendance"}</p>
    <p className="text-xs text-slate-600">{dateLabel(history.from)} – {dateLabel(history.to)}</p>
   </div>
   {includesToday&&<div className="rounded-xl border border-slate-200 p-3"><p className="text-xs font-semibold text-slate-600">Today&apos;s attendance</p><p className={"mt-1 font-semibold "+(todayMark?colors[todayMark.status]:"text-slate-600")}>{todayMark?labels[todayMark.status]:todayWeekend?"Weekend — no school day":"No scheduled attendance today"}</p></div>}
   <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
    <p className="text-xs font-semibold text-emerald-900">Attendance rate</p><p className="mt-1 text-3xl font-bold text-emerald-900 tabular-nums">{rate}</p>
    <p className="mt-1 text-xs text-emerald-950">{recorded?attended+" of "+recorded+" recorded days attended":"No confirmed attendance records for this period."}</p>
    {recorded>0&&<div className="mt-3 h-2 overflow-hidden rounded-full bg-emerald-200"><div className="h-full rounded-full bg-emerald-700" style={{width:((attended/recorded)*100)+"%"}}/></div>}
   </div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    <Metric label="Days attended" value={attended}/><Metric label="Days absent" value={absent}/><Metric label="Late (included in attended)" value={late}/><Metric label="Excused absences" value={excused}/><Metric label="Not confirmed / unrecorded" value={unrecorded}/>
   </div>
   <p className="text-xs leading-5 text-slate-600">Rate = attended days ÷ confirmed recorded days. Excused absences count as absence, late marks count as attendance, and unrecorded or pending days do not affect the rate. No arrival or departure times are shown.</p>
   <div className="space-y-2"><h3 className="font-semibold">Attendance history</h3>
    {days.length===0&&<p className="text-sm text-slate-600">No school days in this selection.</p>}
    <div className="divide-y rounded-xl border">{(expanded?days:days.slice(0,10)).map(d=><div key={d.day} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-sm"><span>{dateLabel(d.day)}</span><span className={"font-semibold "+colors[d.status]}>{labels[d.status]}</span></div>)}</div>
    {days.length>10&&<button type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold" onClick={()=>setExpanded(v=>!v)}>{expanded?"Show recent 10 days":"Show all "+days.length+" days"}</button>}
   </div>
  </>}
 </section>;
}
