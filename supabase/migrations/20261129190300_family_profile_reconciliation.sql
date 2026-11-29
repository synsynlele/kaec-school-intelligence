-- Store remote baselines to update unchanged profile fields safely, without reviving removed learner links.
alter table private.family_khpos_links add column source_snapshot jsonb, add column seen_learners uuid[] not null default '{}';
update private.family_khpos_links k set seen_learners=coalesce((select array_agg(l.learner_id) from private.family_directory_links l where l.parent_id=k.parent_id),'{}'::uuid[]);
create or replace function public.ksi_import_family_server(p_actor uuid,p_workspace uuid,p_school uuid,p_source jsonb,p_target uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare source_id uuid:=(p_source->>'id')::uuid; hinted uuid:=nullif(p_source->>'linkedParentId','')::uuid;
 pid uuid; local_parent private.family_directory; nm text:=btrim(coalesce(p_source->>'name',''));
 em text:=nullif(lower(btrim(p_source->>'email')),''); ph text:=nullif(regexp_replace(coalesce(p_source->>'phone',''),'[^0-9+]','','g'),'');
 alt text:=nullif(regexp_replace(coalesce(p_source->>'alternatePhone',''),'[^0-9+]','','g'),'');
 channel text:=p_source->>'preferredChannel'; item jsonb; mapped uuid; hint uuid; lid uuid; mapped_links jsonb:='[]'::jsonb; children uuid[]:='{}'; prior jsonb; seen uuid[]:='{}'; incoming jsonb;
begin
 perform public.ksi_family_sync_scope_server(p_actor,p_workspace,p_school,null);
 if source_id is null or length(nm) not between 1 and 120 or coalesce(length(em),0)>254 or coalesce(length(ph),0)>32 or coalesce(length(alt),0)>32
 or coalesce(channel,'') not in ('phone','whatsapp','email','in_person') or jsonb_typeof(p_source->'links') is distinct from 'array'
 or jsonb_array_length(p_source->'links') not between 1 and 50 then raise exception 'Parent requires at least one valid linked learner.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('family:'||p_workspace::text,0));
 for item in select value from jsonb_array_elements(p_source->'links') loop
 select m.student_id into mapped from private.khpos_imported_learners m where m.workspace_id=p_workspace and m.school_id=p_school and m.khpos_learner_id=(item->>'learnerId')::uuid;
 hint:=nullif(item->>'linkedLearnerId','')::uuid;
 if mapped is not null and hint is not null and mapped<>hint then raise exception 'Conflicting learner links. Review the learner roster.'; end if;
 lid:=coalesce(mapped,hint);
 if not exists(select 1 from public.students a where a.id=lid and a.workspace_id=p_workspace and a.active)
 or coalesce(item->>'relationship','') not in ('mother','father','guardian','other') then raise exception 'Sync every linked learner to KSI first.'; end if;
 children:=array_append(children,lid);
 mapped_links:=mapped_links||jsonb_build_array(item||jsonb_build_object('learnerId',lid));
 end loop;
 incoming:=jsonb_build_object('name',nm,'email',em,'phone',ph,'alternatePhone',alt,'preferredChannel',channel);
 select k.parent_id,k.source_snapshot,k.seen_learners into pid,prior,seen from private.family_khpos_links k where k.workspace_id=p_workspace and k.school_id=p_school and k.khpos_parent_id=source_id;
 if (pid is not null and hinted is not null and pid<>hinted) or (p_target is not null and coalesce(pid,hinted,p_target)<>p_target) then raise exception 'Conflicting parent links. Review the existing identity.'; end if;
 pid:=coalesce(pid,hinted,p_target); seen:=coalesce(seen,'{}'::uuid[]);
 if pid is not null then
 select * into local_parent from private.family_directory where id=pid and workspace_id=p_workspace and active for update;
 if not found then raise exception 'Existing parent is unavailable in this school.'; end if;
 if exists(select 1 from private.family_khpos_links k where k.workspace_id=p_workspace and k.school_id=p_school and k.parent_id=pid and k.khpos_parent_id<>source_id)
 then raise exception 'This parent is already linked to another source identity.'; end if;

 -- A remote change may update an unchanged local field; independent edits remain local.
 if prior is not null and (
 (nm is distinct from prior->>'name' and local_parent.display_name is distinct from prior->>'name' and local_parent.display_name is distinct from nm)
 or (em is not null and em is distinct from prior->>'email' and local_parent.email is not null and local_parent.email is distinct from prior->>'email' and local_parent.email is distinct from em)
 or (ph is not null and ph is distinct from prior->>'phone' and local_parent.phone is not null and local_parent.phone is distinct from prior->>'phone' and local_parent.phone is distinct from ph)
 or (alt is not null and alt is distinct from prior->>'alternatePhone' and local_parent.alternate_phone is not null and local_parent.alternate_phone is distinct from prior->>'alternatePhone' and local_parent.alternate_phone is distinct from alt)
 or (channel is distinct from prior->>'preferredChannel' and local_parent.preferred_channel is distinct from prior->>'preferredChannel' and local_parent.preferred_channel is distinct from channel)) then
 raise exception 'Both platforms changed this parent. Review the profile before syncing.'; end if;
 if exists(select 1 from unnest(seen) s(id) where s.id=any(children) and not exists(select 1 from private.family_directory_links l where l.parent_id=pid and l.learner_id=s.id)) then
 raise exception 'A previously linked learner was removed locally. Review before restoring this relationship.'; end if;
 update private.family_directory set
 display_name=case when prior is not null and display_name is not distinct from prior->>'name' then nm else display_name end,
 email=case when em is not null and (email is null or prior is not null and email is not distinct from prior->>'email') then em else email end,
 phone=case when ph is not null and (phone is null or prior is not null and phone is not distinct from prior->>'phone') then ph else phone end,
 alternate_phone=case when alt is not null and (alternate_phone is null or prior is not null and alternate_phone is not distinct from prior->>'alternatePhone') then alt else alternate_phone end,
 preferred_channel=case when prior is not null and preferred_channel is not distinct from prior->>'preferredChannel' then channel else preferred_channel end,
 updated_at=now() where id=pid;
 update private.learning_parent_accounts a set display_name=d.display_name from private.family_directory d where d.id=pid and d.workspace_id=p_workspace and d.account_id=a.id and a.display_name is distinct from d.display_name;

 else
 if exists(select 1 from private.family_directory p where p.workspace_id=p_workspace and (
 (em is not null and p.email=em) or (ph is not null and p.phone=ph) or
 (lower(p.display_name)=lower(nm) and exists(select 1 from private.family_directory_links l where l.parent_id=p.id and l.learner_id=any(children)))))
 then raise exception 'Possible duplicate. Select the existing parent after review.'; end if;
 insert into private.family_directory(workspace_id,display_name,email,phone,alternate_phone,preferred_channel)
 values(p_workspace,nm,em,ph,alt,channel) returning id into pid;
 end if;
 insert into private.family_khpos_links(workspace_id,school_id,khpos_parent_id,parent_id) values(p_workspace,p_school,source_id,pid)
 on conflict(workspace_id,school_id,khpos_parent_id) do nothing;
 update private.family_khpos_links set source_snapshot=incoming,seen_learners=array(select distinct x from unnest(seen||children) x) where workspace_id=p_workspace and school_id=p_school and khpos_parent_id=source_id;
 for item in select value from jsonb_array_elements(mapped_links) loop
 insert into private.family_directory_links(workspace_id,parent_id,learner_id,relationship,primary_contact,emergency_contact)
 values(p_workspace,pid,(item->>'learnerId')::uuid,item->>'relationship',coalesce((item->>'primaryContact')::boolean,false),coalesce((item->>'emergencyContact')::boolean,false))
 on conflict(parent_id,learner_id) do nothing;
 end loop;
 -- Importing directory relationships never creates or changes portal access.
 return pid;
end $$;
revoke all on function public.ksi_import_family_server(uuid,uuid,uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.ksi_import_family_server(uuid,uuid,uuid,jsonb,uuid) to service_role;
