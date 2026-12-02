-- Keep scheme history and curriculum references when retiring outdated material.
alter table public.scheme_documents
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users(id) on delete set null;

create function private.scheme_document_available(target_document_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select exists (
    select 1 from public.scheme_documents d
    join public.curriculum_frameworks f on f.id = d.framework_id
    where d.id = target_document_id and d.archived_at is null
      and f.status <> 'retired' and d.extraction_status <> 'blocked'
      and d.provenance_status <> 'retired'
      and d.metadata->>'stage12_review_required' is distinct from 'true'
  );
$$;

create function public.set_curriculum_archive(target_id uuid, target_kind text, archived boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_platform_access_admin() then
    raise exception 'Platform curriculum admin permission required.';
  end if;
  if archived is null then raise exception 'Choose archive or restore.'; end if;

  if target_kind = 'scheme' then
    update public.scheme_documents
    set archived_at = case when archived then coalesce(archived_at, now()) end,
        archived_by = case when archived then coalesce(archived_by, auth.uid()) end,
        updated_at = now()
    where id = target_id;
  elsif target_kind = 'framework' then
    update public.curriculum_frameworks
    set status = case
          when archived then 'retired'
          when status <> 'retired' then status
          when metadata->>'status_before_archive' = 'active' then 'active'
          else 'draft'
        end,
        metadata = case
          when archived and status <> 'retired' then metadata || jsonb_build_object(
            'status_before_archive',status,'archived_by',auth.uid(),'archived_at',now())
          when not archived then metadata - 'status_before_archive' - 'archived_by' - 'archived_at'
          else metadata
        end,
        updated_at = now()
    where id = target_id;
  else
    raise exception 'Unknown curriculum item type.';
  end if;

  if not found then raise exception 'Curriculum item not found.'; end if;
end;
$$;

-- Cover existing promotion entry points as well as the batch action.
create function private.require_available_scheme_on_promotion()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.promoted_at is null and new.promoted_at is not null then
    -- Serialize with archiving so availability cannot change mid-promotion.
    perform 1 from public.scheme_documents d
    join public.curriculum_frameworks f on f.id = d.framework_id
    where d.id = new.document_id for no key update of d for share of f;
    if not private.scheme_document_available(new.document_id) then
      raise exception 'Only available scheme documents can be promoted.';
    end if;
  end if;
  return new;
end;
$$;

create trigger require_available_scheme_on_promotion
before update of promoted_at on public.scheme_entries
for each row execute function private.require_available_scheme_on_promotion();

create or replace function public.promote_scheme_entries_bulk(target_entry_ids uuid[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  entry_id uuid;
  promoted integer := 0;
begin
  if not private.is_platform_access_admin() then
    raise exception 'Platform curriculum admin permission required.';
  end if;
  if coalesce(cardinality(target_entry_ids),0) not between 1 and 50
     or array_position(target_entry_ids,null) is not null then
    raise exception 'Select between 1 and 50 approved entries.';
  end if;
  for entry_id in select distinct unnest(target_entry_ids) order by 1 loop
    if public.promote_scheme_entry(entry_id)->>'status' = 'promoted' then
      promoted := promoted + 1;
    end if;
  end loop;
  return jsonb_build_object('promoted',promoted);
end;
$$;

create function public.browse_promoted_schemes(
  target_workspace_id uuid, target_document_id uuid default null,
  target_class text default null, target_term text default null
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.has_workspace_role(target_workspace_id,array['owner','admin','leader','teacher'])
     or not exists(select 1 from public.workspaces w where w.id=target_workspace_id
                   and w.workspace_type='school' and w.access_status='active') then
    raise exception 'Active school access is required.';
  end if;

  return (
    with available as (
      select d.id,d.subject_name,d.education_level,f.name as curriculum_name,f.version_label
      from public.scheme_documents d
      join public.curriculum_frameworks f on f.id=d.framework_id
      where private.scheme_document_available(d.id)
        and exists(select 1 from public.scheme_entries e where e.document_id=d.id and e.promoted_at is not null)
    ), matching as (
      select e.id, e.class_level, e.term, e.week_label, e.week_number, e.topic,
        e.component_name, e.learning_objectives, e.source_reference
      from public.scheme_entries e
      join available d on d.id=e.document_id
      where d.id=target_document_id and e.promoted_at is not null
        and (target_class is null or e.class_level=target_class)
        and (target_term is null or e.term=target_term)
    )
    select jsonb_build_object(
      'documents',coalesce((select jsonb_agg(to_jsonb(d) order by d.education_level,d.subject_name,d.id)
                             from available d),'[]'::jsonb),
      'classes',coalesce((select jsonb_agg(c.class_level order by c.class_level)
                         from (select distinct e.class_level from public.scheme_entries e
                               join available d on d.id=e.document_id
                               where d.id=target_document_id and e.promoted_at is not null) c),'[]'::jsonb),
      'entries',coalesce((select jsonb_agg(to_jsonb(m) order by m.class_level,
                           case m.term when 'First Term' then 1 when 'Second Term' then 2 else 3 end,
                           m.week_number nulls last,m.week_label,m.topic,m.id) from matching m),'[]'::jsonb)
    )
  );
end;
$$;

revoke all on function private.scheme_document_available(uuid),
  private.require_available_scheme_on_promotion() from public,anon,authenticated;
revoke all on function public.set_curriculum_archive(uuid,text,boolean),
  public.promote_scheme_entries_bulk(uuid[]),
  public.browse_promoted_schemes(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.set_curriculum_archive(uuid,text,boolean),
  public.promote_scheme_entries_bulk(uuid[]),
  public.browse_promoted_schemes(uuid,uuid,text,text) to authenticated;

CREATE OR REPLACE FUNCTION public.get_scheme_review_console(target_workspace_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF NOT private.is_platform_access_admin() THEN
    RAISE EXCEPTION 'Platform curriculum admin permission required.';
  END IF;
  IF NOT private.has_workspace_role(target_workspace_id, ARRAY['owner','admin','leader','teacher']) THEN
    RAISE EXCEPTION 'Active workspace permission required.';
  END IF;

  SELECT jsonb_build_object(
    'summary', jsonb_build_object(
      'documents', (SELECT count(*) FROM public.scheme_documents),
      'staged_documents', (SELECT count(*) FROM public.scheme_documents WHERE extraction_status = 'staged'),
      'reviewed_documents', (SELECT count(*) FROM public.scheme_documents WHERE extraction_status = 'reviewed'),
      'ingested_documents', (SELECT count(*) FROM public.scheme_documents WHERE extraction_status = 'ingested'),
      'blocked_documents', (SELECT count(*) FROM public.scheme_documents WHERE extraction_status = 'blocked'),
      'entries', (SELECT count(*) FROM public.scheme_entries),
      'pending', (SELECT count(*) FROM public.scheme_entries WHERE review_status = 'pending'),
      'approved_unpromoted', (SELECT count(*) FROM public.scheme_entries WHERE review_status = 'approved' AND promoted_at IS NULL),
      'rejected', (SELECT count(*) FROM public.scheme_entries WHERE review_status = 'rejected'),
      'promoted', (SELECT count(*) FROM public.scheme_entries WHERE promoted_at IS NOT NULL)
    ),
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id,
        'filename', d.original_filename,
        'subject', d.subject_name,
        'education_level', d.education_level,
        'framework_retired', (SELECT f.status = 'retired' FROM public.curriculum_frameworks f WHERE f.id=d.framework_id),
        'class_scope', d.class_scope,
        'provenance_status', d.provenance_status,
        'extraction_status', d.extraction_status,
        'metadata', d.metadata,
        'archived_at', d.archived_at,
        'entries', (SELECT count(*) FROM public.scheme_entries e WHERE e.document_id = d.id),
        'pending', (SELECT count(*) FROM public.scheme_entries e WHERE e.document_id = d.id AND e.review_status = 'pending'),
        'approved_unpromoted', (SELECT count(*) FROM public.scheme_entries e WHERE e.document_id = d.id AND e.review_status = 'approved' AND e.promoted_at IS NULL),
        'rejected', (SELECT count(*) FROM public.scheme_entries e WHERE e.document_id = d.id AND e.review_status = 'rejected'),
        'promoted', (SELECT count(*) FROM public.scheme_entries e WHERE e.document_id = d.id AND e.promoted_at IS NOT NULL)
      ) ORDER BY d.education_level, d.subject_name, d.original_filename)
      FROM public.scheme_documents d
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_academic_resource_catalog(
  target_workspace_id uuid,
  target_class_level text DEFAULT NULL,
  target_subject text DEFAULT NULL,
  target_term text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
  workspace_status text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;

  IF NOT private.has_workspace_role(
    target_workspace_id,
    ARRAY['owner','admin','leader','teacher']
  ) THEN
    RAISE EXCEPTION 'Active Teacher or Leadership school access is required.';
  END IF;

  SELECT access_status INTO workspace_status
  FROM public.workspaces
  WHERE id = target_workspace_id
    AND workspace_type = 'school';

  IF workspace_status IS NULL THEN
    RAISE EXCEPTION 'Academic Resources is available only in a school workspace.';
  END IF;
  IF workspace_status <> 'active' THEN
    RAISE EXCEPTION 'This school is not currently active in KSI.';
  END IF;

  IF target_class_level IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.classes c
    WHERE c.workspace_id = target_workspace_id
      AND c.active = true
      AND private.normalize_scheme_class_label(c.name) =
          private.normalize_scheme_class_label(target_class_level)
  ) THEN
    RAISE EXCEPTION 'The selected class is not configured in this school.';
  END IF;

  IF target_subject IS NOT NULL
     AND target_subject <> '__catalog_only__'
     AND NOT EXISTS (
       SELECT 1
       FROM public.subjects s
       WHERE s.workspace_id = target_workspace_id
         AND s.active = true
         AND lower(btrim(s.name)) = lower(btrim(target_subject))
     ) THEN
    RAISE EXCEPTION 'The selected subject is not configured in this school.';
  END IF;

  IF target_term IS NOT NULL
     AND target_term NOT IN ('First Term','Second Term','Third Term') THEN
    RAISE EXCEPTION 'Invalid term filter.';
  END IF;

  WITH teacher_documents AS (
    SELECT d.*
    FROM public.scheme_documents d
    WHERE private.scheme_document_available(d.id)
      AND (d.metadata->>'pdf_storage_key' IS NULL OR EXISTS (
        SELECT 1 FROM public.scheme_entries e WHERE e.document_id=d.id AND e.promoted_at IS NOT NULL
      ))
  ),
  selected_entries AS (
    SELECT e.*, d.original_filename, d.provenance_status
    FROM public.scheme_entries e
    JOIN teacher_documents d ON d.id = e.document_id
    WHERE e.review_status <> 'rejected'
      AND (d.metadata->>'pdf_storage_key' IS NULL OR e.promoted_at IS NOT NULL)
      AND (
        target_class_level IS NULL OR
        private.normalize_scheme_class_label(e.class_level) =
        private.normalize_scheme_class_label(target_class_level)
      )
      AND (
        target_subject IS NULL OR
        target_subject = '__catalog_only__' OR
        lower(btrim(e.subject_name)) = lower(btrim(target_subject))
      )
      AND (target_term IS NULL OR e.term = target_term)
    ORDER BY
      e.class_level,
      e.subject_name,
      e.term,
      e.week_number NULLS LAST,
      e.week_label,
      e.component_name NULLS FIRST,
      e.topic,
      e.id
    LIMIT 600
  )
  SELECT jsonb_build_object(
    'provenance_notice',
      'Scheme references are shown only when they match this school''s configured class and subject. Supplied source copies remain distinct from independently verified canonical curriculum.',
    'classes', COALESCE((
      SELECT jsonb_agg(c.name ORDER BY c.name)
      FROM public.classes c
      WHERE c.workspace_id = target_workspace_id
        AND c.active = true
    ), '[]'::jsonb),
    'subjects', COALESCE((
      SELECT jsonb_agg(s.name ORDER BY s.name)
      FROM public.subjects s
      WHERE s.workspace_id = target_workspace_id
        AND s.active = true
    ), '[]'::jsonb),
    'documents', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id,
        'filename', d.original_filename,
        'subject', d.subject_name,
        'education_level', d.education_level,
        'class_scope', d.class_scope,
        'extraction_status', d.extraction_status,
        'quarantined', false,
        'entry_count', stats.entry_count,
        'topics_present', stats.topics_present,
        'objectives_present', stats.objectives_present,
        'activities_present', stats.activities_present,
        'skills_present', stats.skills_present,
        'resources_present', stats.resources_present
      ) ORDER BY d.education_level, d.subject_name)
      FROM teacher_documents d
      CROSS JOIN LATERAL (
        SELECT
          count(*)::integer AS entry_count,
          count(*) FILTER (WHERE nullif(btrim(e.topic),'') IS NOT NULL)::integer AS topics_present,
          count(*) FILTER (WHERE jsonb_array_length(e.learning_objectives) > 0)::integer AS objectives_present,
          count(*) FILTER (WHERE jsonb_array_length(e.learning_activities) > 0)::integer AS activities_present,
          count(*) FILTER (WHERE jsonb_array_length(e.embedded_core_skills) > 0)::integer AS skills_present,
          count(*) FILTER (WHERE jsonb_array_length(e.learning_resources) > 0)::integer AS resources_present
        FROM public.scheme_entries e
        WHERE e.document_id = d.id
          AND e.review_status <> 'rejected'
          AND (d.metadata->>'pdf_storage_key' IS NULL OR e.promoted_at IS NOT NULL)
          AND (
            target_class_level IS NULL OR
            private.normalize_scheme_class_label(e.class_level) =
            private.normalize_scheme_class_label(target_class_level)
          )
      ) stats
      WHERE (
        target_subject IS NULL OR
        target_subject = '__catalog_only__' OR
        lower(btrim(d.subject_name)) = lower(btrim(target_subject))
      )
        AND (
          target_class_level IS NULL OR EXISTS (
            SELECT 1
            FROM unnest(d.class_scope) AS scope
            WHERE private.normalize_scheme_class_label(scope) =
                  private.normalize_scheme_class_label(target_class_level)
          )
        )
    ), '[]'::jsonb),
    'entries', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', e.id,
        'document_id', e.document_id,
        'filename', e.original_filename,
        'class_level', e.class_level,
        'term', e.term,
        'week_label', e.week_label,
        'week_number', e.week_number,
        'subject', e.subject_name,
        'component', e.component_name,
        'topic', e.topic,
        'learning_objectives', e.learning_objectives,
        'learning_activities', e.learning_activities,
        'embedded_core_skills', e.embedded_core_skills,
        'learning_resources', e.learning_resources,
        'source_page', e.source_page,
        'source_reference', e.source_reference,
        'review_status', e.review_status,
        'promoted', e.promoted_at IS NOT NULL,
        'provenance_status', e.provenance_status
      ))
      FROM selected_entries e
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;
