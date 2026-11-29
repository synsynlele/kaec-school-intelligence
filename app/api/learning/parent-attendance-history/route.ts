import {createClient} from "@supabase/supabase-js";
import {getSupabasePublicEnv} from "@/lib/env";
export const runtime="nodejs";
export const dynamic="force-dynamic";
type Link={id:string;name:string;school:string|null;learner:string|null};
type Status="present"|"late"|"absent"|"excused"|"pending"|"unrecorded";
type History={id:string;from:string;to:string;term:{name:string;session:string}|null;fallback:boolean;days:{day:string;status:Status}[]};
const statuses=new Set(["present","late","absent","excused","pending","unrecorded"]);
const iso=(v:unknown):v is string=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v);
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(request:Request){
 const authorization=request.headers.get("authorization");
 if(!authorization?.startsWith("Bearer "))return json({error:"Sign in to view attendance."},401);
 const params=new URL(request.url).searchParams;
 const period=params.get("period")??"term",day=params.get("day");
 if(!["day","week","month","term"].includes(period)||(day!==null&&!iso(day)))return json({error:"Choose a valid attendance range."},400);
 const {url,publishableKey}=getSupabasePublicEnv();
 const db=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
 const {data,error}=await db.rpc("get_my_parent_fee_links");
 if(error||!data)return json({error:"Attendance access unavailable."},error?503:403);
 const links=data.learners as Link[];
 if(!Array.isArray(links)||links.length>30)return json({error:"Attendance links unavailable."},503);
 const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
 if(!links.length)return json({today,anchor:day??today,learners:[]});
 try{
  const endpoint=new URL("/api/khpos/ops/parent-attendance-history",process.env.KHPOS_ROSTER_ORIGIN||"https://www.kshc.name.ng");
  const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
  if(!key||key.length<32||endpoint.protocol!=="https:")throw new Error();
  const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({workspace:data.workspace,learners:links.map(({id,school,learner})=>({id,school,learner})),period,day})});
  if(!response.ok)return json({error:response.status===400?"Choose a date within the last two years.":"Attendance history is temporarily unavailable."},response.status===400?400:503);
  const payload=await response.json();
  if(!iso(payload.today)||!iso(payload.anchor)||!Array.isArray(payload.learners)||payload.learners.length>30)throw new Error();
  const histories=new Map<string,History>();
  for(const r of payload.learners as History[]){
   if(!r||typeof r.id!=="string"||!iso(r.from)||!iso(r.to)||!Array.isArray(r.days)||r.days.length>366||r.days.some(d=>!iso(d.day)||!statuses.has(d.status)||d.day<r.from||d.day>r.to||[0,6].includes(new Date(d.day+"T00:00:00Z").getUTCDay())))throw new Error();
   histories.set(r.id,{id:r.id,from:r.from,to:r.to,term:r.term&&typeof r.term.name==="string"&&typeof r.term.session==="string"?{name:r.term.name,session:r.term.session}:null,fallback:r.fallback===true,days:r.days.map(d=>({day:d.day,status:d.status}))});
  }
  return json({today:payload.today,anchor:payload.anchor,learners:links.map(l=>({id:l.id,name:l.name,history:histories.get(l.id)??null}))});
 }catch{return json({error:"Attendance history is temporarily unavailable."},503);}
}
