-- Stable pair-scoped identity links, only between verified existing active staff.
create table public.ksi_staff_identity_links (workspace_id uuid not null references public.workspaces(id),school_id uuid not null,
 remote_id uuid not null, local_id uuid not null, verified_email text not null,
 linked_at timestamptz not null default now(), primary key(workspace_id,school_id,remote_id),unique(workspace_id,school_id,local_id));
alter table public.ksi_staff_identity_links enable row level security;
revoke all on public.ksi_staff_identity_links from public,anon,authenticated,service_role;
create function public.ksi_staff_link_server(p_actor uuid,p_school uuid,p_workspace uuid,p_rows jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb; v_local_id uuid; v_remote_id uuid; em text; linked integer:=0; review integer:=0; 
begin
 perform public.ksi_family_sync_scope_server(p_actor,p_workspace,p_school,null);
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50 then raise exception 'Invalid staff page.'; end if;
 for item in select value from jsonb_array_elements(p_rows) loop
 begin
 v_remote_id:=(item->>'id')::uuid; em:=lower(btrim(item->>'email')); v_local_id:=null;
 select m.user_id into v_local_id from public.workspace_members m join auth.users u on u.id=m.user_id where m.workspace_id=p_workspace and m.status='active' and m.role in ('owner','admin','leader','teacher') and u.email_confirmed_at is not null and lower(u.email)=em;
 if v_local_id is null or v_remote_id is null then review:=review+1; continue; end if;
 insert into public.ksi_staff_identity_links(workspace_id,school_id,remote_id,local_id,verified_email) values(p_workspace,p_school,v_remote_id,v_local_id,em) on conflict(workspace_id,school_id,remote_id) do update set verified_email=excluded.verified_email where ksi_staff_identity_links.local_id=excluded.local_id;
 if found then linked:=linked+1; else review:=review+1; end if;
 exception when unique_violation or invalid_text_representation then review:=review+1;
 end;
 end loop;
 return jsonb_build_object('linked',linked,'review',review);
end $$;
revoke all on function public.ksi_staff_link_server(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ksi_staff_link_server(uuid,uuid,uuid,jsonb) to service_role;
