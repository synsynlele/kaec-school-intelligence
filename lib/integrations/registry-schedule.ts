import { timingSafeEqual } from "node:crypto";
import { rosterServiceClient } from "@/lib/integrations/roster-schedule";
type Job={id:string;school_id:string;workspace_id:string;actor_id:string;revision:string;next_run:string;after_id:string|null;review_count:number};
const table="ksi_registry_jobs";
export async function runRegistrySchedules(request:Request){
 const key=process.env.CRON_SECRET?.trim(), provided=Buffer.from(request.headers.get("authorization")??""), expected=Buffer.from("Bearer "+key);
 if(!key||provided.length!==expected.length||!timingSafeEqual(provided,expected))return {unauthorized:true};
 const bridge=process.env.KSI_ROSTER_BRIDGE_KEY?.trim();
 if(!bridge||bridge.length<32)return {unavailable:true};
 const db=rosterServiceClient(), deadline=Date.now()+40000, cutoff=new Date().toISOString();
 let attempted=0,failed=0;
 while(Date.now()<deadline){
 const {data,error}=await db.from(table).select("*").eq("enabled",true).lte("next_run",cutoff).order("next_run").order("id").limit(5);
 if(error)return {attempted,failed:failed+1};
 const jobs=(data??[]) as Job[];
 if(!jobs.length)break;
 await Promise.all(jobs.map(async j=>{
  const lease=new Date(Date.now()+120000).toISOString();
  const claimed=await db.from(table).update({next_run:lease}).eq("id",j.id).eq("revision",j.revision).eq("next_run",j.next_run).select("id").maybeSingle();
  if(claimed.error||!claimed.data)return;
  attempted++;
  let after=j.after_id, review=after?j.review_count:0,status="Completed";
  try {
   const endpoint=new URL("/api/khpos/ops/family-sync/"+j.school_id,process.env.KHPOS_ROSTER_ORIGIN||"https://schools.intelps.cloud");
   if(endpoint.protocol!=="https:")throw new Error("HTTPS required");
   do {
    const response=await fetch(endpoint,{method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+bridge,"Content-Type":"application/json"},body:JSON.stringify({action:"export",school:j.school_id,workspace:j.workspace_id,after})});
    if(!response.ok)throw new Error("Source sharing or pairing unavailable.");
    const {rows}=await response.json();
    if(!Array.isArray(rows)||rows.length>50||rows.some(row=>typeof row?.id!=="string"))throw new Error("Invalid registry page.");
    const {data:result,error}=await db.rpc("ksi_registry_run_page_server",{p_job:j.id,p_revision:j.revision,p_rows:rows});
    if(error)throw new Error("Registry permission or import failed.");
    review+=Number(result?.review??0);
    after=rows.length===50?rows[49].id:null;
   }while(after&&Date.now()<deadline-8000);
   status=after?"More records queued":review?"Completed with records needing review":"Completed";
  }catch{failed++;status="Sync unavailable. Check source sharing, pairing and permissions.";}
  await db.from(table).update({after_id:after,review_count:review,last_run:new Date().toISOString(),last_status:status,next_run:new Date(Date.now()+(after?3600000:20*3600000)).toISOString()}).eq("id",j.id).eq("revision",j.revision).eq("next_run",lease);
 }));
 }
 return {attempted,failed};
}
