import {createClient} from "@supabase/supabase-js";
import {getSupabasePublicEnv} from "@/lib/env";
export const runtime="nodejs";
const headers={"Cache-Control":"private, no-store"};
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export async function POST(request:Request){
 const authorization=request.headers.get("authorization")??"";
 if(!authorization.startsWith("Bearer "))return Response.json({error:"Sign in as school administrator."},{status:401,headers});
 const raw=await request.text();
 if(raw.length>150000)return Response.json({error:"Promotion selection too large."},{status:413,headers});
 const input=await Promise.resolve().then(()=>JSON.parse(raw)).catch(()=>null);
 if(!input||typeof input.schoolId!=="string"||!uuid.test(input.schoolId)||!["list","preview","apply"].includes(input.action))return Response.json({error:"Choose your school and promotion action."},{status:400,headers});
 if(input.action!=="list"&&(typeof input.sourceClass!=="string"||!uuid.test(input.sourceClass)))return Response.json({error:"Choose a source class."},{status:400,headers});
 if(input.action==="apply"&&(input.confirmed!==true||typeof input.requestId!=="string"||!uuid.test(input.requestId)||!Array.isArray(input.decisions)||input.decisions.length<1||input.decisions.length>500))return Response.json({error:"Review and confirm every learner."},{status:400,headers});
 const {url,publishableKey}=getSupabasePublicEnv();
 const staff=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
 const base={school_id:input.schoolId};
 const result=input.action==="list"?await staff.rpc("list_school_promotion_classes",base):input.action==="preview"?await staff.rpc("preview_school_promotion",{...base,source_class:input.sourceClass}):await staff.rpc("apply_school_promotion",{...base,source_class:input.sourceClass,request_id:input.requestId,p_decisions:input.decisions,confirmed:true});
 if(result.error)return Response.json({error:result.error.message},{status:/administrator access/.test(result.error.message)?403:400,headers});
 return Response.json({result:result.data},{headers});
}
