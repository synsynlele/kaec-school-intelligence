-- Development preview only. Apply to the disposable local KSI database.
begin;
create table public.ksi_private_plan_draft (
  singleton boolean primary key default true check (singleton),
  amount_kobo integer not null check (amount_kobo between 1 and 100000000),
  lesson_limit integer not null check (lesson_limit between 1 and 1000),
  assessment_limit integer not null check (assessment_limit between 1 and 1000)
);
alter table public.ksi_private_plan_draft enable row level security;
revoke all on public.ksi_private_plan_draft from public, anon, authenticated;
grant select, insert, update on public.ksi_private_plan_draft to service_role;
commit;
