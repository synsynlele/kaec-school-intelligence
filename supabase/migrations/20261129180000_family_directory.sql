-- Parent identities and family relationships are independent of portal credentials.
create table private.family_directory (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid unique references private.learning_parent_accounts(id) on delete set null,
  display_name text not null check(length(btrim(display_name)) between 1 and 120),
  email text check(length(email)<=254),
  phone text check(length(phone)<=32),
  alternate_phone text check(length(alternate_phone)<=32),
  preferred_channel text not null default 'phone' check(preferred_channel in ('phone','whatsapp','email','in_person')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(workspace_id,id)
);
create table private.family_directory_links (
  workspace_id uuid not null,
  parent_id uuid not null,
  learner_id uuid not null references public.students(id) on delete cascade,
  relationship text not null default 'guardian' check(relationship in ('mother','father','guardian','other')),
  primary_contact boolean not null default false,
  emergency_contact boolean not null default false,
  primary key(parent_id,learner_id),
  foreign key(workspace_id,parent_id) references private.family_directory(workspace_id,id) on delete cascade
);
create index family_directory_workspace on private.family_directory(workspace_id,active);
create index family_directory_learner on private.family_directory_links(workspace_id,learner_id);
alter table private.family_directory enable row level security;
alter table private.family_directory_links enable row level security;
revoke all on private.family_directory,private.family_directory_links from public,anon,authenticated;

-- Preserve all existing identities and relationships without copying credentials.
insert into private.family_directory(id,workspace_id,account_id,display_name,active)
 select id,workspace_id,id,left(display_name,120),revoked_at is null from private.learning_parent_accounts;
insert into private.family_directory_links(workspace_id,parent_id,learner_id)
 select p.workspace_id,p.id,l.learner_id from private.learning_parent_accounts p join private.learning_parent_links l on l.parent_id=p.id
 join public.students s on s.id=l.learner_id and s.workspace_id=p.workspace_id;

create function private.mirror_parent_directory_account() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into private.family_directory(id,workspace_id,account_id,display_name)
  values(new.id,new.workspace_id,new.id,new.display_name);
 elsif new.display_name is distinct from old.display_name then
  update private.family_directory set display_name=new.display_name,updated_at=now()
   where account_id=new.id and workspace_id=new.workspace_id and display_name is distinct from new.display_name;
 end if;
 return new;
end $$;
create trigger mirror_parent_directory_account after insert or update of display_name on private.learning_parent_accounts
 for each row execute function private.mirror_parent_directory_account();
create function private.mirror_parent_directory_link() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.family_directory_links(workspace_id,parent_id,learner_id)
 select d.workspace_id,d.id,new.learner_id from private.family_directory d join public.students s
  on s.id=new.learner_id and s.workspace_id=d.workspace_id where d.account_id=new.parent_id
 on conflict(parent_id,learner_id) do nothing;
 return new;
end $$;
create trigger mirror_parent_directory_link after insert on private.learning_parent_links
 for each row execute function private.mirror_parent_directory_link();
revoke all on function private.mirror_parent_directory_account(),private.mirror_parent_directory_link() from public,anon,authenticated;

create function public.get_family_directory(school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.'; end if;
 return jsonb_build_object('parents',coalesce((select jsonb_agg(jsonb_build_object(
  'id',p.id,'name',p.display_name,'accountId',p.account_id,'active',p.active,'email',p.email,'phone',p.phone,
  'alternatePhone',p.alternate_phone,'preferredChannel',p.preferred_channel,
  'links',coalesce((select jsonb_agg(jsonb_build_object('learnerId',l.learner_id,'relationship',l.relationship,
  'primaryContact',l.primary_contact,'emergencyContact',l.emergency_contact))
  from private.family_directory_links l where l.workspace_id=school_id and l.parent_id=p.id),'[]'::jsonb))
  order by p.display_name,p.id) from private.family_directory p where p.workspace_id=school_id),'[]'::jsonb));
end $$;
revoke all on function public.get_family_directory(uuid) from public,anon;
grant execute on function public.get_family_directory(uuid) to authenticated;

create function public.save_family_directory_parent(school_id uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid:=nullif(p_input->>'id','')::uuid; nm text:=btrim(coalesce(p_input->>'name',''));
 em text:=nullif(lower(btrim(p_input->>'email')),''); ph text:=nullif(regexp_replace(coalesce(p_input->>'phone',''),'[^0-9+]','','g'),'');
 alt text:=nullif(regexp_replace(coalesce(p_input->>'alternatePhone',''),'[^0-9+]','','g'),'');
 channel text:=coalesce(p_input->>'preferredChannel','phone'); links jsonb:=p_input->'links'; item jsonb; existing private.family_directory;
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.'; end if;
 if length(nm) not between 1 and 120 or coalesce(length(em),0)>254 or (em is not null and em !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
 or coalesce(length(ph),0)>32 or coalesce(length(alt),0)>32 or channel not in ('phone','whatsapp','email','in_person')
 or jsonb_typeof(links) is distinct from 'array' or jsonb_array_length(links)>50 then raise exception 'Check parent details and learner links.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('family:'||school_id::text,0));
 if pid is not null then
 select * into existing from private.family_directory where id=pid and workspace_id=school_id for update;
 if not found then raise exception 'Parent unavailable in this school.'; end if;
 end if;
 if exists(select 1 from private.family_directory p where p.workspace_id=school_id and p.id is distinct from pid
 and lower(p.display_name)=lower(nm) and ((em is not null and p.email=em) or (ph is not null and p.phone=ph))) then
 raise exception 'A matching parent already exists. Review the existing family record.'; end if;
 for item in select value from jsonb_array_elements(links) loop
 if coalesce(item->>'relationship','') not in ('mother','father','guardian','other') or not exists(
  select 1 from public.students s where s.id=(item->>'learnerId')::uuid and s.workspace_id=school_id and s.active)
 then raise exception 'Choose active learners in this school.'; end if;
 end loop;
 if pid is null then
 insert into private.family_directory(workspace_id,display_name,email,phone,alternate_phone,preferred_channel)
 values(school_id,nm,em,ph,alt,channel) returning id into pid;
 else
 update private.family_directory set display_name=nm,email=em,phone=ph,alternate_phone=alt,preferred_channel=channel,
 active=coalesce((p_input->>'active')::boolean,active),updated_at=now() where id=pid and workspace_id=school_id;
 -- Portal name may follow the directory; relationships and permissions never do.
 update private.learning_parent_accounts set display_name=nm where id=existing.account_id and workspace_id=school_id and display_name is distinct from nm;
 end if;
 delete from private.family_directory_links l where l.workspace_id=school_id and l.parent_id=pid
 and exists(select 1 from public.students s where s.id=l.learner_id and s.active and s.workspace_id=school_id);
 for item in select value from jsonb_array_elements(links) loop
 insert into private.family_directory_links(workspace_id,parent_id,learner_id,relationship,primary_contact,emergency_contact)
 values(school_id,pid,(item->>'learnerId')::uuid,item->>'relationship',coalesce((item->>'primaryContact')::boolean,false),coalesce((item->>'emergencyContact')::boolean,false))
 on conflict(parent_id,learner_id) do update set relationship=excluded.relationship,primary_contact=excluded.primary_contact,emergency_contact=excluded.emergency_contact;
 end loop;
 return public.get_family_directory(school_id);
end $$;
revoke all on function public.save_family_directory_parent(uuid,jsonb) from public,anon;
grant execute on function public.save_family_directory_parent(uuid,jsonb) to authenticated;

-- Atomically attach a newly issued account to an existing directory entry.
-- Selected learners must already be part of that family. The existing
-- portal-account authorization and identity checks remain mandatory.
create function public.register_learning_parent_from_directory(school_id uuid,parent_id uuid,directory_id uuid,parent_name text,learner_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
declare existing private.family_directory;
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.'; end if;
 select * into existing from private.family_directory d where d.id=directory_id and d.workspace_id=school_id and d.active for update;
 if not found or existing.account_id is not null or btrim(parent_name) is distinct from existing.display_name then raise exception 'Choose an active parent without a portal login.'; end if;
 if exists(select 1 from unnest(learner_ids) i(id) where not exists(select 1 from private.family_directory_links l where l.workspace_id=school_id and l.parent_id=directory_id and l.learner_id=i.id))
 then raise exception 'Portal access can only be issued for learners linked to this parent.'; end if;
 perform public.register_learning_parent(school_id,parent_id,parent_name,learner_ids);
 -- The trigger creates a provisional directory entry for the legacy
 -- registration function. Replace only that entry; the chosen record survives.
 delete from private.family_directory d where d.id=parent_id and d.workspace_id=school_id and d.account_id=parent_id;
 update private.family_directory d set account_id=parent_id,updated_at=now() where d.id=directory_id and d.workspace_id=school_id;
end $$;
revoke all on function public.register_learning_parent_from_directory(uuid,uuid,uuid,text,uuid[]) from public,anon;
grant execute on function public.register_learning_parent_from_directory(uuid,uuid,uuid,text,uuid[]) to authenticated;
