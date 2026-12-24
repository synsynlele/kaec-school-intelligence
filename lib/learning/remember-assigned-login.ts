import type { SupabaseClient } from "@supabase/supabase-js";
// A created account remains valid if the optional register could not be saved.
// Never log the secret, response body, or database error.
export async function rememberAssignedLogin(client:SupabaseClient,schoolId:string,kind:"parent"|"student",accountId:string,password:string):Promise<boolean>{
 try{
  const {data,error}=await client.rpc("remember_school_assigned_login",{school_id:schoolId,p_kind:kind,p_account:accountId,temporary_password:password});
  return !error&&data===true;
 }catch{return false;}
}
