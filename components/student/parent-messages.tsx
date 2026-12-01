"use client";
import {useEffect,useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
type Message={id:string;kind:string;title:string;body:string;meetingAt:string|null;createdAt:string};
export function ParentMessages(){
 const [messages,setMessages]=useState<Message[]>([]),[error,setError]=useState(false);
 useEffect(()=>{const ctrl=new AbortController();void(async()=>{try{const session=(await getBrowserSupabaseClient().auth.getSession()).data.session;if(!session||ctrl.signal.aborted)return;const response=await fetch("/api/learning/parent-messages",{headers:{Authorization:"Bearer "+session.access_token},signal:ctrl.signal});if(!response.ok)throw new Error();const result=await response.json();if(!ctrl.signal.aborted)setMessages(result.messages);}catch{if(!ctrl.signal.aborted)setError(true);}})();return()=>ctrl.abort();},[]);
 if(!messages.length&&!error)return null;
 return <section id="school-messages" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="text-lg font-semibold">School communications & meetings</h2>{error&&<p className="text-sm">Communications temporarily unavailable.</p>}{messages.map(m=><article key={m.id} className="rounded-xl border border-slate-200 p-3"><h3 className="font-semibold break-words">{m.title}</h3><p className="text-xs text-slate-600">{m.kind==="meeting"?"Parent meeting":"Announcement"} · {new Date(m.createdAt).toLocaleDateString("en-NG",{timeZone:"Africa/Lagos"})}</p>{m.meetingAt&&<p className="text-sm font-semibold">Meeting: {new Date(m.meetingAt).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</p>}<p className="whitespace-pre-wrap break-words text-sm">{m.body}</p></article>)}</section>;
}
