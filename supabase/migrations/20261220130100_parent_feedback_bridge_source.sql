-- Source side of manual parent feedback transfer. Empty by default. A pilot
-- workspace may be paired with just one KHP-OS campus; do not enable for a
-- workspace spanning campuses until individual submissions carry proven scope.
create table private.parent_feedback_bridge_pair (
  workspace_id uuid primary key references private.parent_feedback_pilot(workspace_id),
  school_id uuid not null,
  campus_id uuid not null,
  enabled boolean not null default false,
  unique (school_id, campus_id)
);
alter table private.parent_feedback_bridge_pair enable row level security;
revoke all on private.parent_feedback_bridge_pair from public, anon, authenticated, service_role;
alter table private.parent_feedback_intake add column bridge_acknowledged_at timestamptz;
create index parent_feedback_unacknowledged on private.parent_feedback_intake
  (workspace_id, created_at, id) where bridge_acknowledged_at is null;

create function private.require_parent_feedback_bridge_pair(p_workspace uuid, p_school uuid, p_campus uuid)
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from private.parent_feedback_bridge_pair pair
    join private.parent_feedback_pilot pilot on pilot.workspace_id = pair.workspace_id and pilot.enabled
    join public.workspaces w on w.id = pair.workspace_id and w.workspace_type = 'school' and w.access_status = 'active'
    where pair.workspace_id = p_workspace and pair.school_id = p_school and pair.campus_id = p_campus and pair.enabled
  ) then
    raise exception 'Feedback pairing unavailable' using errcode = '42501';
  end if;
end
$$;
revoke all on function private.require_parent_feedback_bridge_pair(uuid, uuid, uuid) from public, anon, authenticated, service_role;

create function public.parent_feedback_bridge_export(p_workspace uuid, p_school uuid, p_campus uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_parent_feedback_bridge_pair(p_workspace, p_school, p_campus);
  return coalesce((
    select jsonb_agg(to_jsonb(rows) order by rows."createdAt", rows.id)
    from (
      select f.id, f.category, f.body, f.created_at as "createdAt"
      from private.parent_feedback_intake f
      where f.workspace_id = p_workspace and f.bridge_acknowledged_at is null
      order by f.created_at, f.id
      limit 25
    ) rows
  ), '[]'::jsonb);
end
$$;

-- Only call after KHP-OS has durably committed these IDs. A failed or lost
-- acknowledgement causes harmless replay, and a late insert is never skipped.
create function public.parent_feedback_bridge_acknowledge(p_workspace uuid, p_school uuid, p_campus uuid, p_ids uuid[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  perform private.require_parent_feedback_bridge_pair(p_workspace, p_school, p_campus);
  if p_ids is null or cardinality(p_ids) not between 1 and 25 or array_position(p_ids, null::uuid) is not null then
    raise exception 'Invalid feedback receipt' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_ids) i(id)
    where not exists (select 1 from private.parent_feedback_intake f where f.workspace_id = p_workspace and f.id = i.id)
  ) then
    raise exception 'Feedback receipt does not match the paired workspace' using errcode = '42501';
  end if;
  update private.parent_feedback_intake
  set bridge_acknowledged_at = clock_timestamp()
  where workspace_id = p_workspace and id = any(p_ids) and bridge_acknowledged_at is null;
  get diagnostics n = row_count;
  return n;
end
$$;
revoke all on function public.parent_feedback_bridge_export(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.parent_feedback_bridge_acknowledge(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.parent_feedback_bridge_export(uuid, uuid, uuid) to service_role;
grant execute on function public.parent_feedback_bridge_acknowledge(uuid, uuid, uuid, uuid[]) to service_role;
