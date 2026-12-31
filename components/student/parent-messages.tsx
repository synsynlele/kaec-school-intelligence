"use client";

import { RecordPages } from "@/components/shared/record-pages";
import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import {useEffect,useState} from "react";
import {getBrowserSupabaseClient} from "@/lib/supabase/client";
type Message={id:string;kind:string;title:string;body:string;meetingAt:string|null;createdAt:string};
export function ParentMessages(){
 const [messages,setMessages]=useState<Message[]>([]);
 const [status,setStatus]=useState<"loading"|"ready"|"error">("loading");
 useEffect(()=>{
  const ctrl=new AbortController();
  void(async()=>{try{
   const session=(await getBrowserSupabaseClient().auth.getSession()).data.session;
   if(ctrl.signal.aborted)return;
   if(!session)throw new Error("Sign in to view school updates.");
   const response=await fetch("/api/learning/parent-messages",{headers:{Authorization:"Bearer "+session.access_token},signal:ctrl.signal});
   if(!response.ok)throw new Error();
   const result=await response.json();
   if(!ctrl.signal.aborted){setMessages(result.messages);setStatus("ready");}
  }catch{if(!ctrl.signal.aborted)setStatus("error");}})();
  return()=>ctrl.abort();
 },[]);
 return <section id="school-messages" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" aria-labelledby="school-messages-heading">
  <h2 id="school-messages-heading" className="text-lg font-semibold"><KsiFeatureIcon feature="messages" size="md" />School communications &amp; meetings</h2>
  {status==="loading"&&<p role="status" className="text-sm text-slate-600">Loading school updates…</p>}
  {status==="error"&&<p role="status" className="text-sm text-slate-600">Communications temporarily unavailable.</p>}
  {status==="ready"&&!messages.length&&<p className="text-sm text-slate-600">No announcements or meetings are available yet.</p>}
  {<RecordPages items={messages}  render={m=><article key={m.id} className="space-y-2 rounded-xl border border-slate-200 p-4">
   <h3 className="font-semibold break-words">{m.title}</h3>
   <p className="text-xs text-slate-600">{m.kind==="meeting"?"Parent meeting":"Announcement"} · {new Date(m.createdAt).toLocaleDateString("en-NG",{timeZone:"Africa/Lagos"})}</p>
   {m.meetingAt&&<p className="text-sm font-semibold">Meeting: {new Date(m.meetingAt).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</p>}
   <p className="whitespace-pre-wrap break-words text-sm leading-6">{m.body}</p>
  </article>} />}
 </section>;
}
