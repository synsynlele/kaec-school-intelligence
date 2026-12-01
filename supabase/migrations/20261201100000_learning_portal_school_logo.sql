-- Expose only the existing assigned school logo to the already authorized portal identity.
create or replace function public.get_my_learning_portal_identity(viewer text)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'schoolName', w.name,
    'schoolLogoUrl', w.logo_url,
    'learnerNames', coalesce((
      select jsonb_agg(s.display_name order by s.display_name, s.id)
      from private.learning_parent_links l
      join public.students s on s.id = l.learner_id and s.workspace_id = w.id and s.active
      where l.parent_id = p.id
    ), '[]'::jsonb)
  )
  from private.learning_parent_accounts p
  join public.workspaces w on w.id = p.workspace_id and w.workspace_type = 'school' and w.access_status = 'active'
  join auth.sessions session on session.id::text = auth.jwt()->>'session_id'
    and session.user_id = p.id and session.created_at > p.activated_at
  where viewer = 'parent' and p.id = auth.uid()
    and p.activated_at is not null and p.revoked_at is null

  union all

  select jsonb_build_object('schoolName', w.name, 'schoolLogoUrl', w.logo_url, 'learnerNames', jsonb_build_array(s.display_name))
  from private.learning_cbt_student() s
  join public.workspaces w on w.id = s.workspace_id
  where viewer = 'learner';
$$;

revoke all on function public.get_my_learning_portal_identity(text) from public, anon;
grant execute on function public.get_my_learning_portal_identity(text) to authenticated;
