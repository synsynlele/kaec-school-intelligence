-- Local disposable preview only. Drafts never appear in a public or school feed.
begin;
create table public.ksi_private_share_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  kind text not null check (kind in ('lesson','assessment','activity')),
  body text not null check (char_length(btrim(body)) between 1 and 6000),
  created_at timestamptz not null default now()
);
create index ksi_private_share_drafts_owner_idx on public.ksi_private_share_drafts(user_id, created_at desc);
alter table public.ksi_private_share_drafts enable row level security;
revoke all on public.ksi_private_share_drafts from public, anon, authenticated;
grant select on public.ksi_private_share_drafts to authenticated;
grant insert, select on public.ksi_private_share_drafts to service_role;
create policy own_share_drafts on public.ksi_private_share_drafts for select to authenticated
using (user_id=(select auth.uid()) and exists (
 select 1 from public.ksi_personal_entitlements e where e.user_id=(select auth.uid()) and e.enabled
));
commit;
