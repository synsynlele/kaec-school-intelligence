-- Snapshot the learner delivery scope; do not rewrite results or manufacture enrolments.
alter table private.learning_cbts
  add column delivery_subject_id uuid,
  add column delivery_session text,
  add column delivery_scope_confirmed boolean not null default false;
alter table private.learning_class_work
  add column delivery_subject_id uuid,
  add column delivery_session text,
  add column delivery_scope_confirmed boolean not null default false;

create function private.learning_delivery_scope(source_id uuid, school_id uuid, target_class uuid)
returns table(subject_id uuid, academic_session text, confirmed boolean)
language sql stable security invoker set search_path = '' as $$
  select a.subject_id, c.academic_session,
    coalesce(c.active and c.academic_session ~ '^[0-9]{4}/[0-9]{4}$'
      and (nullif(btrim(a.blueprint->>'academicSession'),'') = c.academic_session
        or (a.subject_id is null and nullif(btrim(a.blueprint->>'academicSession'),'') is null))
      and (case when a.subject_id is null then nullif(btrim(a.blueprint->>'subject'),'') is null
        else exists(select from public.subjects s where s.id=a.subject_id and s.workspace_id=school_id) end),false)
  from public.assessments a
  join public.classes c on c.id=a.class_id and c.workspace_id=a.workspace_id
  where a.id=source_id and a.workspace_id=school_id and a.class_id=target_class;
$$;

-- Historic unsubmitted deliveries with a verifiable scope remain available to
-- enrolled learners; uncertain legacy scopes fail closed. Own feedback survives.
with scopes as (
  select c.id, s.* from private.learning_cbts c
  cross join lateral private.learning_delivery_scope(c.assessment_id,c.workspace_id,c.class_id) s
  where c.cbt_enabled
)
update private.learning_cbts c set delivery_subject_id=s.subject_id,
  delivery_session=s.academic_session, delivery_scope_confirmed=s.confirmed
from scopes s where c.id=s.id;
with scopes as (
  select w.assessment_id, s.* from private.learning_class_work w
  cross join lateral private.learning_delivery_scope(w.assessment_id,w.workspace_id,w.class_id) s
)
update private.learning_class_work w set delivery_subject_id=s.subject_id,
  delivery_session=s.academic_session, delivery_scope_confirmed=s.confirmed
from scopes s where w.assessment_id=s.assessment_id;

create function private.capture_learning_cbt_delivery_scope()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not new.cbt_enabled then return new; end if;
  if tg_op='UPDATE' then
    if old.cbt_enabled then
      if (new.assessment_id,new.workspace_id,new.class_id,new.delivery_subject_id,new.delivery_session,new.delivery_scope_confirmed)
        is distinct from (old.assessment_id,old.workspace_id,old.class_id,old.delivery_subject_id,old.delivery_session,old.delivery_scope_confirmed)
        -- Preserve the existing ON DELETE SET NULL archival behavior.
        and not (old.assessment_id is not null and new.assessment_id is null
          and (new.workspace_id,new.class_id,new.delivery_subject_id,new.delivery_session,new.delivery_scope_confirmed)
            is not distinct from (old.workspace_id,old.class_id,old.delivery_subject_id,old.delivery_session,old.delivery_scope_confirmed))
        and not (old.class_id is not null and new.class_id is null
          and (new.assessment_id,new.workspace_id,new.delivery_subject_id,new.delivery_session,new.delivery_scope_confirmed)
            is not distinct from (old.assessment_id,old.workspace_id,old.delivery_subject_id,old.delivery_session,old.delivery_scope_confirmed))
      then raise exception 'The assigned CBT delivery scope cannot be changed.'; end if;
      return new;
    end if;
  end if;
  select subject_id,academic_session,confirmed into new.delivery_subject_id,new.delivery_session,new.delivery_scope_confirmed
    from private.learning_delivery_scope(new.assessment_id,new.workspace_id,new.class_id);
  if not coalesce(new.delivery_scope_confirmed,false) then
    raise exception 'Confirm the assessment subject, class and academic session before assigning CBT.';
  end if;
  return new;
end $$;

create trigger capture_learning_cbt_delivery_scope before insert or update on private.learning_cbts
for each row execute function private.capture_learning_cbt_delivery_scope();

create function private.capture_learning_class_work_delivery_scope()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  select subject_id,academic_session,confirmed into new.delivery_subject_id,new.delivery_session,new.delivery_scope_confirmed
    from private.learning_delivery_scope(new.assessment_id,new.workspace_id,new.class_id);
  if not coalesce(new.delivery_scope_confirmed,false) then
    raise exception 'Confirm the assignment subject, class and academic session before publishing.';
  end if;
  return new;
end $$;
-- Explicit republishing is allowed to replace the snapshot. Merely editing a
-- source assessment does not change the existing publication's audience.
create trigger capture_learning_class_work_delivery_scope before insert or update on private.learning_class_work
for each row execute function private.capture_learning_class_work_delivery_scope();

