-- Explicit annual class transition. Learner identities, references, relationships,
-- prior scores, subject enrolments and released report snapshots are retained.
create table private.learning_promotion_batches(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 source_class_id uuid not null references public.classes(id) on delete restrict,
 source_session text not null,target_session text not null,
 source_class_name text not null,request_id uuid not null,
 decisions jsonb not null,completed_by uuid not null,completed_at timestamptz not null default now(),
 unique(workspace_id,source_class_id),unique(workspace_id,request_id)
);
create table private.learning_promotion_learners(
 batch_id uuid not null references private.learning_promotion_batches(id) on delete cascade,
 student_id uuid not null references public.students(id) on delete restrict,
 learner_name text not null,admission_reference text,
 outcome text not null check(outcome in ('promoted','retained','graduated')),
 destination_class_id uuid references public.classes(id) on delete restrict,
 destination_class_name text,
 primary key(batch_id,student_id)
);
alter table private.learning_promotion_batches enable row level security;
alter table private.learning_promotion_learners enable row level security;
revoke all on private.learning_promotion_batches,private.learning_promotion_learners from public,anon,authenticated;
create index learning_promotion_student_history on private.learning_promotion_learners(student_id);

create function public.list_school_promotion_classes(school_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'session',c.academic_session,'active',c.active,
 'learnerCount',(select count(*) from public.students s where s.class_id=c.id and s.workspace_id=school_id and s.active),
 'completed',exists(select 1 from private.learning_promotion_batches b where b.source_class_id=c.id and b.workspace_id=school_id)) order by c.academic_session desc,c.name,c.id)
 from public.classes c where c.workspace_id=school_id and c.academic_session ~ '^[0-9]{4}/[0-9]{4}$'),'[]'::jsonb);
end $$;

create function public.preview_school_promotion(school_id uuid,source_class uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare source public.classes; next_session text; final_year integer; batch private.learning_promotion_batches;
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 select * into source from public.classes c where c.id=source_class and c.workspace_id=school_id;
 if not found or source.academic_session is null or source.academic_session !~ '^[0-9]{4}/[0-9]{4}$' then raise exception 'Choose a class with its academic session.';end if;
 final_year:=substring(source.academic_session,6,4)::integer;
 if final_year<>substring(source.academic_session,1,4)::integer+1 or final_year not between 2000 and 9998 then raise exception 'Choose a consecutive academic session.';end if;
 next_session:=final_year::text||'/'||(final_year+1)::text;
 select * into batch from private.learning_promotion_batches b where b.workspace_id=school_id and b.source_class_id=source_class;
 if found then
  return jsonb_build_object('sourceClass',source.name,'sourceSession',source.academic_session,'targetSession',next_session,'completed',true,'learners',
    coalesce((select jsonb_agg(jsonb_build_object('id',l.student_id,'name',l.learner_name,'reference',l.admission_reference,'outcome',l.outcome,'destination',l.destination_class_name) order by l.learner_name,l.student_id) from private.learning_promotion_learners l where l.batch_id=batch.id),'[]'::jsonb));
 end if;
 if not source.active then raise exception 'Choose an active source class.';end if;
 return jsonb_build_object('sourceClass',source.name,'sourceSession',source.academic_session,'targetSession',next_session,'completed',false,
 'yearEligible',extract(year from (now() at time zone 'Africa/Lagos'))::integer>=final_year,
 'destinations',coalesce((select jsonb_agg(jsonb_build_object('name',n.name,'exists',exists(select 1 from public.classes d where d.workspace_id=school_id and d.academic_session=next_session and d.active and lower(btrim(d.name))=lower(btrim(n.name)))) order by n.name)
 from (select distinct on(lower(btrim(c.name))) c.name from public.classes c where c.workspace_id=school_id and c.academic_session in(source.academic_session,next_session) and btrim(c.name)<>''
 and (c.active or (c.academic_session=source.academic_session and exists(select 1 from private.learning_promotion_batches b where b.source_class_id=c.id and b.workspace_id=school_id)))
 order by lower(btrim(c.name)),(c.academic_session=next_session) desc,c.id) n),'[]'::jsonb),
 'learners',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.display_name,'reference',s.external_reference,
 'finalReport',exists(select 1 from private.learning_term_reports r where r.workspace_id=school_id and r.student_id=s.id and r.academic_session=source.academic_session and r.term='Third Term' and r.report_kind='term' and r.withdrawn_at is null
 and (r.released_class_id=source_class or (r.released_class_id is null and r.snapshot->>'class_name'=source.name)))) order by s.display_name,s.id)
 from public.students s where s.workspace_id=school_id and s.class_id=source_class and s.active),'[]'::jsonb));
end $$;

