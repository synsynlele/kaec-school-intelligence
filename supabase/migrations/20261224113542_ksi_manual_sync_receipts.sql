-- Manual KHP-OS -> KSI receipt ledger. No scheduled jobs, raw roster records,
-- names, contact details, admission numbers, or bridge credentials are stored here.
-- All service RPCs must receive the actor verified by the authenticated API route.
create table private.ksi_manual_sync_runs (
  id uuid primary key,
  actor_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  school_id uuid not null,
  kind text not null check(kind in ('roster','family','staff')),
  scope jsonb not null check(jsonb_typeof(scope)='object'),
  cursor_id uuid,
  complete boolean not null default false,
  batches integer not null default 0 check(batches>=0),
  processed integer not null default 0 check(processed>=0),
  synced integer not null default 0 check(synced>=0),
  review integer not null default 0 check(review>=0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check(processed=synced+review)
);
create index ksi_manual_sync_receipts_scope on private.ksi_manual_sync_runs
  (actor_id,workspace_id,school_id,kind,updated_at desc,id);
create table private.ksi_manual_sync_batches (
  run_id uuid not null references private.ksi_manual_sync_runs(id) on delete cascade,
  batch integer not null check(batch>=0),
  input_cursor uuid,
  output_cursor uuid,
  processed integer not null check(processed between 0 and 50),
  synced integer not null check(synced>=0),
  review integer not null check(review>=0),
  review_code text check(review_code='NEEDS_REVIEW'),
  completed_at timestamptz not null default clock_timestamp(),
  primary key(run_id,batch),
  check(processed=synced+review),
  check((review=0 and review_code is null) or (review>0 and review_code='NEEDS_REVIEW'))
);
alter table private.ksi_manual_sync_runs enable row level security;
alter table private.ksi_manual_sync_batches enable row level security;
revoke all on private.ksi_manual_sync_runs,private.ksi_manual_sync_batches from public,anon,authenticated,service_role;

-- Lock the exact membership/workspace rows while mutating so a concurrent access
-- revocation cannot slip between authorisation and import. No caller-supplied role.
create function private.ksi_manual_sync_actor(p_actor uuid,p_workspace uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
    where p_actor is not null and m.user_id=p_actor and m.workspace_id=p_workspace
      and m.status='active' and m.role in ('owner','admin')
      and w.workspace_type='school' and w.access_status='active' for share of m,w;
  if not found then raise exception 'School administrator access is required.' using errcode='42501'; end if;
end $$;
revoke all on function private.ksi_manual_sync_actor(uuid,uuid) from public,anon,authenticated,service_role;

create function private.ksi_manual_sync_session(p_session text) returns text
language sql immutable set search_path='' as $$
  select case when btrim(p_session) ~ '^[0-9]{4}[ /-]+([0-9]{2}|[0-9]{4})$'
    then regexp_replace(btrim(p_session),'^([0-9]{4})[ /-]+(?:[0-9]{2})?([0-9]{2})$','\1/\2') end
$$;
revoke all on function private.ksi_manual_sync_session(text) from public,anon,authenticated,service_role;

-- Canonical, bounded scope. UUIDs are opaque identities needed for retry; do
-- not accept free text or caller-defined JSON fields.
create function private.ksi_manual_sync_scope(p_actor uuid,p_workspace uuid,p_school uuid,p_kind text,p_scope jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; destination uuid; academic_session text; source_session text; target uuid;
begin
  perform private.ksi_manual_sync_actor(p_actor,p_workspace);
  if p_school is null or jsonb_typeof(p_scope) is distinct from 'object' then
    raise exception 'Choose an exact manual import scope.' using errcode='22023';
  end if;
  if p_kind='roster' then
    if p_scope - array['campus','sourceClass','term','classId','session'] <> '{}'::jsonb
       or (p_scope->>'campus')::uuid is null or (p_scope->>'sourceClass')::uuid is null
       or (p_scope->>'term')::uuid is null then raise exception 'Choose a campus, class and term.' using errcode='22023'; end if;
    destination:=(p_scope->>'classId')::uuid;
    source_session:=private.ksi_manual_sync_session(p_scope->>'session');
    select c.academic_session into academic_session from public.classes c where c.id=destination and c.workspace_id=p_workspace and c.active for share;
    if not found or source_session is null or private.ksi_manual_sync_session(academic_session) is distinct from source_session then
      raise exception 'Choose an active KSI class in the same academic session.' using errcode='22023';
    end if;
    result:=jsonb_build_object('campus',(p_scope->>'campus')::uuid,'sourceClass',(p_scope->>'sourceClass')::uuid,
      'term',(p_scope->>'term')::uuid,'classId',destination,'session',source_session);
  elsif p_kind='family' then
    if p_scope - array['parent','target'] <> '{}'::jsonb or (p_scope->>'parent')::uuid is null then
      raise exception 'Choose one reviewed parent.' using errcode='22023';
    end if;
    target:=nullif(p_scope->>'target','')::uuid;
    if target is not null and not exists(select 1 from private.family_directory f where f.id=target and f.workspace_id=p_workspace and f.active) then
      raise exception 'The selected parent is not available in this school.' using errcode='42501';
    end if;
    result:=jsonb_build_object('parent',(p_scope->>'parent')::uuid,'target',target);
  elsif p_kind='staff' then
    if p_scope - array['after','selection'] <> '{}'::jsonb or coalesce(p_scope->>'selection','') !~ '^[a-f0-9]{64}$' then
      raise exception 'Preview and select the staff page again.' using errcode='22023';
    end if;
    result:=jsonb_build_object('after',nullif(p_scope->>'after','')::uuid,'selection',p_scope->>'selection');
  else raise exception 'Unknown manual import kind.' using errcode='22023'; end if;
  return result;
exception when invalid_text_representation then
  raise exception 'Choose a valid manual import scope.' using errcode='22023';
end $$;
revoke all on function private.ksi_manual_sync_scope(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

create function private.ksi_import_khpos_roster_for_actor(p_actor uuid,p_workspace uuid,p_school uuid,p_class uuid,p_session text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := p_actor;
  item jsonb;
  source_id uuid;
  linked_id uuid;
  learner_name text;
  admission text;
  destination public.classes;
  learner public.students;
  matches uuid[];
  results jsonb := '[]'::jsonb;
begin
  perform private.ksi_manual_sync_actor(p_actor,p_workspace);
  select * into destination from public.classes c where c.id=p_class and c.workspace_id=p_workspace and c.active;
  if not found or p_session is null or destination.academic_session is null
    or regexp_replace(btrim(destination.academic_session),'^([0-9]{4})[ /-]+(?:[0-9]{2})?([0-9]{2})$','\1/\2')
      <> regexp_replace(btrim(p_session),'^([0-9]{4})[ /-]+(?:[0-9]{2})?([0-9]{2})$','\1/\2')
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50 then
    raise exception 'Choose an active KSI class in the same academic session.' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('khpos-roster:'||p_workspace::text,0));
  for item in select value from jsonb_array_elements(p_rows) loop
    admission := btrim(item->>'admission');
    learner_name := btrim(item->>'name');
    begin
      source_id := (item->>'id')::uuid;
      linked_id := (item->>'linked')::uuid;
      if source_id is null or coalesce(length(admission),0) not between 1 and 120
        or coalesce(length(learner_name),0) not between 1 and 240 then
        raise exception 'Add a valid name and admission number in KHP-OS.' using errcode='22023';
      end if;
      select s.* into learner from private.khpos_imported_learners l
        join public.students s on s.id=l.student_id and s.workspace_id=l.workspace_id
        where l.workspace_id=p_workspace and l.school_id=p_school and l.khpos_learner_id=source_id
        for update of s;
      if learner.id is null and linked_id is not null then
        select * into learner from public.students s where s.id=linked_id and s.workspace_id=p_workspace for update;
        if not found then
          raise exception 'The previously linked learner needs review in KSI.' using errcode='22023';
        end if;
      end if;
      if learner.id is null then
        select array_agg(s.id) into matches from public.students s
          where s.workspace_id=p_workspace and lower(btrim(s.external_reference))=lower(admission);
        if cardinality(matches)>1 then
          raise exception 'Multiple KSI learners have this admission number.' using errcode='22023';
        elsif cardinality(matches)=1 then
          select * into learner from public.students s where s.id=matches[1] for update;
        end if;
      end if;
      if learner.id is null then
        insert into public.students(workspace_id,class_id,display_name,external_reference,active,created_by)
        values(p_workspace,p_class,learner_name,admission,true,actor)
        returning * into learner;
      elsif learner.class_id is distinct from p_class or not learner.active
        or lower(btrim(learner.external_reference)) is distinct from lower(admission)
        or lower(btrim(learner.display_name)) is distinct from lower(learner_name) then
        raise exception 'Review the existing learner’s name, admission number, class or status in KSI.' using errcode='22023';
      end if;
      insert into private.khpos_imported_learners(workspace_id,school_id,khpos_learner_id,student_id)
      values(p_workspace,p_school,source_id,learner.id) on conflict(workspace_id,school_id,khpos_learner_id) do nothing;
      results := results || jsonb_build_array(jsonb_build_object('result','synced'));
    exception when sqlstate '22023' or unique_violation or invalid_text_representation then
      results := results || jsonb_build_array(jsonb_build_object('result','review','name',learner_name,'admission',admission,
        'message',case when sqlstate='22023' then sqlerrm else 'Review the learner and their existing links in KSI.' end));
    end;
  end loop;
  return results;
end
$$;

revoke all on function private.ksi_import_khpos_roster_for_actor(uuid,uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

-- Preserve original RPC name, exact signature, authenticated grants and
-- auth.uid() role boundary for existing clients. The new receipt route uses
-- the private actor-scoped core only through the service-only transaction.
create or replace function public.import_khpos_roster(p_workspace uuid,p_school uuid,p_class uuid,p_session text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  return private.ksi_import_khpos_roster_for_actor(auth.uid(),p_workspace,p_school,p_class,p_session,p_rows);
end $$;
revoke all on function public.import_khpos_roster(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.import_khpos_roster(uuid,uuid,uuid,text,jsonb) to authenticated;

create function private.ksi_manual_sync_view(r private.ksi_manual_sync_runs) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('runId',r.id,'kind',r.kind,'scope',r.scope,'after',r.cursor_id,'complete',r.complete,
   'batches',r.batches,'processed',r.processed,'synced',r.synced,'review',r.review,
   'reviewCode',case when r.review>0 then 'NEEDS_REVIEW' end,'updatedAt',r.updated_at)
$$;
revoke all on function private.ksi_manual_sync_view(private.ksi_manual_sync_runs) from public,anon,authenticated,service_role;

-- Read receipts by exact scope; history is bounded and only visible to the actor
-- while that actor remains an authorised owner/admin in this school.
create function public.ksi_manual_sync_receipt_server(p_actor uuid,p_workspace uuid,p_school uuid,p_kind text,p_scope jsonb default null,p_run uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scoped jsonb; r private.ksi_manual_sync_runs;
begin
  perform private.ksi_manual_sync_actor(p_actor,p_workspace);
  if p_school is null or p_kind not in ('roster','family','staff') then raise exception 'Invalid import kind.' using errcode='22023'; end if;
  if p_scope is null then
    if p_run is not null then raise exception 'Choose an exact manual import scope.' using errcode='22023'; end if;
    return coalesce((select jsonb_agg(private.ksi_manual_sync_view(x.receipt) order by x.updated_at desc,x.id)
      from (select s as receipt,s.updated_at,s.id from private.ksi_manual_sync_runs s where s.actor_id=p_actor and s.workspace_id=p_workspace
        and s.school_id=p_school and s.kind=p_kind order by s.updated_at desc,s.id limit 20) x),'[]'::jsonb);
  end if;
  scoped:=private.ksi_manual_sync_scope(p_actor,p_workspace,p_school,p_kind,p_scope);
  select * into r from private.ksi_manual_sync_runs s where s.actor_id=p_actor and s.workspace_id=p_workspace and s.school_id=p_school
    and s.kind=p_kind and s.scope=scoped and (p_run is null or s.id=p_run) order by s.updated_at desc,s.id limit 1;
  if not found then return null; end if;
  return private.ksi_manual_sync_view(r);
end $$;
revoke all on function public.ksi_manual_sync_receipt_server(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.ksi_manual_sync_receipt_server(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

-- Stable request UUID: a lost creation response is replayable. A new explicit
-- sync can start after completion; an incomplete run always resumes its cursor.
create function public.ksi_manual_sync_start_server(p_actor uuid,p_workspace uuid,p_school uuid,p_kind text,p_scope jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scoped jsonb; r private.ksi_manual_sync_runs; initial_cursor uuid;
begin
  scoped:=private.ksi_manual_sync_scope(p_actor,p_workspace,p_school,p_kind,p_scope);
  if p_request is null then raise exception 'Manual run request is required.' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_workspace::text||p_school::text||p_kind||scoped::text,0));
  select * into r from private.ksi_manual_sync_runs where id=p_request for update;
  if found then
    if r.actor_id<>p_actor or r.workspace_id<>p_workspace or r.school_id<>p_school or r.kind<>p_kind or r.scope<>scoped then
      raise exception 'Manual run does not match this school and selection.' using errcode='42501'; end if;
    return private.ksi_manual_sync_view(r);
  end if;
  select * into r from private.ksi_manual_sync_runs s where s.actor_id=p_actor and s.workspace_id=p_workspace
    and s.school_id=p_school and s.kind=p_kind and s.scope=scoped and not s.complete order by s.updated_at desc,s.id limit 1 for update;
  if found then return private.ksi_manual_sync_view(r); end if;
  initial_cursor:=case when p_kind='family' then (scoped->>'parent')::uuid when p_kind='staff' then (scoped->>'after')::uuid end;
  insert into private.ksi_manual_sync_runs(id,actor_id,workspace_id,school_id,kind,scope,cursor_id)
    values(p_request,p_actor,p_workspace,p_school,p_kind,scoped,initial_cursor) returning * into r;
  return private.ksi_manual_sync_view(r);
end $$;
revoke all on function public.ksi_manual_sync_start_server(uuid,uuid,uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.ksi_manual_sync_start_server(uuid,uuid,uuid,text,jsonb,uuid) to service_role;

-- Transactional import and receipt. A committed page replay validates the same
-- cursor and mapping, returns the receipt, and performs no duplicate import.
-- A null source is allowed ONLY for a previously committed replay.
create function public.ksi_manual_sync_apply_server(p_actor uuid,p_workspace uuid,p_school uuid,p_kind text,p_scope jsonb,
  p_run uuid,p_batch integer,p_cursor uuid,p_rows jsonb,p_source_session text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare scoped jsonb; r private.ksi_manual_sync_runs; old_batch private.ksi_manual_sync_batches;
  item jsonb; source_id uuid; prior_id uuid; next_id uuid; row_count integer; ok_count integer; review_count integer;
  result jsonb; transient_results jsonb; done boolean;
begin
  scoped:=private.ksi_manual_sync_scope(p_actor,p_workspace,p_school,p_kind,p_scope);
  select * into r from private.ksi_manual_sync_runs where id=p_run for update;
  if not found or r.actor_id<>p_actor or r.workspace_id<>p_workspace or r.school_id<>p_school or r.kind<>p_kind or r.scope<>scoped then
    raise exception 'Manual run does not match this school and selection.' using errcode='42501';
  end if;
  if p_batch is null or p_batch<0 then raise exception 'Invalid receipt batch.' using errcode='22023'; end if;
  if p_batch<r.batches then
    select * into old_batch from private.ksi_manual_sync_batches where run_id=r.id and batch=p_batch;
    if not found or old_batch.input_cursor is distinct from p_cursor then raise exception 'Receipt cursor does not match.' using errcode='22023'; end if;
    return private.ksi_manual_sync_view(r)||jsonb_build_object('replayed',true);
  end if;
  if r.complete or p_batch<>r.batches or r.cursor_id is distinct from p_cursor then
    raise exception 'Resume from the latest receipt cursor.' using errcode='22023';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>50 then
    raise exception 'Invalid import page.' using errcode='22023';
  end if;
  row_count:=jsonb_array_length(p_rows);
  if p_kind='family' then
    if row_count<>1 or (p_rows->0->>'id')::uuid is distinct from (scoped->>'parent')::uuid then
      raise exception 'The selected parent does not match the manual receipt.' using errcode='22023';
    end if;
  else
    prior_id:=p_cursor;
    for item in select value from jsonb_array_elements(p_rows) loop
      source_id:=(item->>'id')::uuid;
      if source_id is null or (prior_id is not null and source_id<=prior_id) then
        raise exception 'Import page cursor did not advance.' using errcode='22023';
      end if;
      prior_id:=source_id;
    end loop;
    if row_count=50 then next_id:=prior_id; end if;
  end if;
  if p_kind='roster' then
    if private.ksi_manual_sync_session(p_source_session) is distinct from scoped->>'session' then
      raise exception 'The source academic session changed. Review the mapping.' using errcode='22023';
    end if;
    transient_results:=private.ksi_import_khpos_roster_for_actor(p_actor,p_workspace,p_school,(scoped->>'classId')::uuid,p_source_session,p_rows);
    select count(*) filter(where v->>'result'='synced')::integer,count(*) filter(where v->>'result'='review')::integer
      into ok_count,review_count from jsonb_array_elements(transient_results) v;
    done:=row_count<50;
  elsif p_kind='family' then
    begin
      perform public.ksi_import_family_server(p_actor,p_workspace,p_school,p_rows->0,(scoped->>'target')::uuid);
      ok_count:=1; review_count:=0;
    exception when sqlstate '22023' or sqlstate 'P0001' or unique_violation or invalid_text_representation then
      -- The failed parent subtransaction is rolled back; save only a bounded
      -- review outcome, never SQLERRM or the supplied contact payload.
      ok_count:=0; review_count:=1;
    end;
    done:=true; next_id:=null;
  else
    result:=public.ksi_staff_link_server(p_actor,p_school,p_workspace,p_rows);
    ok_count:=(result->>'linked')::integer; review_count:=(result->>'review')::integer;
    done:=true;
  end if;
  if ok_count is null or review_count is null or ok_count<0 or review_count<0 or ok_count+review_count<>row_count then
    raise exception 'Import outcome did not match the page.' using errcode='22023';
  end if;
  insert into private.ksi_manual_sync_batches(run_id,batch,input_cursor,output_cursor,processed,synced,review,review_code)
    values(r.id,p_batch,p_cursor,next_id,row_count,ok_count,review_count,case when review_count>0 then 'NEEDS_REVIEW' end);
  update private.ksi_manual_sync_runs set cursor_id=next_id,complete=done,batches=batches+1,
    processed=processed+row_count,synced=synced+ok_count,review=review+review_count,updated_at=clock_timestamp()
    where id=r.id returning * into r;
  -- Fresh roster response can show authorised row review details just as the
  -- original UI did. They are never stored or returned from a receipt replay.
  return private.ksi_manual_sync_view(r)||jsonb_build_object('replayed',false,'batchResults',transient_results);
end $$;
revoke all on function public.ksi_manual_sync_apply_server(uuid,uuid,uuid,text,jsonb,uuid,integer,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.ksi_manual_sync_apply_server(uuid,uuid,uuid,text,jsonb,uuid,integer,uuid,jsonb,text) to service_role;

-- Current preview page only, at most 50 explicitly provided source identities.
-- Return the latest receipt per parent so a 50-parent selection can be checked
-- after closing the browser, without storing or reading contact data here.
create function public.ksi_manual_family_page_receipts_server(p_actor uuid,p_workspace uuid,p_school uuid,p_parents uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  perform private.ksi_manual_sync_actor(p_actor,p_workspace);
  if p_school is null or p_parents is null or cardinality(p_parents)>50 or array_position(p_parents,null) is not null then
    raise exception 'Choose a valid parent preview page.' using errcode='22023';
  end if;
  return coalesce((select jsonb_agg(private.ksi_manual_sync_view(x.receipt)) from (
      select distinct on (s.scope->>'parent') s as receipt from private.ksi_manual_sync_runs s
      where s.actor_id=p_actor and s.workspace_id=p_workspace and s.school_id=p_school and s.kind='family'
      and (s.scope->>'parent')::uuid=any(p_parents)
      order by s.scope->>'parent',s.updated_at desc,s.id
  ) x),'[]'::jsonb);
end $$;
revoke all on function public.ksi_manual_family_page_receipts_server(uuid,uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.ksi_manual_family_page_receipts_server(uuid,uuid,uuid,uuid[]) to service_role;