create function private.learning_delivery_allows(
  learner public.students, school_id uuid, target_class uuid, school_session text,
  target_subject uuid, scope_confirmed boolean
) returns boolean language sql stable security invoker set search_path = '' as $$
  select coalesce(scope_confirmed and learner.active and learner.workspace_id=school_id
    and learner.class_id=target_class and exists(select from public.classes c
      where c.id=target_class and c.workspace_id=school_id and c.active and c.academic_session=school_session)
    and (target_subject is null or exists(select from private.learning_subject_enrolments e
      where e.workspace_id=school_id and e.class_id=target_class and e.student_id=learner.id
        and e.academic_session=school_session and target_subject=any(e.subject_ids))),false);
$$;

revoke all on function private.learning_delivery_scope(uuid,uuid,uuid),
  private.capture_learning_cbt_delivery_scope(), private.capture_learning_class_work_delivery_scope(),
  private.learning_delivery_allows(public.students,uuid,uuid,text,uuid,boolean) from public,anon,authenticated;

create or replace function public.get_learning_cbts(target_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  learner public.students := private.learning_cbt_student();
  result jsonb;
begin
  if learner.id is null then raise exception 'An active learner account is required.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'title', c.title, 'feedback', private.learning_visible_feedback(s.feedback, case when not c.shuffle_questions then c.closes_at end),
    'opensAt', c.opens_at, 'closesAt', c.closes_at,
    'availability', case when c.opens_at > statement_timestamp() then 'scheduled'
      when c.closes_at <= statement_timestamp() then 'closed' else 'open' end,
    'questions', case when target_id is not null and s.cbt_id is null
      and (c.opens_at is null or (c.opens_at <= statement_timestamp() and c.closes_at > statement_timestamp())) then (
      select jsonb_agg(q.value - 'correct' order by case when c.shuffle_questions then md5(concat_ws(':', c.id, learner.id, q.value->>'id')) end, q.ordinality)
      from jsonb_array_elements(c.questions) with ordinality q
    ) end
  ) order by c.assigned_at desc), '[]'::jsonb) into result
  from private.learning_cbts c
  left join private.learning_cbt_submissions s on s.cbt_id = c.id and s.student_id = learner.id
  where c.cbt_enabled and c.workspace_id = learner.workspace_id
    and (s.cbt_id is not null or private.learning_delivery_allows(learner,c.workspace_id,c.class_id,c.delivery_session,c.delivery_subject_id,c.delivery_scope_confirmed))
    and (target_id is null or c.id = target_id);
  return result;
end;
$$;

