"use client";
import {useEffect,useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
type Notice={id:string;name:string;day:string;status:string};
export function ParentAttendanceNotices(){
 const [notices,setNotices]=useState<Notice[]>([]),[unavailable,setUnavailable]=useState(false);
 useEffect(()=>{const controller=new AbortController();void (async()=>{try{const {data:{session}}=await getBrowserSupabaseClient().auth.getSession();if(!session||controller.signal.aborted)return;const response=await fetch("/api/learning/parent-attendance",{headers:{Authorization:"Bearer "+session.access_token},signal:controller.signal});if(!response.ok)throw new Error();const data=await response.json();if(!controller.signal.aborted)setNotices(data.notices);}catch{if(!controller.signal.aborted)setUnavailable(true);}})();return()=>controller.abort();},[]);
 if(!notices.length&&!unavailable)return null;
 return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-semibold">Attendance notices</h2>{unavailable&&<p className="text-sm">Attendance notices are temporarily unavailable.</p>}{notices.map(n=><div key={n.id+":"+n.day} className="rounded-lg border border-amber-200 bg-amber-50 p-3"><p className="font-semibold">{n.name} · Recorded absent</p><p className="text-sm">{n.day} · Contact your school if you need to clarify the attendance record.</p></div>)}</section>;
}
