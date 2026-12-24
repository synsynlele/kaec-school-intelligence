import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicEnv } from "@/lib/env";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers={"Cache-Control":"private, no-store"};
export async function POST(request:Request){
 const authorization=request.headers.get("authorization")??"";
 const input=await request.json().catch(()=>null);
 if(!authorization.startsWith("Bearer "))return Response.json({error:"Sign in as a school administrator."},{status:401,headers});
 if(!input||typeof input.schoolId!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.schoolId)||!["parent","student"].includes(input.kind))return Response.json({error:"Choose a school and register."},{status:400,headers});
 const {url,publishableKey}=getSupabasePublicEnv();
 const staff=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
 const {data:{user},error:authError}=await staff.auth.getUser(authorization.slice(7));
 if(authError||!user)return Response.json({error:"Sign in again to open the register."},{status:401,headers});
 const key=process.env.KSI_SUPABASE_ADMIN_KEY?.trim();
 if(!key)return Response.json({error:"Assigned login register unavailable."},{status:503,headers});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await admin.rpc("get_school_assigned_logins",{school_id:input.schoolId,p_kind:input.kind,p_actor:user.id});
 if(error||!Array.isArray(data))return Response.json({error:"Assigned passwords could not be retrieved. Confirm school access and try again."},{status:403,headers});
 return Response.json({assigned:data},{headers});
}
