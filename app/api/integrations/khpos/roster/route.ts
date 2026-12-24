import { rosterSchedule, fetchRosterPage } from "@/lib/integrations/roster-schedule";
import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
import { normaliseSyncSession, type ManualSyncReceipt } from "@/lib/integrations/manual-sync-receipt";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const auth = { persistSession: false, autoRefreshToken: false };

function json(data: unknown, status = 200) {
  return Response.json(data,{ status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length>4096) return json({error:"This roster request is too large."},413);
  const input = await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null);
  if (typeof input?.workspace!=="string" || !uuid.test(input.workspace)) return json({error:"Choose a school workspace."},400);
  const token = request.headers.get("authorization") ?? "";
  const { url,publishableKey } = getSupabasePublicEnv();
  if (input.action==="export") {
    const key = process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
    const adminKey = process.env.KSI_SUPABASE_ADMIN_KEY?.trim();
    const expected = Buffer.from("Bearer "+key);
    const supplied = Buffer.from(token);
    if (!key || key.length<32 || !adminKey || supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) {
      return json({error:"Roster connection unavailable."},403);
    }
    if ([input.classId,input.after].some(value=>value!=null && (typeof value!=="string" || !uuid.test(value)))) {
      return json({error:"Choose a valid class."},400);
    }
    const db = createClient(url,adminKey,{auth});
    const {data,error} = await db.rpc("export_khpos_roster",{p_workspace:input.workspace,p_class:input.classId??null,p_after:input.after??null});
    if (error) return json({error:error.code==="42501" ? "Ask your KSI school owner to enable roster sharing." : "Could not load the KSI roster."},error.code==="42501"?403:503);
    return json({rows:data});
  }

  if (["manualRosterReceipt","manualRosterStart","manualRosterPage"].includes(input.action)) {
    if (!token.startsWith("Bearer ")) return json({error:"Sign in to import learners."},401);
    const staff=createClient(url,publishableKey,{auth,global:{headers:{Authorization:token}}});
    const {data:{user},error:userError}=await staff.auth.getUser(token.slice(7));
    if(userError||!user) return json({error:"Sign in to import learners."},401);
    const session=normaliseSyncSession(input.session);
    if([input.school,input.campus,input.sourceClass,input.term,input.classId].some(value=>typeof value!=="string"||!uuid.test(value))||!session)
      return json({error:"Choose the exact school, campus, class and term."},400);
    const scope={campus:input.campus,sourceClass:input.sourceClass,term:input.term,classId:input.classId,session};
    const adminKey=process.env.KSI_SUPABASE_ADMIN_KEY?.trim();
    if(!adminKey) return json({error:"Manual import receipt service unavailable."},503);
    const db=createClient(url,adminKey,{auth});
    const base={p_actor:user.id,p_workspace:input.workspace,p_school:input.school,p_kind:"roster",p_scope:scope};
    const errorResponse=(e:{code?:string})=>json({error:e.code==="42501"?"School import access is not available.":e.code==="22023"?"Check the exact class, term and saved receipt.":"Could not save the import receipt. Retry safely."},e.code==="42501"?403:e.code==="22023"?409:503);
    if(input.action==="manualRosterStart"&&(typeof input.requestId!=="string"||!uuid.test(input.requestId)))return json({error:"Start a valid manual import."},400);
    if(input.action==="manualRosterPage"&&(typeof input.runId!=="string"||!uuid.test(input.runId)||!Number.isInteger(input.batch)||input.batch<0||input.batch>100000||
      (input.after!==null&&(typeof input.after!=="string"||!uuid.test(input.after)))))return json({error:"Use the saved import receipt cursor."},400);
    const requestedRun=input.action==="manualRosterPage"?input.runId:input.action==="manualRosterStart"?input.requestId:null;
    const {data:latest,error:readError}=await db.rpc("ksi_manual_sync_receipt_server",{...base,p_run:requestedRun});
    if(readError)return errorResponse(readError);
    if(input.action==="manualRosterReceipt") return json({receipt:latest});
    try {
      if(input.action==="manualRosterStart"){
        // Check the exact source choice and its session using KHP-OS's existing
        // signed campus sharing bridge before opening a new import.
        if(latest)return json({receipt:latest});
        const response=await fetchRosterPage({school:input.school,workspace:input.workspace});
        if(!response.ok)return json({error:"Check the exact paired school and campus sharing."},response.status===403?403:503);
        const {rows}=await response.json();
        if(!Array.isArray(rows)||!rows.some((choice:Record<string,unknown>)=>choice.id===scope.sourceClass&&choice.campus===scope.campus&&choice.term===scope.term&&normaliseSyncSession(choice.session)===scope.session))
          return json({error:"The source class or term changed. Load shared classes again."},409);
        const {data,error}=await db.rpc("ksi_manual_sync_start_server",{...base,p_request:input.requestId});
        return error?errorResponse(error):json({receipt:data});
      }
      const receipt=latest as ManualSyncReceipt|null;
      if(!receipt)return json({error:"The receipt does not match this school and selection."},403);
      const batch={...base,p_run:input.runId,p_batch:input.batch,p_cursor:input.after};
      if(input.batch<receipt.batches){
        const {data,error}=await db.rpc("ksi_manual_sync_apply_server",{...batch,p_rows:null,p_source_session:null});
        return error?errorResponse(error):json({receipt:data});
      }
      if(receipt.complete||input.batch!==receipt.batches||input.after!==receipt.after)return json({error:"Use the latest saved import receipt."},409);
      // Source rechecks the exact pairing, campus, class and term every page.
      const response=await fetchRosterPage({school:input.school,workspace:input.workspace,campus:scope.campus,classId:scope.sourceClass,term:scope.term,after:input.after});
      if(!response.ok)return json({error:"Could not read this shared class and term. The saved receipt can be resumed."},response.status===403?403:503);
      const {rows}=await response.json();
      if(!Array.isArray(rows?.learners)||rows.learners.length>50||normaliseSyncSession(rows.session)!==scope.session)
        return json({error:"Source class/session changed. No new batch imported."},409);
      const {data,error}=await db.rpc("ksi_manual_sync_apply_server",{...batch,p_rows:rows.learners,p_source_session:rows.session});
      return error?errorResponse(error):json({receipt:data});
    } catch {
      return json({error:"Manual sync interrupted. Check the saved receipt and resume."},503);
    }
  }

  if (input.action==="khposClasses" || input.action==="importKhpos" || input.action==="scheduleKhpos") {
    if (!token.startsWith("Bearer ")) return json({error:"Sign in to import learners."},401);
    const db=createClient(url,publishableKey,{auth,global:{headers:{Authorization:token}}});
    const {error:roleError}=await db.rpc("manage_khpos_roster_share",{p_workspace:input.workspace,p_enabled:null});
    if (roleError) return json({error:"Only a school Owner or Admin can import learners."},403);
    const importing=input.action==="importKhpos";
    const required=(importing || input.action==="scheduleKhpos")?[input.school,input.campus,input.sourceClass,input.term,input.classId]:[input.school];
    if(required.some(value=>typeof value!=="string" || !uuid.test(value)) ||
      (input.after!=null && (typeof input.after!=="string" || !uuid.test(input.after)))) {
      return json({error:"Check the school ID and select a class and term."},400);
    }
    if(input.action==="scheduleKhpos") {
      if(input.enabled===true) return json({error:"Automatic sync is disabled. Import manually."},400);
      if(input.enabled!==undefined && typeof input.enabled!=="boolean") return json({error:"Choose a valid schedule action."},400);
      const {data:{user}}=await db.auth.getUser(token.slice(7));
      if(!user) return json({error:"Sign in to manage the schedule."},401);
      try {
        const schedule=await rosterSchedule({school_id:input.school,campus_id:input.campus,
          workspace_id:input.workspace,source_class_id:input.sourceClass,
          destination_class_id:input.classId,term_id:input.term},user.id,input.enabled);
        return json({schedule});
      } catch {
        return json({error:"Could not manage the roster schedule."},503);
      }
    }
    const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
    if(!key || key.length<32) return json({error:"The KHP-OS roster connection is unavailable."},503);
    try {
      const response=await fetchRosterPage({school:input.school,workspace:input.workspace,
        ...(importing?{campus:input.campus,classId:input.sourceClass,term:input.term,after:input.after}:{})});
      if(!response.ok) return json({error:response.status===403
        ?"Check the school ID and enable campus sharing in KHP-OS."
        :"Could not load the KHP-OS roster."},response.status===403?403:503);
      const {rows}=await response.json();
      if(!importing) return json({classes:rows});
      if(!Array.isArray(rows?.learners) || rows.learners.length>50) throw new Error("Invalid roster");
      const {data,error}=await db.rpc("import_khpos_roster",{p_workspace:input.workspace,p_school:input.school,
        p_class:input.classId,p_session:rows.session,p_rows:rows.learners});
      if(error) return json({error:error.code==="22023" ? error.message : "Could not import the selected roster."},400);
      return json({results:data,after:rows.learners.length===50?rows.learners[49].id:null});
    } catch {
      return json({error:"Could not connect to KHP-OS. Try again."},503);
    }
  }

  if (input.action!=="settings" || (input.enabled!==undefined && typeof input.enabled!=="boolean")) return json({error:"Choose a valid roster action."},400);
  if (!token.startsWith("Bearer ")) return json({error:"Sign in to update roster sharing."},401);
  const db = createClient(url,publishableKey,{auth,global:{headers:{Authorization:token}}});
  const {data,error} = await db.rpc("manage_khpos_roster_share",{p_workspace:input.workspace,p_enabled:input.enabled??null});
  if (error) return json({error:"Only a school Owner or Admin can manage roster sharing."},403);
  return json({enabled:data});
}
