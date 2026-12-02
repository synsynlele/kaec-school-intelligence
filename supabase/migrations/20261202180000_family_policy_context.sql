-- Only signed-in active family accounts can derive a policy delivery context.
-- The bridge derives all identities and school/learner links from the database.
create function public.get_my_family_policy_context(viewer text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  result jsonb;
  learner public.students;
begin
  if viewer='parent' then
    select jsonb_build_object('workspace',p.workspace_id,'viewer','parent','actor',p.id,'learners',coalesce((
      select jsonb_agg(jsonb_build_object('id',s.id,'school',k.school_id,'learner',k.khpos_learner_id) order by s.id)
      from private.learning_parent_links l
      join public.students s on s.id=l.learner_id and s.workspace_id=p.workspace_id and s.active
      left join private.khpos_imported_learners k on k.student_id=s.id and k.workspace_id=s.workspace_id
      where l.parent_id=p.id
    ),'[]'::jsonb)) into result
    from private.learning_parent_accounts p
    join public.workspaces w on w.id=p.workspace_id and w.workspace_type='school' and w.access_status='active'
    join auth.sessions se on se.id::text=auth.jwt()->>'session_id' and se.user_id=p.id and se.created_at>p.activated_at
    where p.id=auth.uid() and p.activated_at is not null and p.revoked_at is null;
    return result;
  elsif viewer='learner' then
    learner:=private.learning_cbt_student();
    if learner.id is null or not exists(select 1 from auth.sessions se where se.id::text=auth.jwt()->>'session_id' and se.user_id=auth.uid()) then
      return null;
    end if;
    select jsonb_build_object('workspace',learner.workspace_id,'viewer','learner','actor',auth.uid(),'learners',
      jsonb_build_array(jsonb_build_object('id',learner.id,'school',k.school_id,'learner',k.khpos_learner_id))) into result
    from (select 1) q left join private.khpos_imported_learners k on k.student_id=learner.id and k.workspace_id=learner.workspace_id;
    return result;
  end if;
  return null;
end $$;
revoke all on function public.get_my_family_policy_context(text) from public,anon;
grant execute on function public.get_my_family_policy_context(text) to authenticated;
