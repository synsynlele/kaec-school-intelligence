-- Draft only. This migration seeds no pilot campuses and grants no table access.
create table private.parent_feedback_pilot (
  workspace_id uuid primary key,
  enabled boolean not null default false,
  urgent_contact text not null check (char_length(btrim(urgent_contact)) between 5 and 300),
  alternate_urgent_contact text check (char_length(btrim(alternate_urgent_contact)) between 5 and 300),
  safeguarding_verified_at timestamptz,
  check (not enabled or (safeguarding_verified_at is not null and alternate_urgent_contact is not null
    and lower(btrim(alternate_urgent_contact)) <> lower(btrim(urgent_contact))))
);

create table private.parent_feedback_intake (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references private.parent_feedback_pilot(workspace_id),
  parent_id uuid not null,
  request_id uuid not null,
  category text not null check (category in ('praise', 'suggestion', 'concern')),
  body text not null check (char_length(body) between 10 and 2000),
  created_at timestamptz not null default now(),
  unique (workspace_id, parent_id, request_id)
);
create index parent_feedback_intake_parent_recent
  on private.parent_feedback_intake (workspace_id, parent_id, created_at desc, id desc);
alter table private.parent_feedback_pilot enable row level security;
alter table private.parent_feedback_intake enable row level security;
revoke all on private.parent_feedback_pilot, private.parent_feedback_intake
  from public, anon, authenticated;

-- Derive both identifiers from the existing authenticated parent registry.
-- No caller-supplied campus or parent IDs, and no direct table grants.
create function private.parent_feedback_identity()
returns table(workspace_id uuid, parent_id uuid, urgent_contact text, alternate_urgent_contact text)
language sql stable security definer set search_path = ''
as $$
  with identity as (
    select public.get_my_parent_registry_context()::jsonb as context
    where auth.uid() is not null
  )
  select pilot.workspace_id, (identity.context->>'parentId')::uuid, pilot.urgent_contact, pilot.alternate_urgent_contact
    from identity
    join private.parent_feedback_pilot pilot
      on pilot.workspace_id = (identity.context->>'workspace')::uuid
   where pilot.enabled and nullif(identity.context->>'parentId', '') is not null
$$;
revoke all on function private.parent_feedback_identity() from public, anon, authenticated;

create function public.get_my_parent_feedback()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'available', true,
      'urgentContact', actor.urgent_contact,
      'alternateUrgentContact', actor.alternate_urgent_contact,
      'items', coalesce((
        select jsonb_agg(to_jsonb(recent) order by recent.created_at desc, recent.id desc)
        from (
          select f.id, f.category, f.body, f.created_at
          from private.parent_feedback_intake f
          where f.workspace_id = actor.workspace_id and f.parent_id = actor.parent_id
          order by f.created_at desc, f.id desc limit 25
        ) recent
      ), '[]'::jsonb)
    ) from private.parent_feedback_identity() actor
  ), '{"available":false}'::jsonb)
$$;

create function public.submit_my_parent_feedback(p_request_id uuid, p_category text, p_body text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare actor record;
declare receipt private.parent_feedback_intake%rowtype;
declare cleaned text := btrim(p_body);
begin
  select * into actor from private.parent_feedback_identity();
  if not found then
    return jsonb_build_object('status', 'not_available');
  end if;
  if p_request_id is null or p_category is null or p_category not in ('praise', 'suggestion', 'concern')
      or cleaned is null or char_length(cleaned) not between 10 and 2000 then
    return jsonb_build_object('status', 'invalid');
  end if;
  insert into private.parent_feedback_intake (workspace_id, parent_id, request_id, category, body)
    values (actor.workspace_id, actor.parent_id, p_request_id, p_category, cleaned)
    on conflict (workspace_id, parent_id, request_id) do nothing
    returning * into receipt;
  if not found then
    select * into strict receipt from private.parent_feedback_intake
      where workspace_id = actor.workspace_id and parent_id = actor.parent_id and request_id = p_request_id;
  end if;
  if receipt.category <> p_category or receipt.body <> cleaned then
    return jsonb_build_object('status', 'request_conflict');
  end if;
  return jsonb_build_object('status', 'received', 'id', receipt.id, 'receivedAt', receipt.created_at);
end
$$;

revoke all on function public.get_my_parent_feedback() from public, anon;
revoke all on function public.submit_my_parent_feedback(uuid, text, text) from public, anon;
grant execute on function public.get_my_parent_feedback() to authenticated;
grant execute on function public.submit_my_parent_feedback(uuid, text, text) to authenticated;
