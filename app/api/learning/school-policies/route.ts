import {createClient} from "@supabase/supabase-js";
import {getSupabasePublicEnv} from "@/lib/env";

const headers={"Cache-Control":"private, no-store"};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function run(request:Request,write:boolean){
 const authorization=request.headers.get("authorization");
 if(!authorization?.startsWith("Bearer "))return Response.json(null,{status:401,headers});
 let viewer:unknown=new URL(request.url).searchParams.get("viewer");
 let ackVersion:unknown;
 if(write){
  const raw=await request.text();
  if(raw.length>4096)return Response.json(null,{status:413,headers});
  let body:unknown;
  try{body=JSON.parse(raw);}catch{return Response.json(null,{status:400,headers});}
  if(!body||typeof body!=="object"||Array.isArray(body))return Response.json(null,{status:400,headers});
  const input=body as {viewer?:unknown;versionId?:unknown};
  viewer=input.viewer;ackVersion=input.versionId;
  if(typeof ackVersion!=="string"||!uuid.test(ackVersion))return Response.json(null,{status:400,headers});
 }
 if(viewer!=="parent"&&viewer!=="learner")return Response.json(null,{status:400,headers});
 try{
  const {url,publishableKey}=getSupabasePublicEnv(),db=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:authorization}}});
  // Never accept school, actor or learner relationship from browser input.
  const {data,error}=await db.rpc("get_my_family_policy_context",{viewer});
  if(error)return Response.json(null,{status:503,headers});
  if(!data)return Response.json(null,{status:403,headers});
  const endpoint=new URL("/api/khpos/ops/family-policies",process.env.KHPOS_ROSTER_ORIGIN||"https://www.kshc.name.ng"),key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
  if(!key||key.length<32||endpoint.protocol!=="https:")throw new Error();
  const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({...data,...(write?{ackVersion}:{})})});
  if(!response.ok)return Response.json(null,{status:response.status===403?403:503,headers});
  const result=await response.json();
  if(!Array.isArray(result?.policies))throw new Error();
  return Response.json({policies:result.policies},{headers});
 }catch{return Response.json(null,{status:503,headers});}
}
export async function GET(request:Request){return run(request,false);}
export async function POST(request:Request){return run(request,true);}
