-- HQLS v2: six stages for new lessons; all historical stages and snapshots remain intact.
-- Additive migration: the old RPC remains available to older deployed clients.
alter table public.lesson_stages drop constraint lesson_stage_number_key_match;
alter table public.lesson_stages add constraint lesson_stage_number_key_match check (
  (stage_number = 1 and stage_key = 'awakening')
  or (stage_number = 2 and stage_key = 'exploration')
  or (stage_number = 3 and stage_key = 'micro_illumination')
  or (stage_number = 4 and stage_key = 'trial_first')
  or (stage_number = 5 and stage_key = 'full_illumination')
  or (stage_number = 6 and stage_key = 'trial_second')
  or (stage_number in (6, 7) and stage_key = 'integration')
);

create or replace function public.create_hqls_lesson_draft_v2(
  target_workspace_id uuid,
  target_title text,
  target_topic text,
  target_objective text,
  target_age_range text default null,
  target_duration_minutes integer default null,
  target_class_id uuid default null,
  target_subject_id uuid default null,
  target_source_context jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  created_lesson_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if nullif(btrim(target_title), '') is null then
    raise exception 'Lesson title is required';
  end if;

  if nullif(btrim(target_topic), '') is null then
    raise exception 'Lesson topic is required';
  end if;

  if nullif(btrim(target_objective), '') is null then
    raise exception 'Lesson objective is required';
  end if;

  insert into public.lessons (
    workspace_id,
    created_by,
    class_id,
    subject_id,
    title,
    topic,
    age_range,
    duration_minutes,
    objective,
    status,
    source_context
  )
  values (
    target_workspace_id,
    auth.uid(),
    target_class_id,
    target_subject_id,
    btrim(target_title),
    btrim(target_topic),
    nullif(btrim(target_age_range), ''),
    target_duration_minutes,
    btrim(target_objective),
    'draft',
    coalesce(target_source_context, '[]'::jsonb)
  )
  returning id into created_lesson_id;

  insert into public.lesson_stages (lesson_id, stage_number, stage_key, content, validation)
  values
    (created_lesson_id, 1, 'awakening', '{}'::jsonb, '{}'::jsonb),
    (created_lesson_id, 2, 'exploration', '{}'::jsonb, '{}'::jsonb),
    (created_lesson_id, 3, 'micro_illumination', '{}'::jsonb, '{}'::jsonb),
    (created_lesson_id, 4, 'trial_first', '{}'::jsonb, '{}'::jsonb),
    (created_lesson_id, 5, 'full_illumination', '{}'::jsonb, '{}'::jsonb),
    (created_lesson_id, 6, 'integration', '{}'::jsonb, '{}'::jsonb);

  return created_lesson_id;
end;
$$;

revoke all on function public.create_hqls_lesson_draft_v2(
  uuid, text, text, text, text, integer, uuid, uuid, jsonb
) from public, anon;

grant execute on function public.create_hqls_lesson_draft_v2(
  uuid, text, text, text, text, integer, uuid, uuid, jsonb
) to authenticated;


-- Preserve the existing learner-resource permission boundaries and response shape.
-- Prefer the historical second trial when it exists; otherwise surface the new
-- Integration check. This is a narrowly guarded function-body amendment.
do $amend$
declare
  fn regprocedure;
  definition text;
  changed text;
begin
  foreach fn in array array['public.get_my_learning_resources()'::regprocedure, 'public.get_my_ask_ksi_context()'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    changed := replace(definition,
      'left join public.lesson_stages second_trial on second_trial.lesson_id = l.id and second_trial.stage_key = ''trial_second''',
      'left join lateral (select ls.content from public.lesson_stages ls where ls.lesson_id = l.id and ls.stage_key in (''trial_second'', ''integration'') order by case when ls.stage_key = ''trial_second'' then 0 else 1 end limit 1) second_trial on true');
    if changed = definition then
      raise exception 'Unexpected learning resource function definition: %', fn;
    end if;
    execute changed;
  end loop;
end;
$amend$;