create or replace function public.submit_learning_cbt(target_id uuid, responses jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  learner public.students := private.learning_cbt_student();
  assignment private.learning_cbts;
  result jsonb;
begin
  if learner.id is null then raise exception 'An active learner account is required.'; end if;

  select private.learning_visible_feedback(s.feedback, case when not c.shuffle_questions then c.closes_at end) into result from private.learning_cbt_submissions s
    join private.learning_cbts c on c.id = s.cbt_id
    where s.cbt_id = target_id and s.student_id = learner.id and c.workspace_id = learner.workspace_id;
  if found then return result; end if;

  select * into assignment from private.learning_cbts
    where id = target_id and cbt_enabled and workspace_id = learner.workspace_id
      and private.learning_delivery_allows(learner,workspace_id,class_id,delivery_session,delivery_subject_id,delivery_scope_confirmed) for share;
  if not found then raise exception 'CBT unavailable.'; end if;

  if assignment.opens_at > statement_timestamp() then raise exception 'This CBT has not opened yet.'; end if;
  if assignment.closes_at <= statement_timestamp() then raise exception 'This CBT has closed.'; end if;

  if jsonb_typeof(responses) is distinct from 'object' or octet_length(responses::text) > 262144 then
    raise exception 'Invalid or oversized response.';
  end if;
  if exists (
    select 1 from jsonb_each(responses) r
    left join jsonb_array_elements(assignment.questions) q on q->>'id' = r.key
    where q is null or jsonb_typeof(r.value) <> 'string'
      or (q->>'type' = 'objective' and not ((q->'options') ? (r.value #>> '{}')))
  ) then raise exception 'Invalid answer.'; end if;

  with questions as (
    select q.value as question, q.ordinality as position, responses->>(q.value->>'id') as answer
    from jsonb_array_elements(assignment.questions) with ordinality q
  ), scored as (
    select *, case when question->>'type' = 'objective' then
      case when answer = question->>'correct' then (question->>'marks')::numeric else 0 end
    end as earned
    from questions
  )
  select jsonb_build_object(
    'earned', coalesce(sum(earned), 0),
    'possible', coalesce(sum((question->>'marks')::numeric) filter (where earned is not null), 0),
    'awaitingMarking', count(*) filter (where earned is null),
    'review', jsonb_agg(question || jsonb_build_object('answer', answer, 'earned', earned) order by case when assignment.shuffle_questions then md5(concat_ws(':', assignment.id, learner.id, question->>'id')) end, position)
  ) into result from scored;

  insert into private.learning_cbt_submissions(cbt_id, student_id, answers, feedback)
    values (target_id, learner.id, responses, result)
    on conflict (cbt_id, student_id) do nothing;
  return (select private.learning_visible_feedback(s.feedback, case when not assignment.shuffle_questions then assignment.closes_at end) from private.learning_cbt_submissions s
          where s.cbt_id = target_id and s.student_id = learner.id);
end;
$$;


create or replace function public.get_my_learning_class_work(target_id uuid default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',w.assessment_id,'kind',w.kind,'title',w.title,'subject',w.subject,'due_on',w.due_on,
    'instructions',case when target_id is not null then w.instructions end,
    'tasks',case when target_id is not null then w.tasks end
  ) order by w.due_on nulls last,w.published_at desc,w.assessment_id),'[]'::jsonb)
  from private.learning_cbt_student() l
  join private.learning_class_work w on w.workspace_id = l.workspace_id and w.class_id = l.class_id
  join public.classes c on c.id = w.class_id and c.workspace_id = w.workspace_id and c.active
  join public.assessments a on a.id = w.assessment_id and a.workspace_id = w.workspace_id and a.status = 'validated' and a.class_id = w.class_id
  where (target_id is null or w.assessment_id = target_id)
    and private.learning_delivery_allows(l,w.workspace_id,w.class_id,w.delivery_session,w.delivery_subject_id,w.delivery_scope_confirmed);
$$;


-- Reuse the existing preview staff-status read, without exposing learner identities.
create or replace function public.get_learning_cbt_staff_status(source_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  assigned private.learning_cbts := private.learning_score_sheet_assignment(source_id, false);
  source public.assessments;
  subject_id uuid;
  school_session text;
  scope_ok boolean;
  expected_count int;
  unconfirmed_count int;
  class_count int;
  target_class uuid;
begin
  select a.* into source from public.assessments a
  join public.workspaces w on w.id=a.workspace_id and w.workspace_type='school' and w.access_status='active'
  where a.id=source_id and coalesce(private.can_view_teacher_artifact(a.workspace_id,'assessment',source_id),false)
    and coalesce(private.has_workspace_role(a.workspace_id,array['owner','admin','leader','teacher']),false);
  if not found then return null; end if;
  target_class := source.class_id;
  if assigned.cbt_enabled then
    subject_id:=assigned.delivery_subject_id;
    school_session:=assigned.delivery_session;
    scope_ok:=assigned.delivery_scope_confirmed;
    target_class:=assigned.class_id;
  else
    select s.subject_id,s.academic_session,s.confirmed into subject_id,school_session,scope_ok
    from private.learning_delivery_scope(source.id,source.workspace_id,target_class) s;
  end if;
  if scope_ok then
    select count(*), count(*) filter (where subject_id is null or subject_id=any(e.subject_ids)),
      count(*) filter (where subject_id is not null and e.student_id is null)
      into class_count,expected_count,unconfirmed_count
    from public.students l
    left join private.learning_subject_enrolments e on e.workspace_id=l.workspace_id and e.class_id=l.class_id
      and e.student_id=l.id and e.academic_session=school_session
    where l.workspace_id=source.workspace_id and l.class_id=target_class and l.active;
  end if;
  return jsonb_build_object('enabled',coalesce(assigned.cbt_enabled,false),'opensAt',assigned.opens_at,'closesAt',assigned.closes_at,
    'delivery',jsonb_build_object('confirmed',coalesce(scope_ok,false),'classCount',class_count,
      'eligibleCount',expected_count,'unconfirmedCount',unconfirmed_count));
end $$;

-- A restart must not remove a previously submitted attempt from a learner now ineligible to retake it.
create or replace function public.restart_learning_cbt(source_id uuid, learner_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare assignment private.learning_cbts; previous private.learning_cbt_submissions;
begin
  select * into assignment from private.learning_cbts c where c.assessment_id=source_id and c.cbt_enabled for update;
  if not found or not coalesce(private.has_workspace_role(assignment.workspace_id,array['owner','admin','leader','teacher']),false)
    or not coalesce(private.can_view_teacher_artifact(assignment.workspace_id,'assessment',source_id),false)
    or not exists(select from public.workspaces w where w.id=assignment.workspace_id and w.workspace_type='school' and w.access_status='active')
    or not exists(select from public.students s where s.id=learner_id and s.workspace_id=assignment.workspace_id and private.learning_delivery_allows(s,assignment.workspace_id,assignment.class_id,assignment.delivery_session,assignment.delivery_subject_id,assignment.delivery_scope_confirmed))
  then raise exception 'CBT or learner unavailable.'; end if;
  if assignment.closes_at<=statement_timestamp() then raise exception 'The CBT window has closed.'; end if;
  if (select action from private.learning_result_reviews where cbt_id=assignment.id order by revision desc limit 1) in ('submitted','published')
  then raise exception 'This assessment is already under review or published.'; end if;
  delete from private.learning_cbt_submissions s where s.cbt_id=assignment.id and s.student_id=learner_id returning * into previous;
  if not found then raise exception 'There is no submitted attempt to restart.'; end if;
  insert into private.learning_cbt_restarts(cbt_id,student_id,restarted_by,previous_submission)
    values(assignment.id,learner_id,auth.uid(),to_jsonb(previous));
end $$;
