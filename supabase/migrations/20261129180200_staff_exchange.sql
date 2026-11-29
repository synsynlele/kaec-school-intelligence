create table private.staff_shares(workspace_id uuid not null references public.workspaces(id),school_id uuid not null,enabled boolean not null default false,primary key(workspace_id,school_id));
alter table private.staff_shares enable row level security;
revoke all on private.staff_shares from public,anon,authenticated;
create function public.ksi_staff_share_server(p_actor uuid,p_workspace uuid,p_school uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.ksi_family_sync_scope_server(p_actor,p_workspace,p_school,null);
 if p_enabled is not null then
 insert into private.staff_shares values(p_workspace,p_school,p_enabled) on conflict(workspace_id,school_id) do update set enabled=excluded.enabled;
 end if;
 return coalesce((select enabled from private.staff_shares where workspace_id=p_workspace and school_id=p_school),false);
end $$;
create function public.ksi_staff_export_server(p_workspace uuid,p_school uuid,p_after uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from private.staff_shares s join public.workspaces w on w.id=s.workspace_id where s.workspace_id=p_workspace and s.school_id=p_school and s.enabled and w.access_status='active' and w.workspace_type='school') then raise exception 'Staff sharing is not approved.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from (
 select m.user_id as id,coalesce(nullif(btrim(p.display_name),''),u.email) as name,lower(u.email) as email
 from public.workspace_members m join auth.users u on u.id=m.user_id left join public.profiles p on p.id=m.user_id
 where m.workspace_id=p_workspace and m.status='active' and m.role in ('teacher','leader','admin','owner') and u.email_confirmed_at is not null and u.email is not null
 and (p_after is null or m.user_id>p_after) order by m.user_id limit 50) x),'[]'::jsonb);
end $$;
revoke all on function public.ksi_staff_share_server(uuid,uuid,uuid,boolean),public.ksi_staff_export_server(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ksi_staff_share_server(uuid,uuid,uuid,boolean),public.ksi_staff_export_server(uuid,uuid,uuid) to service_role;
