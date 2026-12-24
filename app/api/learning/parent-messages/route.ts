import {createClient} from "@supabase/supabase-js";
import {getSupabasePublicEnv} from "@/lib/env";
export async function GET(request:Request){
 const headers={"Cache-Control":"private, no-store"},authorization=request.headers.get("authorization");
 if(!authorization?.startsWith("Bearer "))return Response.json(null,{status:401,headers});
 const {url,publishableKey}=getSupabasePublicEnv(),db=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
 const {data,error}=await db.rpc("get_my_parent_registry_context");
 if(error)return Response.json(null,{status:503,headers});
 if(!data)return Response.json(null,{status:403,headers});
 try{
 const endpoint=new URL("/api/khpos/ops/parent-messages",process.env.KHPOS_ROSTER_ORIGIN||"https://www.kshc.name.ng"),key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
 if(!key||key.length<32||endpoint.protocol!=="https:")throw new Error();
 const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(data)});
 if(!response.ok)throw new Error();return Response.json(await response.json(),{headers});
 }catch{return Response.json(null,{status:503,headers});}
}