create function public.apply_school_promotion(school_id uuid,source_class uuid,request_id uuid,p_decisions jsonb,confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare source public.classes; previous private.learning_promotion_batches; batch_id uuid; preview jsonb; expected_count integer;
 entry jsonb; srow public.students; destination public.classes; template public.classes; destination_name text; outcome text; learner uuid;
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 if confirmed is distinct from true or request_id is null or jsonb_typeof(p_decisions) is distinct from 'array' or jsonb_array_length(p_decisions) not between 1 and 500 then raise exception 'Review and confirm every learner in the class.';end if;
 perform pg_advisory_xact_lock(hashtextextended('promotion:'||school_id::text,0));
 select * into previous from private.learning_promotion_batches b where b.workspace_id=school_id and b.source_class_id=source_class;
 if found then
  if previous.request_id=request_id and previous.decisions=p_decisions then return public.preview_school_promotion(school_id,source_class);end if;
  raise exception 'This class has already completed promotion. Open its history.';
 end if;
 select * into source from public.classes c where c.id=source_class and c.workspace_id=school_id and c.active for update;
 if not found then raise exception 'Choose an active source class.';end if;
 perform 1 from public.students s where s.class_id=source_class and s.workspace_id=school_id and s.active order by s.id for update;
 preview:=public.preview_school_promotion(school_id,source_class);
 if (preview->>'yearEligible')::boolean is not true then raise exception 'The current academic session has not reached its ending year. Review the plan now, apply it after the year ends.';end if;
 expected_count:=jsonb_array_length(preview->'learners');
 if expected_count<>jsonb_array_length(p_decisions) or expected_count<>(select count(distinct r->>'studentId') from jsonb_array_elements(p_decisions) r)
 or exists(select 1 from jsonb_array_elements(p_decisions) r where not exists(select 1 from jsonb_array_elements(preview->'learners') l where l->>'id'=r->>'studentId'))
 then raise exception 'The class roster changed. Review the whole class again.';end if;
 if exists(select 1 from jsonb_array_elements(preview->'learners') l where (l->>'finalReport')::boolean is not true) then raise exception 'Publish the Third Term terminal reports for every learner before annual promotion.';end if;
 insert into private.learning_promotion_batches(workspace_id,source_class_id,source_session,target_session,source_class_name,request_id,decisions,completed_by)
 values(school_id,source_class,source.academic_session,preview->>'targetSession',source.name,request_id,p_decisions,auth.uid()) returning id into batch_id;
 for entry in select value from jsonb_array_elements(p_decisions) loop
  learner:=(entry->>'studentId')::uuid;
  select * into srow from public.students s where s.id=learner and s.workspace_id=school_id and s.class_id=source_class and s.active;
  if not found then raise exception 'Learner changed. Review again.';end if;
  if entry->>'decision'='graduate' then
   if nullif(btrim(entry->>'destination'),'') is not null then raise exception 'A graduating learner must not have a destination class.';end if;
   update public.students set active=false where id=learner and workspace_id=school_id;
   insert into private.learning_promotion_learners(batch_id,student_id,learner_name,admission_reference,outcome)
   values(batch_id,learner,srow.display_name,srow.external_reference,'graduated');
  elsif entry->>'decision'='continue' then
   destination_name:=btrim(entry->>'destination');
   if destination_name is null or not exists(select 1 from jsonb_array_elements(preview->'destinations') d where d->>'name'=destination_name) then raise exception 'Choose a valid destination class in the next session.';end if;
   if (select count(*) from public.classes c where c.workspace_id=school_id and c.academic_session=preview->>'targetSession' and lower(btrim(c.name))=lower(destination_name))>1 then raise exception 'The destination class is ambiguous.';end if;
   select * into destination from public.classes c where c.workspace_id=school_id and c.academic_session=preview->>'targetSession' and lower(btrim(c.name))=lower(destination_name) for update;
   if found and not destination.active then raise exception 'Destination class is archived. Review it before promotion.';end if;
   if not found then
    select * into template from public.classes c where c.workspace_id=school_id and c.academic_session=source.academic_session and (c.active or exists(select 1 from private.learning_promotion_batches b where b.source_class_id=c.id and b.workspace_id=school_id)) and lower(btrim(c.name))=lower(destination_name) order by c.id limit 1;
    if not found then
     -- The source class remains a template until this complete transaction ends.
     raise exception 'Destination class changed. Prepare it in Academic Setup.';
    end if;
    insert into public.classes(workspace_id,name,age_range,academic_session,active,created_by)
     values(school_id,destination_name,template.age_range,preview->>'targetSession',true,auth.uid()) returning * into destination;
   end if;
   outcome:=case when lower(btrim(destination.name))=lower(btrim(source.name)) then 'retained' else 'promoted' end;
   update public.students set class_id=destination.id where id=learner and workspace_id=school_id and active;
   insert into private.learning_promotion_learners(batch_id,student_id,learner_name,admission_reference,outcome,destination_class_id,destination_class_name)
    values(batch_id,learner,srow.display_name,srow.external_reference,outcome,destination.id,destination.name);
  else raise exception 'Choose continue or graduate for every learner.';end if;
 end loop;
 -- Keep source class identity and every historical record, but do not offer it
 -- for new enrolment once the full active roster is explicitly processed.
 update public.classes set active=false where id=source_class and workspace_id=school_id;
 return public.preview_school_promotion(school_id,source_class);
end $$;
revoke all on function public.list_school_promotion_classes(uuid),public.preview_school_promotion(uuid,uuid),public.apply_school_promotion(uuid,uuid,uuid,jsonb,boolean) from public,anon;
grant execute on function public.list_school_promotion_classes(uuid),public.preview_school_promotion(uuid,uuid),public.apply_school_promotion(uuid,uuid,uuid,jsonb,boolean) to authenticated;

-- Historical gradebook: keep prior learner roster visible after the current
-- class_id moves. Ordinary class behaviour and snapshots are unchanged.
do $migration$
declare src text; revised text;
begin
 src:=pg_get_functiondef('public.get_learning_subject_gradebook(uuid,uuid,text,text,text)'::regprocedure);
 revised:=replace(src,$old$  return jsonb_build_object('subjects',subjects,'learners',learners,'can_publish',leadership);$old$,
 $new$  if exists(select 1 from private.learning_promotion_batches b where b.workspace_id=school_id and b.source_class_id=target_class and b.source_session=school_session) then
    if leadership then
      select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'sheet',g.scores) order by s.name,s.id),'[]')
      into subjects from public.subjects s
      left join private.learning_subject_gradebook g on (g.workspace_id,g.class_id,g.session,g.term,g.period,g.subject_id)=(school_id,target_class,school_session,school_term,report_period,s.id)
      where s.workspace_id=school_id and (g.subject_id is not null or exists(select 1 from public.teaching_assignments a where a.workspace_id=school_id and a.class_id=target_class and a.subject_id=s.id));
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('id',l.student_id,'name',l.learner_name,'subjects',e.subject_ids) order by l.learner_name,l.student_id),'[]') into learners
    from private.learning_promotion_batches b join private.learning_promotion_learners l on l.batch_id=b.id
    left join private.learning_subject_enrolments e on (e.workspace_id,e.class_id,e.academic_session,e.student_id)=(school_id,target_class,school_session,l.student_id)
    where b.workspace_id=school_id and b.source_class_id=target_class and b.source_session=school_session and jsonb_array_length(subjects)>0;
    return jsonb_build_object('subjects',subjects,'learners',learners,'can_publish',false,'historical',true,'can_download_published',leadership);
  end if;
  return jsonb_build_object('subjects',subjects,'learners',learners,'can_publish',leadership);$new$);
 if revised=src then raise exception 'Historical gradebook projection hook changed';end if;execute revised;
 src:=pg_get_functiondef('public.save_learning_subject_gradebook(uuid,uuid,text,text,text,uuid,jsonb,jsonb)'::regprocedure);
 revised:=replace(src,$old$  roster:=public.get_learning_subject_gradebook(school_id,target_class,school_session,school_term,report_period);$old$,
 $new$  roster:=public.get_learning_subject_gradebook(school_id,target_class,school_session,school_term,report_period);
  if (roster->>'historical')::boolean is true then raise exception 'This previous session is closed after promotion. Its score sheets are read only.';end if;$new$);
 if revised=src then raise exception 'Historical gradebook write hook changed';end if;execute revised;
end $migration$;

-- Completed classes remain historical; prevent normal setup or roster imports
-- from accidentally reopening them or enrolling a learner back into that term.
create function private.protect_promoted_class() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.learning_promotion_batches b where b.workspace_id=old.workspace_id and b.source_class_id=old.id)
 and (new.active or new.academic_session is distinct from old.academic_session or new.name is distinct from old.name or new.workspace_id is distinct from old.workspace_id)
 then raise exception 'A completed promotion class is historical. Use a class in the new session.';end if;
 return new;
end $$;
create trigger protect_promoted_class before update of active,academic_session,name,workspace_id on public.classes
for each row execute function private.protect_promoted_class();

create function private.protect_promoted_roster() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.active and new.class_id is not null and exists(select 1 from private.learning_promotion_batches b where b.workspace_id=new.workspace_id and b.source_class_id=new.class_id)
 then raise exception 'Choose a class in the new academic session; the old class has completed promotion.';end if;
 return new;
end $$;
create trigger protect_promoted_roster before insert or update of class_id,active,workspace_id on public.students
for each row execute function private.protect_promoted_roster();
revoke all on function private.protect_promoted_class(),private.protect_promoted_roster() from public,anon,authenticated,service_role;
