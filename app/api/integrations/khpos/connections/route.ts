import {createClient} from "@supabase/supabase-js";
import {getSupabasePublicEnv} from "@/lib/env";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export async function GET(request:Request){
 try{
  const workspace=new URL(request.url).searchParams.get("workspace");
  if(!workspace||!uuid.test(workspace))return json({error:"Choose a valid KSI school."},400);
  const authorization=request.headers.get("authorization")??"";
  if(!authorization.startsWith("Bearer "))return json({error:"Sign in to continue."},401);
  const {url,publishableKey}=getSupabasePublicEnv();
  const db=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
  const {data:{user},error:authError}=await db.auth.getUser(authorization.slice(7));
  if(authError||!user)return json({error:"Sign in again."},401);
  const [school,membership]=await Promise.all([
   db.from("workspaces").select("id,name").eq("id",workspace).eq("workspace_type","school").eq("access_status","active").maybeSingle(),
   db.from("workspace_members").select("role").eq("workspace_id",workspace).eq("user_id",user.id).eq("status","active").maybeSingle(),
  ]);
  if(school.error||membership.error||!school.data||!["owner","admin"].includes(membership.data?.role??""))return json({error:"Only an authorised school owner or admin can view connections."},403);
  const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
  if(!key||key.length<32)return json({error:"Connection lookup unavailable. You may still enter the school ID manually."},503);
  const endpoint=new URL("/api/khpos/integrations/ksi/connections",process.env.KHPOS_ROSTER_ORIGIN||"https://www.kshc.name.ng");
  if(endpoint.protocol!=="https:")return json({error:"Connection lookup unavailable."},503);
  const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({workspace})});
  if(!response.ok)return json({error:"Connection lookup unavailable. You may still enter the school ID manually."},503);
  const result=await response.json();
  if(!Array.isArray(result.schools)||result.schools.length>100||result.schools.some((s:unknown)=>!s||typeof s!=="object"||!("id" in s)||typeof s.id!=="string"||!uuid.test(s.id)||!("name" in s)||typeof s.name!=="string"))return json({error:"Invalid school connection response."},502);
  return json({workspace:school.data,schools:result.schools});
 }catch{return json({error:"Connection lookup unavailable. You may still enter the school ID manually."},503);}
}
