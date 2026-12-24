-- Match the existing approved-report and family-policy session gate.
-- A still-valid JWT from before parent password activation/reset (or a
-- destroyed/mismatched session) must not expose fee, attendance, registry,
-- school messages or feedback. No existing accounts or records are modified.
create function private.verified_parent_portal_session(p_account uuid,p_activated_at timestamptz)
returns boolean language sql stable security definer set search_path='' as $$
 select p_account=auth.uid() and p_activated_at is not null and exists(
   select 1 from auth.sessions se
   where se.id::text=auth.jwt()->>'session_id' and se.user_id=p_account
     and se.created_at>p_activated_at
 );
$$;
revoke all on function private.verified_parent_portal_session(uuid,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.get_my_learning_parent_status()
returns text language sql stable security definer set search_path='' as $$
  select case
    when p.revoked_at is not null or w.workspace_type<>'school' or w.access_status<>'active' then 'unavailable'
    when p.activated_at is not null then
      case when private.verified_parent_portal_session(p.id,p.activated_at) then 'active' else 'unavailable' end
    when p.expires_at>now() and exists(
      select 1 from auth.sessions se where se.id::text=auth.jwt()->>'session_id' and se.user_id=p.id
    ) then 'temporary'
    else 'unavailable' end
  from private.learning_parent_accounts p join public.workspaces w on w.id=p.workspace_id
  where p.id=auth.uid();
$$;

create or replace function public.get_my_parent_fee_links()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('workspace',p.workspace_id,'learners',coalesce((
    select jsonb_agg(jsonb_build_object('id',s.id,'name',s.display_name,'school',k.school_id,'learner',k.khpos_learner_id)
      order by s.display_name,s.id)
    from private.learning_parent_links l
    join public.students s on s.id=l.learner_id and s.workspace_id=p.workspace_id and s.active
    left join private.khpos_imported_learners k on k.student_id=s.id and k.workspace_id=s.workspace_id
    where l.parent_id=p.id
  ),'[]'::jsonb))
  from private.learning_parent_accounts p
  join public.workspaces w on w.id=p.workspace_id and w.access_status='active' and w.workspace_type='school'
  where p.id=auth.uid() and p.revoked_at is null
    and private.verified_parent_portal_session(p.id,p.activated_at);
$$;

create or replace function public.get_my_parent_registry_context()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('workspace',p.workspace_id,'parentId',d.id,
 'remoteParents',coalesce((select jsonb_agg(jsonb_build_object('school',m.school_id,'parent',m.khpos_parent_id)) from private.family_khpos_links m where m.workspace_id=p.workspace_id and m.parent_id=d.id),'[]'::jsonb),
 'learners',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'school',k.school_id,'learner',k.khpos_learner_id)) from private.learning_parent_links l join public.students s on s.id=l.learner_id and s.workspace_id=p.workspace_id and s.active left join private.khpos_imported_learners k on k.student_id=s.id and k.workspace_id=s.workspace_id where l.parent_id=p.id),'[]'::jsonb))
 from private.learning_parent_accounts p join public.workspaces w on w.id=p.workspace_id and w.workspace_type='school' and w.access_status='active'
 join private.family_directory d on d.workspace_id=p.workspace_id and d.account_id=p.id and d.active
 where p.id=auth.uid() and p.revoked_at is null
   and private.verified_parent_portal_session(p.id,p.activated_at);
$$;
revoke all on function public.get_my_learning_parent_status(),public.get_my_parent_fee_links(),public.get_my_parent_registry_context() from public,anon;
grant execute on function public.get_my_learning_parent_status(),public.get_my_parent_fee_links(),public.get_my_parent_registry_context() to authenticated;
