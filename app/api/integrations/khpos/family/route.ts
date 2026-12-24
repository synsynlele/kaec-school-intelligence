import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
import type { ManualSyncReceipt } from "@/lib/integrations/manual-sync-receipt";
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
// Bind a deliberately previewed staff page without persisting emails/names.
function staffSelection(rows:{id:string;email:string}[]) {
 const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
 if(!key || key.length<32)throw new Error("Staff connection unavailable.");
 return createHmac("sha256",key).update(JSON.stringify(rows.map(row=>[row.id,row.email.trim().toLowerCase()]))).digest("hex");
}
const receiptFailure=(e:{code?:string})=>json({error:e.code==="42501"?"This import selection is not authorised.":e.code==="22023"?"The import selection changed. Review it again.":"Could not save the receipt. Retry safely."},e.code==="42501"?403:e.code==="22023"?409:503);
export async function POST(request:Request) {
 try {
  const raw=await request.text();
  if(raw.length>4096) return json({error:"Request too large."},413);
  const body=JSON.parse(raw);
  if(!valid(body?.school)||!valid(body?.workspace)||[body.after,body.parent,body.target,body.requestId].some(v=>v!=null&&!valid(v))) return json({error:"Choose a valid school or parent."},400);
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
  const receiptBase={p_actor:user.id,p_workspace:body.workspace,p_school:body.school};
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
   const manual=body.action==="staffLink"&&Boolean(body.requestId);
   if(manual&&(typeof body.selection!=="string"||!/^[a-f0-9]{64}$/.test(body.selection)))return json({error:"Preview the staff page again before linking it."},409);
   const requestedScope={after:body.after??null,selection:body.selection};
   const base={...receiptBase,p_kind:"staff",p_scope:requestedScope};
   if(manual){
    const {data:prior,error}=await db.rpc("ksi_manual_sync_receipt_server",{...base,p_run:body.requestId});
    if(error)return receiptFailure(error);
    if(prior?.complete)return json({linked:prior.synced,review:prior.review,receipt:prior});
   }
   const {rows}=await khpos(body.school,body.workspace,"staffExport",body.after??null);
   if(!Array.isArray(rows)||rows.length>50||rows.some(r=>!valid(r?.id)||typeof r.name!=="string"||typeof r.email!=="string"))return json({error:"Invalid staff response."},502);
   const selection=staffSelection(rows);
   if(body.action==="staffLink"){
    if(!manual){const {data,error}=await db.rpc("ksi_staff_link_server",{p_actor:user.id,p_school:body.school,p_workspace:body.workspace,p_rows:rows});return error?json({error:error.message},403):json(data);}
    if(body.selection!==selection)return json({error:"The staff page changed. Preview and review it again; nothing was linked."},409);
    const {data:started,error:startError}=await db.rpc("ksi_manual_sync_start_server",{...base,p_request:body.requestId});
    if(startError)return receiptFailure(startError);
    const run=started as ManualSyncReceipt;
    if(run.complete)return json({linked:run.synced,review:run.review,receipt:run});
    const {data,error}=await db.rpc("ksi_manual_sync_apply_server",{...base,p_run:run.runId,p_batch:0,p_cursor:requestedScope.after,p_rows:rows});
    return error?receiptFailure(error):json({linked:data.synced,review:data.review,receipt:data});
   }
   const {data:receipt,error}=await db.rpc("ksi_manual_sync_receipt_server",{...receiptBase,p_kind:"staff",p_scope:{after:body.after??null,selection}});
   if(error)return receiptFailure(error);
   return json({rows,after:rows.length===50?rows[49].id:null,selection,receipt});
  }
  if(body.action==="settings"){
   const {data,error}=await db.rpc("ksi_family_sync_scope_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_enabled:body.enabled??null});
   if(error) return json({error:error.message},400);
   return json({enabled:data});
  }
  const manual=body.action==="import"&&Boolean(body.requestId);
  const familyScope={parent:body.parent,target:body.target??null};
  const familyBase={...receiptBase,p_kind:"family",p_scope:familyScope};
  if(manual){
   const {data:prior,error}=await db.rpc("ksi_manual_sync_receipt_server",{...familyBase,p_run:body.requestId});
   if(error)return receiptFailure(error);
   if(prior?.complete)return json({synced:prior.review===0,receipt:prior});
  }
  const payload=await khpos(body.school,body.workspace,"export",body.action==="preview"?body.after:null,body.action==="import"?body.parent:null);
  const rows=payload.rows;
  if(!Array.isArray(rows)||rows.length>50||rows.some(r=>!valid(r?.id)||typeof r.name!=="string"||!Array.isArray(r.links)||r.links.length>50)) return json({error:"Invalid family response."},502);
  if(body.action==="preview"){
   const {data:receipts,error}=await db.rpc("ksi_manual_family_page_receipts_server",{...receiptBase,p_parents:rows.map((row:{id:string})=>row.id)});
   if(error)return receiptFailure(error);
   return json({rows,after:rows.length===50?rows[49].id:null,receipts});
  }
  if(rows.length!==1||rows[0].id!==body.parent) return json({error:"Source parent is unavailable."},404);
  if(!manual){
   const {error}=await db.rpc("ksi_import_family_server",{p_actor:user.id,p_workspace:body.workspace,p_school:body.school,p_source:rows[0],p_target:body.target??null});
   if(error) return json({error:error.message},error.code==="42501"?403:400);
   return json({synced:true});
  }
  const {data:started,error:startError}=await db.rpc("ksi_manual_sync_start_server",{...familyBase,p_request:body.requestId});
  if(startError)return receiptFailure(startError);
  const run=started as ManualSyncReceipt;
  if(run.complete)return json({synced:run.review===0,receipt:run});
  const {data,error}=await db.rpc("ksi_manual_sync_apply_server",{...familyBase,p_run:run.runId,p_batch:0,p_cursor:body.parent,p_rows:rows});
  return error?receiptFailure(error):json({synced:data.review===0,receipt:data});
 } catch(error){return json({error:error instanceof Error?error.message:"Family sync failed."},400);}
}
