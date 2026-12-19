-- Local disposable environment only. No production migration.
begin;
create table public.ksi_private_paystack_test_checkout (
 reference text primary key,
 owner_id uuid not null references auth.users(id) on delete cascade,
 plan_code text not null,
 amount_kobo integer not null check (amount_kobo between 1 and 100000000),
 verified_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.ksi_private_paystack_test_checkout enable row level security;
revoke all on public.ksi_private_paystack_test_checkout from public, anon, authenticated;
grant select, insert, update on public.ksi_private_paystack_test_checkout to service_role;
commit;
