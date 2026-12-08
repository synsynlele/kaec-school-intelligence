import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const valid = (v: unknown): v is string => typeof v==="string" && uuid.test(v);
const json = (data: unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
function trusted(token:string) {
 const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
 const expected=Buffer.from("Bearer "+key), supplied=Buffer.from(token);
 return Boolean(key && key.length>=32 && expected.length===supplied.length && timingSafeEqual(expected,supplied));
}
async function khpos(school:string,workspace:string,action:string,after?:string|null,parent?:string|null) {
 const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
 if(!key || key.length<32) throw new Error("Family connection is unavailable.");
 const endpoint=new URL("/api/khpos/ops/family-sync/"+school,process.env.KHPOS_ROSTER_ORIGIN || "https://www.kshc.name.ng");
 if(endpoint.protocol!=="https:") throw new Error("HTTPS required.");
 const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
 headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({action,workspace,after,parent})});
 if(!response.ok) throw new Error(action==="pairCheck"?"Connect this exact school to KHP-OS first.":"Ask KHP-OS leadership to approve family sharing.");
 return response.json();
}
export async function POST(request:Request) {
 try {
  const raw=await request.text();
  if(raw.length>4096) return json({error:"Request too large."},413);
  const body=JSON.parse(raw);
  if(!valid(body?.school)||!valid(body?.workspace)||[body.after,body.parent,body.target].some(v=>v!=null&&!valid(v))) return json({error:"Choose a valid school or parent."},400);
  const token=request.headers.get("authorization")??"";
  const key=process.env.KSI_SUPABASE_ADMIN_KEY?.trim();
  if(!key) return json({error:"Family connection unavailable."},503);
  const {url,publishableKey}=getSupabasePublicEnv();
  const auth={persistSession:false,autoRefreshToken:false};
  const db=createClient(url,key,{auth});
  if(body.action==="export" || body.action==="staffExport"){
   if(!trusted(token)) return json({error:"Family connection unavailable."},403);
   await khpos(body.school,body.workspace,"pairCheck");
   if(body.action==="staffExport"){
    const {data,error}=await db.rpc("ksi_staff_export_server",{p_workspace:body.workspace,p_school:body.school,p_after:body.after??null});
    return error?json({error:"Staff sharing is unavailable."},403):json({rows:data});
   }
   const {data,error}=await db.rpc("ksi_export_family_server",{p_workspace:body.workspace,p_school:body.school,p_after:body.after??null,p_parent:body.parent??null});
   if(error) return json({error:"Family sharing is unavailable."},error.code==="42501"?403:503);
   return json({rows:data});
  }
  if(!token.startsWith("Bearer ")) return json({error:"Sign in to manage families."},401);
  if(!["settings","preview","import","staffSettings","staffPreview","staffLink","schedule"].includes(body.action)|| (body.enabled!==undefined && typeof body.enabled!=="boolean") || (body.action==="import"&&!valid(body.parent))) return json({error:"Invalid family action."},400);
  const staff=createClient(url,publishableKey,{auth,global:{headers:{Authorization:token}}});
  const {data:{user},error:userError}=await staff.auth.getUser(token.slice(7));
  if(userError||!user) return json({error:"Sign in to manage families."},401);
  const allowed=await db.rpc("ksi_family_sync_scope_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_enabled:null});
  if(allowed.error) return json({error:allowed.error.message},403);
  await khpos(body.school,body.workspace,"pairCheck");
  if(body.action==="schedule"){
   if(body.enabled===true)return json({error:"Automatic sync is disabled. Sync selected records instead."},400);
   const {data,error}=await db.rpc("ksi_registry_schedule_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_enabled:body.enabled??null});
   return error?json({error:error.message},403):json(data);
  }
  if(body.action==="staffSettings"){
   const {data,error}=await db.rpc("ksi_staff_share_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_enabled:body.enabled??null});
   return error?json({error:error.message},403):json({enabled:data});
  }
  if(body.action==="staffPreview"||body.action==="staffLink"){
   const {rows}=await khpos(body.school,body.workspace,"staffExport",body.after??null);
   if(!Array.isArray(rows)||rows.length>50||rows.some(r=>!valid(r?.id)||typeof r.name!=="string"||typeof r.email!=="string"))return json({error:"Invalid staff response."},502);
   if(body.action==="staffLink"){const {data,error}=await db.rpc("ksi_staff_link_server",{p_actor:user.id,p_school:body.school,p_workspace:body.workspace,p_rows:rows});return error?json({error:error.message},403):json(data);}
   return json({rows,after:rows.length===50?rows[49].id:null});
  }
  if(body.action==="settings"){
   const {data,error}=await db.rpc("ksi_family_sync_scope_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_enabled:body.enabled??null});
   if(error) return json({error:error.message},400);
   return json({enabled:data});
  }
  const payload=await khpos(body.school,body.workspace,"export",body.action==="preview"?body.after:null,body.action==="import"?body.parent:null);
  const rows=payload.rows;
  if(!Array.isArray(rows)||rows.length>50||rows.some(r=>!valid(r?.id)||typeof r.name!=="string"||!Array.isArray(r.links)||r.links.length>50)) return json({error:"Invalid family response."},502);
  if(body.action==="preview") return json({rows,after:rows.length===50?rows[49].id:null});
  if(rows.length!==1||rows[0].id!==body.parent) return json({error:"Source parent is unavailable."},404);
  const {error}=await db.rpc("ksi_import_family_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_source:rows[0],p_target:body.target??null});
  if(error) return json({error:error.message},error.code==="42501"?403:400);
  return json({synced:true});
 } catch(error){return json({error:error instanceof Error?error.message:"Family sync failed."},400);}
}
