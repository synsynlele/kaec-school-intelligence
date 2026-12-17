-- Staged SQL for review and staging validation; not applied to production.
begin;
create table public.ksi_personal_entitlements (
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.ksi_personal_resources (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
 kind text not null check (kind in ('hqls','assessment')),
 title text not null check (char_length(title) between 1 and 300),
 content jsonb not null check (jsonb_typeof(content) = 'object'),
 created_at timestamptz not null default now()
);
create index ksi_personal_resources_owner_idx on public.ksi_personal_resources(user_id,created_at desc);
create table public.ksi_personal_generation_usage (
 user_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
 month_start date not null,
 kind text not null check (kind in ('hqls','assessment')),
 used integer not null check (used >= 0),
 primary key(user_id,month_start,kind)
);
alter table public.ksi_personal_entitlements enable row level security;
alter table public.ksi_personal_resources enable row level security;
alter table public.ksi_personal_generation_usage enable row level security;
revoke all on public.ksi_personal_entitlements,public.ksi_personal_resources,public.ksi_personal_generation_usage from public,anon,authenticated;
grant select on public.ksi_personal_entitlements,public.ksi_personal_resources,public.ksi_personal_generation_usage to authenticated;
grant select,insert,update,delete on public.ksi_personal_entitlements,public.ksi_personal_resources,public.ksi_personal_generation_usage to service_role;
create policy personal_entitlement_read on public.ksi_personal_entitlements for select to authenticated using (user_id=(select auth.uid()));
create policy personal_resource_read on public.ksi_personal_resources for select to authenticated using (user_id=(select auth.uid()) and exists(select 1 from public.ksi_personal_entitlements e where e.user_id=(select auth.uid()) and e.enabled));
create policy personal_usage_read on public.ksi_personal_generation_usage for select to authenticated using (user_id=(select auth.uid()));
-- No browser writes: server must verify identity and entitlement before writing.
-- Quota reservation is atomic, counts attempts, and is callable only by backend.
create function public.ksi_reserve_personal_generation(p_user uuid,p_kind text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare
 v_limit integer;
 v_used integer;
 v_month date := date_trunc('month',now() at time zone 'UTC')::date;
begin
 v_limit := case p_kind when 'hqls' then 5 when 'assessment' then 2 else 0 end;
 if v_limit=0 then return false; end if;
 if not exists(select 1 from public.ksi_personal_entitlements where user_id=p_user and enabled) then return false; end if;
 insert into public.ksi_personal_generation_usage as u(user_id,month_start,kind,used)
 values(p_user,v_month,p_kind,1)
 on conflict(user_id,month_start,kind) do update set used=u.used+1 where u.used<v_limit
 returning used into v_used;
 return v_used is not null;
end;
$$;
revoke all on function public.ksi_reserve_personal_generation(uuid,text) from public,anon,authenticated;
grant execute on function public.ksi_reserve_personal_generation(uuid,text) to service_role;
commit;
