-- Per-school mastery policy. No existing reports, school names or policy data are rewritten.
-- Unconfigured workspaces retain their legacy 60% gradebook cutoff until an authorised choice.
create table private.learning_school_mastery_policy (
  workspace_id uuid primary key references public.workspaces(id),
  progressing_at integer not null check(progressing_at between 1 and 99),
  preset text not null check(preset in ('kns','custom')),
  revision integer not null check(revision>=1),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check(preset<>'kns' or progressing_at=50)
);
alter table private.learning_school_mastery_policy enable row level security;
revoke all on private.learning_school_mastery_policy from public,anon,authenticated,service_role;

create function public.get_learning_school_mastery_policy(school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare chosen private.learning_school_mastery_policy; school_name text;
begin
  if not coalesce(private.has_workspace_role(school_id,array['owner','admin','leader','teacher']),false) then
    raise exception 'Active school staff access is required.' using errcode='42501'; end if;
  select w.name into school_name from public.workspaces w where w.id=school_id and w.workspace_type='school' and w.access_status='active';
  if not found then raise exception 'School unavailable.' using errcode='42501'; end if;
  select * into chosen from private.learning_school_mastery_policy p where p.workspace_id=school_id;
  return jsonb_build_object('school_id',school_id,'school_name',school_name,'configured',chosen.workspace_id is not null,
    'progressing_at',coalesce(chosen.progressing_at,60),'revision',coalesce(chosen.revision,0),'preset',coalesce(chosen.preset,'legacy'),
    'can_configure',coalesce(private.has_workspace_role(school_id,array['owner','admin']),false));
end $$;
revoke all on function public.get_learning_school_mastery_policy(uuid) from public,anon;
grant execute on function public.get_learning_school_mastery_policy(uuid) to authenticated;

create function public.set_learning_school_mastery_policy(school_id uuid, desired_cutoff integer, desired_preset text, expected_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_revision integer;
begin
  if not coalesce(private.has_workspace_role(school_id,array['owner','admin']),false) then
    raise exception 'School administrator access is required.' using errcode='42501'; end if;
  -- Serialize both configuration and publication, including initial configuration.
  perform 1 from public.workspaces w where w.id=school_id and w.workspace_type='school' and w.access_status='active' for update;
  if not found then raise exception 'School administrator access is required.' using errcode='42501'; end if;
  perform 1 from public.workspace_members wm where wm.workspace_id=school_id and wm.user_id=auth.uid()
    and wm.status='active' and wm.role in ('owner','admin') for share;
  if not found then raise exception 'School administrator access is required.' using errcode='42501'; end if;
  if desired_cutoff is null or desired_cutoff not between 1 and 99 or desired_preset is null or desired_preset not in ('kns','custom') or (desired_preset='kns' and desired_cutoff<>50) then
    raise exception 'Choose a valid school mastery policy.' using errcode='22023'; end if;
  select p.revision into current_revision from private.learning_school_mastery_policy p where p.workspace_id=school_id;
  current_revision:=coalesce(current_revision,0);
  if current_revision is distinct from expected_revision then
    raise exception 'Grading policy changed. Reload and review the school policy.' using errcode='40001'; end if;
  insert into private.learning_school_mastery_policy(workspace_id,progressing_at,preset,revision,updated_by)
    values(school_id,desired_cutoff,desired_preset,current_revision+1,auth.uid())
    on conflict(workspace_id) do update set progressing_at=excluded.progressing_at,preset=excluded.preset,
      revision=excluded.revision,updated_by=excluded.updated_by,updated_at=now();
  return public.get_learning_school_mastery_policy(school_id);
end $$;
revoke all on function public.set_learning_school_mastery_policy(uuid,integer,text,integer) from public,anon;
grant execute on function public.set_learning_school_mastery_policy(uuid,integer,text,integer) to authenticated;

create function private.lock_mastery_publication(school_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not coalesce(private.has_workspace_role(school_id,array['owner','admin','leader']),false) then
    raise exception 'School leadership access required.' using errcode='42501'; end if;
  perform 1 from public.workspaces w where w.id=school_id and w.workspace_type='school' and w.access_status='active' for share;
  if not found then raise exception 'School leadership access required.' using errcode='42501'; end if;
  perform 1 from public.workspace_members wm where wm.workspace_id=school_id and wm.user_id=auth.uid()
    and wm.status='active' and wm.role in ('owner','admin','leader') for share;
  if not found then raise exception 'School leadership access required.' using errcode='42501'; end if;
end $$;
revoke all on function private.lock_mastery_publication(uuid) from public,anon,authenticated,service_role;

create function private.guard_legacy_mastery_policy(school_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform private.lock_mastery_publication(school_id);
  if exists(select 1 from private.learning_school_mastery_policy p where p.workspace_id=school_id) then
    raise exception 'This school has a configured grading policy. Open the current class gradebook and review the policy before publishing.' using errcode='40001';
  end if;
end $$;
revoke all on function private.guard_legacy_mastery_policy(uuid) from public,anon,authenticated,service_role;

create function private.approve_learning_subject_gradebook_at_cutoff(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,reviewed_sheet jsonb, mastery_cutoff integer, policy_revision integer)
returns integer language plpgsql security definer set search_path='' as $$
declare roster jsonb; learner jsonb; subject jsonb; maxima jsonb; scores jsonb; subjects jsonb; school public.workspaces; classroom public.classes; published_count integer:=0;
begin
  perform 1 from public.classes c where c.id=target_class and c.workspace_id=school_id for update;
  roster:=public.get_learning_subject_gradebook(school_id,target_class,school_session,school_term,report_period);
  if not (roster->>'can_publish')::boolean then raise exception 'School leadership access required.'; end if;
  if roster is distinct from reviewed_sheet then raise exception 'Scores or enrolment changed. Reload and review the class.'; end if;
  if jsonb_array_length(roster->'learners')=0 then raise exception 'Add class learners and teaching assignments.'; end if;
  select * into school from public.workspaces w where w.id=school_id;
  select * into classroom from public.classes c where c.id=target_class;

  for learner in select value from jsonb_array_elements(roster->'learners') loop
    if jsonb_typeof(learner->'subjects') is distinct from 'array' then
      raise exception 'Confirm subject enrolment for % before publishing.',learner->>'name';
    end if;
    subjects:='[]';
    for subject in select value from jsonb_array_elements(roster->'subjects') loop
      if not ((learner->'subjects') ? (subject->>'id')) then continue; end if;
      maxima:=subject->'sheet'->'maxima';
      scores:=subject->'sheet'->'marks'->(learner->>'id');
      if maxima is null or exists(select from jsonb_each_text(maxima) m where m.value::numeric>0 and scores->>m.key is null) then
        raise exception 'Complete the marks for % in %.',learner->>'name',subject->>'name';
      end if;
      subjects:=subjects||jsonb_build_array(jsonb_build_object('id',subject->>'id','subject',subject->>'name',
        'title',case when report_period='midterm' then 'Mid-Term' else 'Terminal' end,'maxima',maxima,'scores',scores));
    end loop;
    if jsonb_array_length(subjects)=0 then raise exception 'No enrolled subjects for %.',learner->>'name'; end if;
    update private.learning_term_reports r set withdrawn_at=now(),withdrawn_by=auth.uid(),withdrawal_reason='Replaced by approved class results'
      where r.workspace_id=school_id and r.student_id=(learner->>'id')::uuid and r.academic_session=school_session
        and r.term=school_term and r.report_kind=report_period and r.withdrawn_at is null;
    insert into private.learning_term_reports(workspace_id,student_id,academic_session,term,report_kind,published_by,snapshot,released_class_id)
      values(school_id,(learner->>'id')::uuid,school_session,school_term,report_period,auth.uid(),jsonb_build_object(
        'learner_name',learner->>'name','school_name',school.name,'school_logo',school.logo_url,'class_name',classroom.name,
        'academic_session',school_session,'term',school_term,'assessments',subjects,'mastery_progressing_at',mastery_cutoff,'mastery_policy_revision',policy_revision,
        'passport_photo',(select p.jpeg from private.learning_passport_photos p where p.learner_id=(learner->>'id')::uuid)),target_class);
    published_count:=published_count+1;
  end loop;
  return published_count;
end $$;

revoke all on function private.approve_learning_subject_gradebook_at_cutoff(uuid,uuid,text,text,text,jsonb,integer,integer) from public,anon,authenticated,service_role;

-- Old clients can continue operating the unconfigured legacy school path only.
create or replace function public.approve_learning_subject_gradebook(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,reviewed_sheet jsonb)
returns integer language plpgsql security definer set search_path='' as $$
begin
  perform private.guard_legacy_mastery_policy(school_id);
  return private.approve_learning_subject_gradebook_at_cutoff(school_id,target_class,school_session,school_term,report_period,reviewed_sheet,60,0);
end $$;

create or replace function public.approve_learning_subject_gradebook_with_resumption(
  school_id uuid, target_class uuid, school_session text, school_term text, report_period text,
  reviewed_sheet jsonb, next_resumption_date date
) returns integer language plpgsql security definer set search_path = ''
as $$
declare published_count integer; saved_date date;
begin
  perform private.guard_legacy_mastery_policy(school_id);
  perform private.check_learning_enrolment_scope(school_id,target_class,school_session);
  perform 1 from public.classes c where c.id = target_class and c.workspace_id = school_id for update;

  select (r.snapshot->>'resumption_date')::date into saved_date
  from private.learning_term_reports r
  where r.workspace_id = school_id and r.released_class_id = target_class
    and r.academic_session = school_session and r.term = school_term and r.report_kind = report_period
  order by r.published_at desc, r.id desc limit 1;

  published_count := public.approve_learning_subject_gradebook(
    school_id,target_class,school_session,school_term,report_period,reviewed_sheet
  );

  saved_date := coalesce(next_resumption_date, saved_date);
  update private.learning_term_reports r
  set snapshot = r.snapshot || jsonb_strip_nulls(jsonb_build_object(
    'resumption_date', saved_date, 'admission_reference', nullif(btrim(s.external_reference), '')
  ))
  from public.students s
  where r.workspace_id = school_id and r.released_class_id = target_class
    and r.academic_session = school_session and r.term = school_term and r.report_kind = report_period
    and r.withdrawn_at is null and r.published_at = now() and r.published_by = auth.uid()
    and s.workspace_id = r.workspace_id and s.id = r.student_id;
  return published_count;
end;
$$;

create function public.approve_learning_subject_gradebook_with_policy(
  school_id uuid, target_class uuid, school_session text, school_term text, report_period text,
  reviewed_sheet jsonb, next_resumption_date date, expected_revision integer, expected_cutoff integer
) returns integer language plpgsql security definer set search_path = ''
as $$
declare published_count integer; saved_date date; actual_revision integer; actual_cutoff integer;
begin
  perform private.lock_mastery_publication(school_id);
  select revision,progressing_at into actual_revision,actual_cutoff from private.learning_school_mastery_policy p where p.workspace_id=school_id;
  actual_revision:=coalesce(actual_revision,0); actual_cutoff:=coalesce(actual_cutoff,60);
  if actual_revision is distinct from expected_revision or actual_cutoff is distinct from expected_cutoff then
    raise exception 'Grading policy changed. Reload and review the school policy before publishing.' using errcode='40001';
  end if;
  perform private.check_learning_enrolment_scope(school_id,target_class,school_session);
  perform 1 from public.classes c where c.id = target_class and c.workspace_id = school_id for update;

  select (r.snapshot->>'resumption_date')::date into saved_date
  from private.learning_term_reports r
  where r.workspace_id = school_id and r.released_class_id = target_class
    and r.academic_session = school_session and r.term = school_term and r.report_kind = report_period
  order by r.published_at desc, r.id desc limit 1;

  published_count := private.approve_learning_subject_gradebook_at_cutoff(
    school_id,target_class,school_session,school_term,report_period,reviewed_sheet,actual_cutoff,actual_revision
  );

  saved_date := coalesce(next_resumption_date, saved_date);
  update private.learning_term_reports r
  set snapshot = r.snapshot || jsonb_strip_nulls(jsonb_build_object(
    'resumption_date', saved_date, 'admission_reference', nullif(btrim(s.external_reference), '')
  ))
  from public.students s
  where r.workspace_id = school_id and r.released_class_id = target_class
    and r.academic_session = school_session and r.term = school_term and r.report_kind = report_period
    and r.withdrawn_at is null and r.published_at = now() and r.published_by = auth.uid()
    and s.workspace_id = r.workspace_id and s.id = r.student_id;
  return published_count;
end;
$$;

revoke all on function public.approve_learning_subject_gradebook_with_policy(uuid,uuid,text,text,text,jsonb,date,integer,integer) from public,anon;
grant execute on function public.approve_learning_subject_gradebook_with_policy(uuid,uuid,text,text,text,jsonb,date,integer,integer) to authenticated;

-- Older individual and class-batch routes have no expected policy revision.
-- Retain their unconfigured-school behavior, but never bypass a configured school.
create or replace function public.publish_learning_term_report(
  school_id uuid, target_learner uuid, school_session text, school_term text, report_kind text, selected_ids uuid[]
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  report jsonb;
  selected jsonb;
  report_id uuid;
begin
  perform private.guard_legacy_mastery_policy(school_id);
  if school_session is null or school_session !~ '^[0-9]{4}/[0-9]{4}$'
    or school_term is null or school_term not in ('First Term','Second Term','Third Term')
    or report_kind is null or report_kind not in ('midterm','term')
    or coalesce(cardinality(selected_ids), 0) not between 1 and 100
  then raise exception 'Choose a term, report type and up to 100 published assessments.'; end if;

  report := public.learning_term_report_preview(school_id, target_learner, school_session, school_term);
  select coalesce(jsonb_agg(item order by position), '[]'::jsonb) into selected
  from jsonb_array_elements(report->'assessments') with ordinality rows(item, position)
  where (item->>'id')::uuid = any(selected_ids);
  if jsonb_array_length(selected) <> cardinality(selected_ids) then
    raise exception 'The selected assessments changed. Preview the report again.';
  end if;

  if jsonb_typeof(report->'enrolled_subject_ids') = 'array' and
    (select count(distinct item->>'subject_id') from jsonb_array_elements(selected) entries(item))
      <> jsonb_array_length(report->'enrolled_subject_ids')
  then raise exception 'Select a result for every enrolled subject.'; end if;

  insert into private.learning_term_reports (workspace_id, student_id, academic_session, term, report_kind, published_by, snapshot)
  values (school_id, target_learner, school_session, school_term, report_kind, auth.uid(), jsonb_set(report - 'published_reports' - 'withdrawal_history' - 'enrolled_subject_ids', '{assessments}', selected))
  on conflict do nothing returning id into report_id;
  if report_id is null then raise exception 'This report is already published.'; end if;
  return report_id;
end;
$$;
create or replace function public.publish_learning_class_reports(
  school_id uuid, target_class uuid, school_session text, school_term text, report_kind text, expected_sources jsonb, mastery_cutoff integer default 60
) returns integer language plpgsql security definer set search_path = ''
as $$
declare
  sheet jsonb;
  learner jsonb;
  sources uuid[];
  new_report uuid;
  published_count integer := 0;
begin
  perform private.guard_legacy_mastery_policy(school_id);
  perform private.check_learning_enrolment_scope(school_id,target_class,school_session);
  perform 1 from public.classes c where c.id = target_class and c.workspace_id = school_id for update;
  sheet := public.get_learning_broadsheet_period(school_id,target_class,school_session,school_term,report_kind);
  if mastery_cutoff is null or mastery_cutoff not between 1 and 99 then raise exception 'Choose a mastery threshold from 1 to 99.'; end if;
  if expected_sources is distinct from sheet->'selected' then raise exception 'Reload the broadsheet. Selections have changed.'; end if;
  if jsonb_array_length(sheet->'learners') = 0 then raise exception 'There are no active learners in this class.'; end if;
  for learner in select value from jsonb_array_elements(sheet->'learners') loop
    if jsonb_typeof(learner->'subjects') is distinct from 'array' then raise exception 'Confirm subject enrolment for %.', learner->>'name'; end if;
    select array_agg((a->>'id')::uuid order by a->>'subject_id') into sources
    from jsonb_array_elements(learner->'assessments') a
    where a->>'id' = sheet->'selected'->>(a->>'subject_id')
      and exists (select from jsonb_each_text(a->'maxima') m where m.value::numeric > 0)
      and not exists (select from jsonb_each_text(a->'maxima') m where m.value::numeric > 0
        and a->'scores'->>m.key is null and not coalesce((a->'scores'->'excused') ? m.key,false));
    if coalesce(cardinality(sources),0) <> jsonb_array_length(learner->'subjects') then
      raise exception 'Complete every enrolled subject result for %.', learner->>'name';
    end if;
    new_report := public.publish_learning_term_report(school_id,(learner->>'id')::uuid,school_session,school_term,report_kind,sources);
    update private.learning_term_reports r
    set released_class_id = target_class,
      snapshot = r.snapshot || jsonb_build_object('mastery_progressing_at', mastery_cutoff, 'passport_photo',
        (select photo.jpeg from private.learning_passport_photos photo where photo.learner_id = r.student_id))
    where r.id = new_report;
    published_count := published_count + 1;
  end loop;
  return published_count;
end;
$$;
