-- Private academic oversight, never a new operational role or finance grant.
-- The current school owner is the Custodian. A generic Leader is a Guardian
-- only after the owner explicitly designates that exact active membership.
create table private.school_guardian_designations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  granted_by uuid not null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (workspace_id,user_id)
);
create table private.school_guardian_designation_audit (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  actor_id uuid,
  action text not null check(action in ('designate','revoke','membership_changed')),
  recorded_at timestamptz not null default now()
);
alter table private.school_guardian_designations enable row level security;
alter table private.school_guardian_designation_audit enable row level security;
revoke all on private.school_guardian_designations,private.school_guardian_designation_audit from public,anon,authenticated,service_role;

create function private.school_overview_authority(school_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select case when m.role='owner' then 'custodian'
    when m.role='leader' and exists (
      select 1 from private.school_guardian_designations g
      join public.workspace_members o on o.workspace_id=g.workspace_id and o.user_id=g.granted_by
      where g.workspace_id=m.workspace_id and g.user_id=m.user_id and g.revoked_at is null
        and o.role='owner' and o.status='active' and o.staff_removed_at is null
    ) then 'guardian' end
  from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
  where m.workspace_id=school_id and m.user_id=auth.uid() and m.status='active'
    and m.staff_removed_at is null and w.workspace_type='school' and w.access_status='active';
$$;
revoke all on function private.school_overview_authority(uuid) from public,anon,authenticated,service_role;

-- A suspended, removed, deleted or changed membership never silently regains
-- its old designation when reactivated. Loss of the granting owner also
-- invalidates those designations. Preserve a reason and actor in the audit.
create function private.revoke_changed_guardian_membership()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
   if (old.workspace_id,old.user_id,old.role,old.status,old.staff_removed_at)
      is not distinct from (new.workspace_id,new.user_id,new.role,new.status,new.staff_removed_at)
   then return new;end if;
 end if;
 with revoked as (
   update private.school_guardian_designations g set revoked_at=now()
   where g.workspace_id=old.workspace_id and g.revoked_at is null
     and (g.user_id=old.user_id or g.granted_by=old.user_id)
   returning g.workspace_id,g.user_id
 )
 insert into private.school_guardian_designation_audit(workspace_id,user_id,actor_id,action)
 select r.workspace_id,r.user_id,auth.uid(),'membership_changed' from revoked r
 where exists(select 1 from public.workspaces w where w.id=r.workspace_id);
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function private.revoke_changed_guardian_membership() from public,anon,authenticated,service_role;
create trigger revoke_changed_guardian_membership
 after update of workspace_id,user_id,role,status,staff_removed_at or delete on public.workspace_members
 for each row execute function private.revoke_changed_guardian_membership();

-- Candidate names are available only in this separate, deliberate
-- owner-only management action, never in the aggregate overview.
create function public.get_school_guardian_designations(school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if private.school_overview_authority(school_id) is distinct from 'custodian'
 then raise exception 'Only the school Custodian manages Guardian designations.' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',m.user_id,
   'name',coalesce(nullif(btrim(p.display_name),''),'Unnamed school leader'),
   'designated',exists(select 1 from private.school_guardian_designations g
     join public.workspace_members o on o.workspace_id=g.workspace_id and o.user_id=g.granted_by
     where g.workspace_id=m.workspace_id and g.user_id=m.user_id and g.revoked_at is null
       and o.role='owner' and o.status='active' and o.staff_removed_at is null))
   order by p.display_name,m.user_id)
 from public.workspace_members m left join public.profiles p on p.id=m.user_id
 where m.workspace_id=school_id and m.role='leader' and m.status='active' and m.staff_removed_at is null),'[]'::jsonb);
end $$;

