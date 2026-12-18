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
 request_id uuid not null,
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
-- An attempted provider call is never refunded automatically. A retry may
-- check its receipt, but must never dispatch another provider call.
create table public.ksi_personal_pilot_limits (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false,
 monthly_hqls_cap integer not null default 0 check (monthly_hqls_cap >= 0),
 monthly_assessment_cap integer not null default 0 check (monthly_assessment_cap >= 0)
);
insert into public.ksi_personal_pilot_limits default values;

create table public.ksi_personal_generation_receipts (
 user_id uuid not null references public.ksi_personal_entitlements(user_id) on delete cascade,
 request_id uuid not null,
 month_start date not null,
 kind text not null check (kind in ('hqls','assessment')),
 primary key (user_id,request_id),
 unique (user_id,request_id,kind)
);
alter table public.ksi_personal_resources
 add constraint personal_resource_request_unique unique(user_id,request_id),
 add constraint personal_resource_receipt_fk foreign key(user_id,request_id,kind)
 references public.ksi_personal_generation_receipts(user_id,request_id,kind) on delete cascade;

-- Keep cohort totals even if an individual deletes their account.
create table public.ksi_personal_pilot_usage (
 month_start date not null,
 kind text not null check (kind in ('hqls','assessment')),
 used integer not null check (used >= 0),
 primary key(month_start,kind)
);
alter table public.ksi_personal_pilot_limits enable row level security;
alter table public.ksi_personal_generation_receipts enable row level security;
alter table public.ksi_personal_pilot_usage enable row level security;
revoke all on public.ksi_personal_pilot_limits,public.ksi_personal_generation_receipts,public.ksi_personal_pilot_usage from public,anon,authenticated;
grant select,update on public.ksi_personal_pilot_limits to service_role;
grant select,insert on public.ksi_personal_generation_receipts to service_role;
grant select,insert,update on public.ksi_personal_pilot_usage to service_role;

-- Only the server calls this with a required, stable logical request ID
-- and the identity verified from the authenticated session. Only 'reserved'
-- permits a provider call; 'duplicate' never does.
create function public.ksi_reserve_personal_generation(p_user uuid,p_kind text,p_request_id uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare
 v_limit integer;
 v_cohort_cap integer;
 v_month date;
 v_existing text;
begin
 v_limit := case p_kind when 'hqls' then 5 when 'assessment' then 2 else 0 end;
 if v_limit=0 or p_request_id is null or p_user is null then return 'invalid'; end if;
 -- Serialize reservation decisions and configuration changes in this small pilot.
 select case p_kind when 'hqls' then monthly_hqls_cap else monthly_assessment_cap end
 into v_cohort_cap from public.ksi_personal_pilot_limits
 where singleton and enabled for update;
 if not found then return 'closed'; end if;
 v_month := date_trunc('month',clock_timestamp() at time zone 'UTC')::date;
 perform 1 from public.ksi_personal_entitlements where user_id=p_user and enabled for share;
 if not found then return 'ineligible'; end if;
 select kind into v_existing from public.ksi_personal_generation_receipts
 where user_id=p_user and request_id=p_request_id;
 if found then
   if v_existing=p_kind then return 'duplicate'; end if;
   return 'invalid';
 end if;
 if coalesce((select used from public.ksi_personal_generation_usage
   where user_id=p_user and month_start=v_month and kind=p_kind),0) >= v_limit then
   return 'user_limit';
 end if;
 if coalesce((select used from public.ksi_personal_pilot_usage
   where month_start=v_month and kind=p_kind),0) >= v_cohort_cap then
   return 'pilot_limit';
 end if;
 insert into public.ksi_personal_generation_receipts(user_id,request_id,month_start,kind)
 values(p_user,p_request_id,v_month,p_kind);
 insert into public.ksi_personal_generation_usage as u(user_id,month_start,kind,used)
 values(p_user,v_month,p_kind,1)
 on conflict(user_id,month_start,kind) do update set used=u.used+1;
 insert into public.ksi_personal_pilot_usage as u(month_start,kind,used)
 values(v_month,p_kind,1)
 on conflict(month_start,kind) do update set used=u.used+1;
 return 'reserved';
end;
$$;
revoke all on function public.ksi_reserve_personal_generation(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.ksi_reserve_personal_generation(uuid,text,uuid) to service_role;
-- Persist one result per reserved request. A replay returns the first saved
-- resource without replacing it. Storage is never scoped by school.
create function public.ksi_save_personal_generation(
 p_user uuid,p_kind text,p_request_id uuid,p_title text,p_content jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
 v_id uuid;
begin
 perform 1 from public.ksi_personal_entitlements where user_id=p_user and enabled for share;
 if not found then return null; end if;
 perform 1 from public.ksi_personal_generation_receipts
 where user_id=p_user and request_id=p_request_id and kind=p_kind;
 if not found then return null; end if;
 insert into public.ksi_personal_resources(user_id,kind,request_id,title,content)
 values(p_user,p_kind,p_request_id,p_title,p_content)
 on conflict (user_id,request_id) do nothing returning id into v_id;
 if v_id is null then
   select id into v_id from public.ksi_personal_resources
   where user_id=p_user and request_id=p_request_id and kind=p_kind;
 end if;
 return v_id;
end;
$$;
revoke all on function public.ksi_save_personal_generation(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ksi_save_personal_generation(uuid,text,uuid,text,jsonb) to service_role;
commit;
