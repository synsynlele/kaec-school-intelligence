-- Explicit opt-in daily parent imports. Revoked actor or pairing blocks each page.
create table public.ksi_registry_jobs (
 id uuid primary key default gen_random_uuid(),workspace_id uuid not null references public.workspaces(id), school_id uuid not null,
 actor_id uuid not null references auth.users(id), enabled boolean not null default false,
 revision uuid not null default gen_random_uuid(), next_run timestamptz not null default now(),
 after_id uuid, last_run timestamptz, last_status text not null default 'Not run', review_count integer not null default 0,
 unique(workspace_id,school_id)
);
alter table public.ksi_registry_jobs enable row level security;
revoke all on public.ksi_registry_jobs from public,anon,authenticated;
grant select,update on public.ksi_registry_jobs to service_role;
create function public.ksi_registry_schedule_server(p_actor uuid,p_workspace uuid,p_school uuid,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$

begin
 perform public.ksi_family_sync_scope_server(p_actor,p_workspace,p_school,null);
 if p_enabled is not null then
 insert into public.ksi_registry_jobs(workspace_id,school_id,actor_id,enabled) values(p_workspace,p_school,p_actor,p_enabled)
 on conflict(workspace_id,school_id) do update set actor_id=excluded.actor_id,enabled=excluded.enabled,revision=gen_random_uuid(),next_run=now(),after_id=null,last_status=case when excluded.enabled then 'Scheduled' else 'Paused' end,review_count=0;
 end if;
 return coalesce((select jsonb_build_object('enabled',enabled,'lastRun',last_run,'status',last_status,'reviewCount',review_count) from public.ksi_registry_jobs where workspace_id=p_workspace and school_id=p_school),'{"enabled":false,"status":"Not scheduled","reviewCount":0}'::jsonb);
end $$;
revoke all on function public.ksi_registry_schedule_server(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ksi_registry_schedule_server(uuid,uuid,uuid,boolean) to service_role;
create function public.ksi_registry_run_page_server(p_job uuid,p_revision uuid,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.ksi_registry_jobs; item jsonb; n integer:=0; errors integer:=0;
begin
 select * into j from public.ksi_registry_jobs where id=p_job and revision=p_revision and enabled for update;
 if not found then raise exception 'Schedule cancelled or changed.' using errcode='42501'; end if;
 perform public.ksi_family_sync_scope_server(j.actor_id,j.workspace_id,j.school_id,null);
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50 then raise exception 'Invalid page.'; end if;
 for item in select value from jsonb_array_elements(p_rows) loop
 begin
 perform public.ksi_import_family_server(j.actor_id,j.workspace_id,j.school_id,item,null);
 n:=n+1;
 exception when others then errors:=errors+1;
 end;
 end loop;
 return jsonb_build_object('synced',n,'review',errors);
end $$;
revoke all on function public.ksi_registry_run_page_server(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ksi_registry_run_page_server(uuid,uuid,jsonb) to service_role;