create function public.set_school_guardian_designation(school_id uuid,leader_id uuid,designate boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if designate is null or leader_id is null then raise exception 'Choose a leader and grant or revoke.';end if;
 if private.school_overview_authority(school_id) is distinct from 'custodian'
 then raise exception 'Only the school Custodian manages Guardian designations.' using errcode='42501';end if;
 -- Serialize with membership changes and recheck current owner authority.
 perform 1 from public.workspace_members m where m.workspace_id=school_id
   and m.user_id in (auth.uid(),leader_id) order by m.user_id for update;
 perform 1 from public.workspaces w where w.id=school_id for share;
 if private.school_overview_authority(school_id) is distinct from 'custodian'
 then raise exception 'Only the school Custodian manages Guardian designations.' using errcode='42501';end if;
 if designate then
   if not exists(select 1 from public.workspace_members m where m.workspace_id=school_id and m.user_id=leader_id
       and m.role='leader' and m.status='active' and m.staff_removed_at is null)
   then raise exception 'Choose a current school leader in this exact school.' using errcode='42501';end if;
   insert into private.school_guardian_designations as g(workspace_id,user_id,granted_by,granted_at,revoked_at)
   values(school_id,leader_id,auth.uid(),now(),null)
   on conflict(workspace_id,user_id) do update set granted_by=excluded.granted_by,granted_at=excluded.granted_at,revoked_at=null
   where g.revoked_at is not null or g.granted_by is distinct from excluded.granted_by;
   if not found then return;end if;
 else
   update private.school_guardian_designations g set revoked_at=now()
   where g.workspace_id=school_id and g.user_id=leader_id and g.revoked_at is null;
   if not found then return;end if;
 end if;
 insert into private.school_guardian_designation_audit(workspace_id,user_id,actor_id,action)
 values(school_id,leader_id,auth.uid(),case when designate then 'designate' else 'revoke' end);
end $$;

-- One authenticated, aggregate-only RPC per overview visit. The permission
-- gate runs before any school-wide aggregate, including for ordinary admins.
create function public.get_school_custodian_overview(school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare authority text:=private.school_overview_authority(school_id);
begin
 if authority is null then return null;end if;
 return (
 with learners as materialized (
   select s.id,s.class_id,c.id as active_class_id,c.academic_session
   from public.students s left join public.classes c on c.id=s.class_id and c.workspace_id=school_id and c.active
   where s.workspace_id=school_id and s.active
 ), staff as materialized (
   select m.user_id,m.role from public.workspace_members m where m.workspace_id=school_id
     and m.status='active' and m.staff_removed_at is null and m.role in ('owner','admin','leader','teacher')
 ), teaching as materialized (
   select t.teacher_id,t.class_id,t.subject_id
   from public.teaching_assignments t join staff st on st.user_id=t.teacher_id
   join public.classes c on c.id=t.class_id and c.workspace_id=school_id and c.active
   join public.subjects s on s.id=t.subject_id and s.workspace_id=school_id and s.active
   where t.workspace_id=school_id and t.active
 ), parents as materialized (
   select p.id,p.account_id,(nullif(btrim(p.email),'') is not null or nullif(btrim(p.phone),'') is not null or nullif(btrim(p.alternate_phone),'') is not null) as has_contact
   from private.family_directory p where p.workspace_id=school_id and p.active
 ), linked_parents as materialized (
   select distinct l.parent_id,l.learner_id from private.family_directory_links l
   join parents p on p.id=l.parent_id join learners s on s.id=l.learner_id where l.workspace_id=school_id
 ), active_parents as materialized (
   select distinct p.id as directory_id,a.id as account_id
   from parents p join private.learning_parent_accounts a on a.id=p.account_id and a.workspace_id=school_id
   where a.activated_at is not null and a.revoked_at is null
     and exists(select 1 from private.learning_parent_links l join learners s on s.id=l.learner_id where l.parent_id=a.id)
 ), student_logins as materialized (
   select s.id,a.active and not a.password_change_pending and m.status='active' and m.role='student' as ready,
     a.password_change_pending as temporary
   from learners s join public.student_accounts a on a.student_id=s.id and a.workspace_id=school_id
   left join public.workspace_members m on m.workspace_id=school_id and m.user_id=a.user_id and m.staff_removed_at is null
 ), assessments as materialized (
   select a.id,a.status from public.assessments a where a.workspace_id=school_id and a.status<>'archived'
 ), assessment_delivery as materialized (
   select c.id,c.cbt_enabled,c.opens_at,c.closes_at,r.action
   from private.learning_cbts c left join assessments a on a.id=c.assessment_id
   left join lateral (select rr.action from private.learning_result_reviews rr where rr.cbt_id=c.id order by rr.revision desc limit 1) r on true
   where c.workspace_id=school_id and (c.assessment_id is null or a.id is not null)
 )
 select jsonb_build_object(
   'authority',authority,
   'learners',(select count(*) from learners),
   'activeClasses',(select count(*) from public.classes c where c.workspace_id=school_id and c.active),
   'activeSubjects',(select count(*) from public.subjects s where s.workspace_id=school_id and s.active),
   'activeTeachers',(select count(*) from staff where role='teacher'),
   'teachingStaff',(select count(distinct teacher_id) from teaching),
   'teachingAssignments',(select count(*) from teaching),
   'activeDirectoryParents',(select count(*) from parents),
   'linkedParents',(select count(distinct parent_id) from linked_parents),
   'contactsRecorded',(select count(*) from parents p where p.has_contact and exists(select 1 from linked_parents l where l.parent_id=p.id)),
   'activatedParents',(select count(*) from active_parents),
   'activeLearnerLogins',(select count(*) from student_logins where ready),
   'temporaryLearnerLogins',(select count(*) from student_logins where temporary),
   'learnersWithoutClass',(select count(*) from learners where active_class_id is null),
   'learnersWithoutParent',(select count(*) from learners s where not exists(select 1 from linked_parents l where l.learner_id=s.id)),
   'learnersWithoutActivatedParent',(select count(*) from learners s where not exists(
     select 1 from private.learning_parent_links l join active_parents a on a.account_id=l.parent_id where l.learner_id=s.id)),
   'learnersWithoutReadyLogin',(select count(*) from learners s where not exists(select 1 from student_logins l where l.id=s.id and l.ready)),
   'learnersWithoutExplicitSubjects',(select count(*) from learners s where s.active_class_id is not null and not exists(
     select 1 from private.learning_subject_enrolments e where e.workspace_id=school_id and e.student_id=s.id
       and e.class_id=s.active_class_id and e.academic_session=s.academic_session
       and cardinality(e.subject_ids)>0
       and not exists(select 1 from unnest(e.subject_ids) elected(subject_id)
         where not exists(select 1 from teaching t where t.class_id=s.active_class_id and t.subject_id=elected.subject_id)))),
   'teachersWithoutAssignment',(select count(*) from staff st where st.role='teacher' and not exists(select 1 from teaching t where t.teacher_id=st.user_id)),
   'assessments',(select count(*) from assessments),
   'validatedAssessments',(select count(*) from assessments where status='validated'),
   'assignedCbts',(select count(*) from assessment_delivery where cbt_enabled),
   'scheduledCbts',(select count(*) from assessment_delivery where cbt_enabled and opens_at>now()),
   'openCbts',(select count(*) from assessment_delivery where cbt_enabled and (opens_at is null or opens_at<=now()) and (closes_at is null or closes_at>now())),
   'pendingResultReview',(select count(*) from assessment_delivery where action='submitted'),
   'publishedAssessmentResults',(select count(*) from assessment_delivery where action='published'),
   'publishedLearnerReports',(select count(*) from private.learning_term_reports r join learners s on s.id=r.student_id where r.workspace_id=school_id and r.withdrawn_at is null)
 )
 );
end $$;
revoke all on function public.get_school_custodian_overview(uuid),public.get_school_guardian_designations(uuid),public.set_school_guardian_designation(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.get_school_custodian_overview(uuid),public.get_school_guardian_designations(uuid),public.set_school_guardian_designation(uuid,uuid,boolean) to authenticated;
