-- Approved family exchange for the exact linked KHP-OS school.
create table private.family_shares (
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 school_id uuid not null,
 enabled boolean not null default false,
 primary key(workspace_id,school_id)
);
create table private.family_khpos_links (
 workspace_id uuid not null,
 school_id uuid not null,
 khpos_parent_id uuid not null,
 parent_id uuid not null,
 primary key(workspace_id,school_id,khpos_parent_id),
 unique(workspace_id,school_id,parent_id),
 foreign key(workspace_id,parent_id) references private.family_directory(workspace_id,id)
);
alter table private.family_shares enable row level security;
alter table private.family_khpos_links enable row level security;
revoke all on private.family_shares,private.family_khpos_links from public,anon,authenticated,service_role;

create function public.ksi_family_sync_scope_server(p_actor uuid,p_workspace uuid,p_school uuid,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
 where m.user_id=p_actor and m.workspace_id=p_workspace and m.status='active' and m.role in ('owner','admin')
 and w.workspace_type='school' and w.access_status='active') then
 raise exception 'School administrator access is required.' using errcode='42501'; end if;
 if p_enabled is not null then
 insert into private.family_shares(workspace_id,school_id,enabled) values(p_workspace,p_school,p_enabled)
 on conflict(workspace_id,school_id) do update set enabled=excluded.enabled;
 end if;
 return coalesce((select s.enabled from private.family_shares s where s.workspace_id=p_workspace and s.school_id=p_school),false);
end $$;
revoke all on function public.ksi_family_sync_scope_server(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ksi_family_sync_scope_server(uuid,uuid,uuid,boolean) to service_role;

create function public.ksi_export_family_server(p_workspace uuid,p_school uuid,p_after uuid,p_parent uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from private.family_shares s join public.workspaces w on w.id=s.workspace_id
 where s.workspace_id=p_workspace and s.school_id=p_school and s.enabled and w.workspace_type='school' and w.access_status='active')
 then raise exception 'Family sharing is not approved.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(rowdata) order by rowdata.id) from (
 select p.id,p.display_name as name,p.email,p.phone,p.alternate_phone as "alternatePhone",p.preferred_channel as "preferredChannel",
 k.khpos_parent_id as "linkedParentId",
 coalesce((select jsonb_agg(jsonb_build_object('learnerId',l.learner_id,'linkedLearnerId',m.khpos_learner_id,'relationship',l.relationship,
 'primaryContact',l.primary_contact,'emergencyContact',l.emergency_contact))
 from private.family_directory_links l join public.students a on a.id=l.learner_id and a.workspace_id=p_workspace and a.active
 left join private.khpos_imported_learners m on m.workspace_id=p_workspace and m.school_id=p_school and m.student_id=l.learner_id
 where l.workspace_id=p_workspace and l.parent_id=p.id),'[]'::jsonb) as links
 from private.family_directory p left join private.family_khpos_links k on k.workspace_id=p_workspace and k.school_id=p_school and k.parent_id=p.id
 where p.workspace_id=p_workspace and p.active and (p_after is null or p.id>p_after) and (p_parent is null or p.id=p_parent)
 order by p.id limit 50
 ) rowdata),'[]'::jsonb);
end $$;
revoke all on function public.ksi_export_family_server(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ksi_export_family_server(uuid,uuid,uuid,uuid) to service_role;

create function public.ksi_import_family_server(p_actor uuid,p_workspace uuid,p_school uuid,p_source jsonb,p_target uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare source_id uuid:=(p_source->>'id')::uuid; hinted uuid:=nullif(p_source->>'linkedParentId','')::uuid;
 pid uuid; local_parent private.family_directory; nm text:=btrim(coalesce(p_source->>'name',''));
 em text:=nullif(lower(btrim(p_source->>'email')),''); ph text:=nullif(regexp_replace(coalesce(p_source->>'phone',''),'[^0-9+]','','g'),'');
 alt text:=nullif(regexp_replace(coalesce(p_source->>'alternatePhone',''),'[^0-9+]','','g'),'');
 channel text:=p_source->>'preferredChannel'; item jsonb; mapped uuid; hint uuid; lid uuid; mapped_links jsonb:='[]'::jsonb; children uuid[]:='{}';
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
 select k.parent_id into pid from private.family_khpos_links k where k.workspace_id=p_workspace and k.school_id=p_school and k.khpos_parent_id=source_id;
 if (pid is not null and hinted is not null and pid<>hinted) or (p_target is not null and coalesce(pid,hinted,p_target)<>p_target) then raise exception 'Conflicting parent links. Review the existing identity.'; end if;
 pid:=coalesce(pid,hinted,p_target);
 if pid is not null then
 select * into local_parent from private.family_directory where id=pid and workspace_id=p_workspace and active for update;
 if not found then raise exception 'Existing parent is unavailable in this school.'; end if;
 if exists(select 1 from private.family_khpos_links k where k.workspace_id=p_workspace and k.school_id=p_school and k.parent_id=pid and k.khpos_parent_id<>source_id)
 then raise exception 'This parent is already linked to another source identity.'; end if;
 update private.family_directory set email=coalesce(email,em),phone=coalesce(phone,ph),alternate_phone=coalesce(alternate_phone,alt),updated_at=now() where id=pid;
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
