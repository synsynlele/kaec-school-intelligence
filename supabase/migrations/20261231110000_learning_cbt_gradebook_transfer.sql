-- A reviewed, one-way transfer from a selected CBT into blank Class Results objective marks.
-- Never rewrites the assessment, its attempts, or published reports.
create table private.learning_cbt_gradebook_imports (
  workspace_id uuid not null, class_id uuid not null, session text not null,
  term text not null, period text not null, subject_id uuid not null, student_id uuid not null,
  source_id uuid not null, cbt_id uuid not null, source_revision jsonb not null,
  destination_max numeric not null, imported_mark numeric not null,
  imported_by uuid references auth.users(id) on delete set null,
  imported_at timestamptz not null default now(),
  primary key (workspace_id,class_id,session,term,period,subject_id,student_id)
);
create table private.learning_cbt_gradebook_receipts (
  request_id uuid primary key, actor_id uuid not null,
  reviewed jsonb not null, result jsonb not null,
  imported_at timestamptz not null default now()
);
alter table private.learning_cbt_gradebook_imports enable row level security;
alter table private.learning_cbt_gradebook_receipts enable row level security;
revoke all on private.learning_cbt_gradebook_imports, private.learning_cbt_gradebook_receipts from public,anon,authenticated;

create function private.learning_cbt_gradebook_context(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,target_subject uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare roster jsonb; chosen jsonb;
begin
  roster:=public.get_learning_subject_gradebook(school_id,target_class,school_session,school_term,report_period);
  if coalesce((roster->>'historical')::boolean,false) or not exists(
    select 1 from public.classes c where (c.id,c.workspace_id,c.academic_session)=(target_class,school_id,school_session)
  ) then raise exception 'Historical class results are read-only.'; end if;
  select value into chosen from jsonb_array_elements(roster->'subjects') where value->>'id'=target_subject::text;
  if chosen is null then raise exception 'You are not assigned to this class subject.'; end if;
  if exists(select 1 from private.learning_term_reports r
      where r.workspace_id=school_id and r.academic_session=school_session and r.term=school_term and r.report_kind=report_period
        and (r.released_class_id=target_class or (r.released_class_id is null and exists(
          select 1 from public.students s where s.workspace_id=school_id and s.class_id=target_class and s.id=r.student_id))))
  then raise exception 'Official or previously published results cannot receive CBT imports.'; end if;
  if jsonb_typeof(chosen->'sheet'->'maxima'->'objective') is distinct from 'number'
    or (chosen->'sheet'->'maxima'->>'objective')::numeric<=0
  then raise exception 'Save the subject component maxima with Objective greater than zero first.'; end if;
  return jsonb_build_object('sheet',chosen->'sheet','learners',roster->'learners');
end $$;

create function private.learning_cbt_gradebook_sources(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,target_subject uuid)
returns table(source_id uuid,cbt_id uuid,title text,kind text,possible numeric)
language sql stable security definer set search_path='' as $$
  select a.id,c.id,c.title,a.blueprint->>'assessmentKind',
    (private.learning_section_maxima(c.questions)->>'objective')::numeric
  from public.assessments a join private.learning_cbts c on c.assessment_id=a.id
  where a.workspace_id=school_id and a.class_id=target_class and a.subject_id=target_subject
    and c.workspace_id=school_id and c.class_id=target_class and c.cbt_enabled
    and coalesce(private.can_view_teacher_artifact(school_id,'assessment',a.id),false)
    and a.blueprint->>'academicSession'=school_session and lower(btrim(a.blueprint->>'term'))=lower(btrim(school_term))
    and a.blueprint->>'assessmentKind'=case report_period when 'midterm' then 'test' when 'term' then 'exam' end
    -- A newer delivery scope must agree with the destination. Older installations use conservative
    -- creation evidence only; source edits after assignment require manual entry.
    and (case when to_jsonb(c) ? 'delivery_scope_confirmed'
      then coalesce((to_jsonb(c)->>'delivery_scope_confirmed')::boolean,false)
        and to_jsonb(c)->>'delivery_subject_id'=target_subject::text
        and to_jsonb(c)->>'delivery_session'=school_session
      else a.updated_at<=c.assigned_at end)
    and a.updated_at<=c.assigned_at
    and (private.learning_section_maxima(c.questions)->>'objective')::numeric>0
    and (c.section_maxima is null or c.section_maxima->'objective'=private.learning_section_maxima(c.questions)->'objective')
$$;

create function public.list_learning_cbt_gradebook_sources(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,target_subject uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.learning_cbt_gradebook_context(school_id,target_class,school_session,school_term,report_period,target_subject);
  return coalesce((select jsonb_agg(to_jsonb(s) order by s.title,s.source_id)
    from private.learning_cbt_gradebook_sources(school_id,target_class,school_session,school_term,report_period,target_subject) s),'[]');
end $$;

create function public.preview_learning_cbt_gradebook_transfer(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,target_subject uuid,selected_source uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare context jsonb; source record; learner jsonb; attempt private.learning_cbt_submissions;
  prior private.learning_cbt_gradebook_imports; target_max numeric; old_mark jsonb; earned numeric; scaled numeric;
  revision jsonb; state text; rows jsonb:='[]'; restart_id bigint; valid_attempt boolean; excused_objective boolean;
begin
  context:=private.learning_cbt_gradebook_context(school_id,target_class,school_session,school_term,report_period,target_subject);
  select * into source from private.learning_cbt_gradebook_sources(school_id,target_class,school_session,school_term,report_period,target_subject) s where s.source_id=selected_source;
  if not found then raise exception 'Selected CBT cannot be verified for this exact class, subject, session, term and exam type.'; end if;
  target_max:=(context->'sheet'->'maxima'->>'objective')::numeric;
  for learner in select value from jsonb_array_elements(context->'learners') where value->'subjects' ? target_subject::text order by value->>'id' loop
    select * into attempt from private.learning_cbt_submissions s where s.cbt_id=source.cbt_id and s.student_id=(learner->>'id')::uuid;
    select coalesce(max(r.id),0) into restart_id from private.learning_cbt_restarts r where r.cbt_id=source.cbt_id and r.student_id=(learner->>'id')::uuid;
    select exists(select 1 from private.learning_paper_scores p where p.cbt_id=source.cbt_id and p.student_id=(learner->>'id')::uuid and 'objective'=any(p.excused)) into excused_objective;
    old_mark:=context->'sheet'->'marks'->(learner->>'id')->'objective';
    select * into prior from private.learning_cbt_gradebook_imports p where
      (p.workspace_id,p.class_id,p.session,p.term,p.period,p.subject_id,p.student_id)=
      (school_id,target_class,school_session,school_term,report_period,target_subject,(learner->>'id')::uuid);
    valid_attempt:=attempt.cbt_id is not null and jsonb_typeof(attempt.feedback->'earned')='number' and jsonb_typeof(attempt.feedback->'possible')='number';
    earned:=null; scaled:=null;
    if valid_attempt then
      earned:=(attempt.feedback->>'earned')::numeric;
      valid_attempt:= (attempt.feedback->>'possible')::numeric=source.possible and earned>=0 and earned<=source.possible;
      if valid_attempt then scaled:=least(target_max,round(earned*target_max/source.possible,2)); end if;
    end if;
    revision:=jsonb_build_object('submitted_at',attempt.submitted_at,'restart_id',restart_id,'earned',earned,'possible',source.possible,'attempt_possible',attempt.feedback->'possible','objective_excused',excused_objective);
    state:=case
      when prior.student_id is not null and (not coalesce(valid_attempt,false) or prior.source_id<>selected_source or prior.cbt_id<>source.cbt_id or prior.source_revision is distinct from revision or prior.destination_max<>target_max or old_mark is distinct from to_jsonb(prior.imported_mark)) then 'source_changed'
      when prior.student_id is not null then 'already_imported'
      when old_mark is not null and old_mark<>'null' then 'existing_mark'
      when excused_objective then 'excused'
      when attempt.cbt_id is null and restart_id>0 then 'restarted'
      when attempt.cbt_id is null then 'missing'
      when not coalesce(valid_attempt,false) then 'invalid'
      else 'ready' end;
    rows:=rows||jsonb_build_array(jsonb_build_object('learner_id',learner->>'id','state',state,'revision',revision,'mark',scaled,'existing',old_mark));
  end loop;
  return jsonb_build_object('scope',jsonb_build_array(school_id,target_class,school_session,school_term,report_period,target_subject),
    'source',to_jsonb(source),'destination_max',target_max,'rows',rows,'sheet',context->'sheet');
end $$;

create function public.apply_learning_cbt_gradebook_transfer(school_id uuid,target_class uuid,school_session text,school_term text,report_period text,target_subject uuid,selected_source uuid,request_id uuid,reviewed_preview jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare current_preview jsonb; row_item jsonb; receipt private.learning_cbt_gradebook_receipts; new_sheet jsonb; marks jsonb; changed integer:=0; result jsonb; learner_key text;
begin
  -- Shares existing gradebook/publication lock order; source lock excludes concurrent submissions/restarts.
  perform 1 from public.workspaces w where w.id=school_id for share;
  perform 1 from public.classes c where c.id=target_class and c.workspace_id=school_id for update;
  perform 1 from public.workspace_members m where m.workspace_id=school_id and m.user_id=auth.uid() for share;
  perform 1 from public.teaching_assignments a where a.workspace_id=school_id and a.class_id=target_class and a.subject_id=target_subject for share;
  perform private.learning_cbt_gradebook_context(school_id,target_class,school_session,school_term,report_period,target_subject);
  perform 1 from public.assessments a where a.id=selected_source and a.workspace_id=school_id for share;
  perform 1 from private.learning_cbts c where c.assessment_id=selected_source and c.workspace_id=school_id for update;
  perform 1 from private.learning_paper_scores p join private.learning_cbts c on c.id=p.cbt_id where c.assessment_id=selected_source and c.workspace_id=school_id for share of p;
  perform 1 from public.students s where s.workspace_id=school_id and s.class_id=target_class for share;
  perform 1 from private.learning_subject_enrolments e where e.workspace_id=school_id and e.class_id=target_class and e.academic_session=school_session for share;
  select * into receipt from private.learning_cbt_gradebook_receipts r where r.request_id=apply_learning_cbt_gradebook_transfer.request_id;
  if found then
    if receipt.actor_id<>auth.uid() or receipt.reviewed is distinct from reviewed_preview
      or receipt.reviewed->'scope' is distinct from jsonb_build_array(school_id,target_class,school_session,school_term,report_period,target_subject)
      or receipt.reviewed->'source'->>'source_id' is distinct from selected_source::text
    then raise exception 'Transfer receipt does not match this request.'; end if;
    return receipt.result;
  end if;
  current_preview:=public.preview_learning_cbt_gradebook_transfer(school_id,target_class,school_session,school_term,report_period,target_subject,selected_source);
  if current_preview is distinct from reviewed_preview then raise exception 'Marks, enrolment or CBT attempts changed. Review a fresh preview.' using errcode='40001'; end if;
  new_sheet:=current_preview->'sheet'; marks:=new_sheet->'marks';
  for row_item in select value from jsonb_array_elements(current_preview->'rows') where value->>'state'='ready' loop
    learner_key:=row_item->>'learner_id';
    marks:=jsonb_set(marks,array[learner_key],coalesce(marks->learner_key,'{}')||jsonb_build_object('objective',row_item->'mark'),true);
    insert into private.learning_cbt_gradebook_imports(workspace_id,class_id,session,term,period,subject_id,student_id,source_id,cbt_id,source_revision,destination_max,imported_mark,imported_by)
    values(school_id,target_class,school_session,school_term,report_period,target_subject,learner_key::uuid,selected_source,(current_preview->'source'->>'cbt_id')::uuid,row_item->'revision',(current_preview->>'destination_max')::numeric,(row_item->>'mark')::numeric,auth.uid());
    changed:=changed+1;
  end loop;
  if changed>0 then
    perform public.save_learning_subject_gradebook(school_id,target_class,school_session,school_term,report_period,target_subject,jsonb_set(new_sheet,'{marks}',marks),new_sheet);
  end if;
  result:=jsonb_build_object('imported',changed,'request_id',request_id);
  insert into private.learning_cbt_gradebook_receipts(request_id,actor_id,reviewed,result) values(request_id,auth.uid(),current_preview,result);
  return result;
end $$;

revoke all on function private.learning_cbt_gradebook_context(uuid,uuid,text,text,text,uuid),
 private.learning_cbt_gradebook_sources(uuid,uuid,text,text,text,uuid) from public,anon,authenticated;
revoke all on function public.list_learning_cbt_gradebook_sources(uuid,uuid,text,text,text,uuid),
 public.preview_learning_cbt_gradebook_transfer(uuid,uuid,text,text,text,uuid,uuid),
 public.apply_learning_cbt_gradebook_transfer(uuid,uuid,text,text,text,uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.list_learning_cbt_gradebook_sources(uuid,uuid,text,text,text,uuid),
 public.preview_learning_cbt_gradebook_transfer(uuid,uuid,text,text,text,uuid,uuid),
 public.apply_learning_cbt_gradebook_transfer(uuid,uuid,text,text,text,uuid,uuid,uuid,jsonb) to authenticated;
