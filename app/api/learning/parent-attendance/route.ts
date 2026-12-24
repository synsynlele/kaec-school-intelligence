import { parentProofBody, verifiedParentBridgeScope } from "@/lib/integrations/verified-parent-bridge";
const headers = { "Cache-Control": "private, no-store" };
const marker = "parent-learner-v1";
const iso = (v:unknown):v is string => typeof v==="string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
export async function GET(request: Request) {
 const authorization=request.headers.get("authorization");
 if(!authorization?.startsWith("Bearer "))return Response.json(null,{status:401,headers});
 const scope=await verifiedParentBridgeScope(authorization);
 if(scope.status!==200)return Response.json(null,{status:scope.status,headers});
 const links=scope.proof.learners;
 if(!links.length)return Response.json(null,{status:404,headers});
 try{
  const endpoint=new URL("/api/khpos/ops/parent-attendance",process.env.KHPOS_ROSTER_ORIGIN||"https://www.kshc.name.ng");
  const key=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
  if(!key||key.length<32||endpoint.protocol!=="https:")throw new Error();
  const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+key,"Content-Type":"application/json","X-KHPOS-Attendance-Scope":marker},body:JSON.stringify(parentProofBody(scope.proof))});
  if(response.status===403||response.status===404)return Response.json(null,{status:404,headers});
  if(!response.ok||response.headers.get("X-KHPOS-Attendance-Scope")!==marker)throw new Error();
  const payload=await response.json();
  const names=new Map(links.map(l=>[l.id,l.name]));
  const notices=payload.notices as {id:string;day:string;status:string}[];
  if(!Array.isArray(notices)||notices.length>210||notices.some(n=>!n||!names.has(n.id)||n.status!=="absent"||!iso(n.day)))throw new Error();
  return Response.json({notices:notices.map(({id,day,status})=>({id,name:names.get(id),day,status}))},{headers});
 }catch{return Response.json(null,{status:503,headers});}
}
