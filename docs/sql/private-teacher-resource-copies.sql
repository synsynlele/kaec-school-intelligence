-- Disposable teacher preview only. Apply after private-teacher-share-drafts.sql.
begin;
create table public.ksi_private_resource_copies (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.ksi_private_share_drafts(id) on delete cascade,
  owner_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
  recipient_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
  title text not null,
  kind text not null,
  body text not null,
  shared_at timestamptz not null default now(),
  check (owner_id <> recipient_id),
  unique (draft_id, recipient_id)
);
create index ksi_private_resource_copies_recipient_idx
  on public.ksi_private_resource_copies(recipient_id, shared_at desc, id desc);
create index ksi_private_resource_copies_owner_idx
  on public.ksi_private_resource_copies(owner_id, shared_at desc, id desc);
alter table public.ksi_private_resource_copies enable row level security;
revoke all on public.ksi_private_resource_copies from public, anon, authenticated, service_role;
grant select, insert, delete on public.ksi_private_resource_copies to service_role;

-- Only the authenticated server supplies p_actor, using the verified session ID.
create function public.ksi_share_private_copy(p_actor uuid, p_draft uuid, p_recipient uuid)
returns uuid language sql security invoker set search_path = '' as $$
  insert into public.ksi_private_resource_copies(draft_id, owner_id, recipient_id, title, kind, body)
  select d.id, d.user_id, r.user_id, d.title, d.kind, d.body
  from public.ksi_private_share_drafts d
  join public.ksi_personal_entitlements o on o.user_id = d.user_id and o.enabled
  join public.ksi_personal_entitlements r on r.user_id = p_recipient and r.enabled
  where d.id = p_draft and d.user_id = p_actor and r.user_id <> d.user_id
  on conflict (draft_id, recipient_id) do nothing
  returning id;
$$;

create function public.ksi_list_private_copies(p_actor uuid, p_sent boolean,
  p_before_at timestamptz default null, p_before_id uuid default null)
returns table (id uuid, title text, kind text, body text, shared_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.title, c.kind, c.body, c.shared_at
  from public.ksi_private_resource_copies c
  join public.ksi_personal_entitlements o on o.user_id = c.owner_id and o.enabled
  join public.ksi_personal_entitlements r on r.user_id = c.recipient_id and r.enabled
  where ((p_sent and c.owner_id = p_actor) or (not p_sent and c.recipient_id = p_actor))
    and ((p_before_at is null and p_before_id is null) or
      (c.shared_at, c.id) < (p_before_at, p_before_id))
  order by c.shared_at desc, c.id desc
  limit 21;
$$;

create function public.ksi_revoke_private_copy(p_actor uuid, p_copy uuid)
returns uuid language sql security invoker set search_path = '' as $$
  delete from public.ksi_private_resource_copies c
  where c.id = p_copy and c.owner_id = p_actor
    and exists (select 1 from public.ksi_personal_entitlements e where e.user_id = p_actor and e.enabled)
  returning c.id;
$$;

revoke all on function public.ksi_share_private_copy(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.ksi_list_private_copies(uuid, boolean, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.ksi_revoke_private_copy(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ksi_share_private_copy(uuid, uuid, uuid) to service_role;
grant execute on function public.ksi_list_private_copies(uuid, boolean, timestamptz, uuid) to service_role;
grant execute on function public.ksi_revoke_private_copy(uuid, uuid) to service_role;
commit;
