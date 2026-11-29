create function public.get_my_parent_registry_context()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('workspace',p.workspace_id,'parentId',d.id,
 'remoteParents',coalesce((select jsonb_agg(jsonb_build_object('school',m.school_id,'parent',m.khpos_parent_id)) from private.family_khpos_links m where m.workspace_id=p.workspace_id and m.parent_id=d.id),'[]'::jsonb),
 'learners',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'school',k.school_id,'learner',k.khpos_learner_id)) from private.learning_parent_links l join public.students s on s.id=l.learner_id and s.workspace_id=p.workspace_id and s.active left join private.khpos_imported_learners k on k.student_id=s.id and k.workspace_id=s.workspace_id where l.parent_id=p.id),'[]'::jsonb))
 from private.learning_parent_accounts p join public.workspaces w on w.id=p.workspace_id and w.workspace_type='school' and w.access_status='active'
 join private.family_directory d on d.workspace_id=p.workspace_id and d.account_id=p.id and d.active
 where p.id=auth.uid() and p.activated_at is not null and p.revoked_at is null;
$$;
revoke all on function public.get_my_parent_registry_context() from public,anon;
grant execute on function public.get_my_parent_registry_context() to authenticated;
