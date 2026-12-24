-- School administrators can list school-issued usernames, never passwords,
-- hashes, tokens, or personal email/Google login identities.
create function public.get_school_learner_login_register(school_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
    'id',s.id,'name',s.display_name,'className',c.name,
    'username',case when a.user_id is not null and u.raw_app_meta_data->>'ksi_school_learner'=s.id::text
      and u.email like '%@students.ksi.name.ng' then u.email else null end,
    'status',case when a.user_id is null then 'Not linked'
      when not (a.active or a.password_change_pending) then 'Inactive'
      when u.raw_app_meta_data->>'ksi_school_learner'=s.id::text and u.email like '%@students.ksi.name.ng'
        then case when a.password_change_pending then 'Temporary password pending' else 'Active' end
      else 'Personal account linked' end,
    'canReset',coalesce((a.active or a.password_change_pending) and u.raw_app_meta_data->>'ksi_school_learner'=s.id::text
      and u.email like '%@students.ksi.name.ng',false)
 ) order by c.name,s.display_name,s.id)
 from public.students s left join public.classes c on c.id=s.class_id and c.workspace_id=s.workspace_id
 left join public.student_accounts a on a.student_id=s.id and a.workspace_id=s.workspace_id
 left join auth.users u on u.id=a.user_id
 where s.workspace_id=school_id and s.active),'[]'::jsonb);
end $$;
revoke all on function public.get_school_learner_login_register(uuid) from public,anon;
grant execute on function public.get_school_learner_login_register(uuid) to authenticated;

-- Vault encrypts assigned temporary secrets. No password/hash is stored in
-- the application table. Status and a digest of the current auth hash guard
-- stale credentials, including a password changed before activation completes.
create table private.school_assigned_temporary_logins(
 kind text not null check(kind in ('parent','student')),
 account_id uuid not null,
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 secret_id uuid not null unique,
 password_fingerprint bytea not null,
 expires_at timestamptz not null,
 assigned_at timestamptz not null default now(),
 primary key(kind,account_id)
);
alter table private.school_assigned_temporary_logins enable row level security;
revoke all on private.school_assigned_temporary_logins from public,anon,authenticated,service_role;
create index school_assigned_temporary_logins_school on private.school_assigned_temporary_logins(workspace_id,kind,expires_at);
create table private.school_temporary_login_access_log(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id) on delete cascade,
 actor_id uuid not null,kind text not null check(kind in ('parent','student')),
 credential_count integer not null check(credential_count>=0),accessed_at timestamptz not null default now()
);
alter table private.school_temporary_login_access_log enable row level security;
revoke all on private.school_temporary_login_access_log from public,anon,authenticated,service_role;

create function private.delete_school_assigned_login_secret() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from vault.secrets where id=old.secret_id;
 return old;
end $$;
create trigger delete_school_assigned_login_secret after delete on private.school_assigned_temporary_logins
 for each row execute function private.delete_school_assigned_login_secret();

create function private.clear_assigned_parent_login() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  delete from private.school_assigned_temporary_logins where kind='parent' and account_id=old.id;
  return old;
 end if;
 if new.activated_at is not null or new.revoked_at is not null then
  delete from private.school_assigned_temporary_logins where kind='parent' and account_id=new.id;
 end if;
 return new;
end $$;
create trigger clear_assigned_parent_login after update of activated_at,revoked_at or delete on private.learning_parent_accounts
 for each row execute function private.clear_assigned_parent_login();
create function private.clear_assigned_student_login() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  delete from private.school_assigned_temporary_logins where kind='student' and account_id=old.student_id;
  return old;
 end if;
 if not new.password_change_pending or new.student_id is distinct from old.student_id or new.workspace_id is distinct from old.workspace_id then
  delete from private.school_assigned_temporary_logins where kind='student' and account_id=old.student_id;
 end if;
 return new;
end $$;
create trigger clear_assigned_student_login after update of password_change_pending,student_id,workspace_id or delete on public.student_accounts
 for each row execute function private.clear_assigned_student_login();
create function private.clear_archived_student_login() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.active then
  delete from private.school_assigned_temporary_logins where kind='student' and account_id=new.id;
 end if;
 return new;
end $$;
create trigger clear_archived_student_login after update of active on public.students
 for each row execute function private.clear_archived_student_login();
revoke all on function private.delete_school_assigned_login_secret(),private.clear_assigned_parent_login(),private.clear_assigned_student_login(),private.clear_archived_student_login() from public,anon,authenticated,service_role;

-- Only the server that just generated the password may store it. Verify the
-- current Auth password before saving, so races never show a superseded secret.
create function public.remember_school_assigned_login(school_id uuid,p_kind text,p_account uuid,temporary_password text)
returns boolean language plpgsql security definer set search_path='' as $$
declare auth_hash text; expiry timestamptz; secured uuid;
begin
 if temporary_password is null or length(temporary_password) not between 12 and 72 then return false;end if;
 if p_kind='parent' then
  select u.encrypted_password,p.expires_at into auth_hash,expiry from private.learning_parent_accounts p
  join auth.users u on u.id=p.id
  where p.id=p_account and p.workspace_id=school_id and p.activated_at is null and p.revoked_at is null and p.expires_at>now()
   and u.raw_app_meta_data->>'ksi_parent_school'=school_id::text and u.email=p.username and u.email like '%@parents.ksi.name.ng'
  for update of p;
 elsif p_kind='student' then
  select u.encrypted_password,now()+interval '7 days' into auth_hash,expiry from public.student_accounts a
  join public.students s on s.id=a.student_id and s.workspace_id=a.workspace_id
  join auth.users u on u.id=a.user_id
  where a.student_id=p_account and a.workspace_id=school_id and a.password_change_pending and s.active
   and u.raw_app_meta_data->>'ksi_school_learner'=a.student_id::text and u.email like '%@students.ksi.name.ng'
  for update of a;
 else return false;end if;
 if auth_hash is null or auth_hash not like '$2%' or extensions.crypt(temporary_password,auth_hash) is distinct from auth_hash then return false;end if;
 if not exists(select 1 from public.workspaces w where w.id=school_id and w.workspace_type='school' and w.access_status='active') then return false;end if;
 delete from private.school_assigned_temporary_logins where workspace_id=school_id and expires_at<=now();
 delete from private.school_assigned_temporary_logins where kind=p_kind and account_id=p_account;
 secured:=vault.create_secret(temporary_password,null,'KSI assigned temporary login',null);
 insert into private.school_assigned_temporary_logins(kind,account_id,workspace_id,secret_id,password_fingerprint,expires_at)
 values(p_kind,p_account,school_id,secured,extensions.digest(auth_hash,'sha256'),least(expiry,now()+interval '7 days'));
 return true;
end $$;
revoke all on function public.remember_school_assigned_login(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.remember_school_assigned_login(uuid,text,uuid,text) to service_role;

-- Explicit authorised reveal, independently checked at every access.
-- Never expose changed/activated/revoked/archived or expired credentials.
create function public.get_school_assigned_logins(school_id uuid,p_kind text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare results jsonb;
begin
 if p_actor is null or p_kind is null or p_kind not in ('parent','student') or not exists(
  select 1 from public.workspace_members m join public.workspaces w on w.id=m.workspace_id
  where m.user_id=p_actor and m.workspace_id=school_id and m.status='active' and m.role in ('owner','admin')
    and w.workspace_type='school' and w.access_status='active'
 ) then raise exception 'School administrator access is required.';end if;
 delete from private.school_assigned_temporary_logins where workspace_id=school_id and expires_at<=now();
 select coalesce(jsonb_agg(jsonb_build_object('id',r.account_id,'password',v.decrypted_secret,'expiresAt',r.expires_at) order by r.account_id),'[]'::jsonb) into results
 from private.school_assigned_temporary_logins r join vault.decrypted_secrets v on v.id=r.secret_id
 where r.workspace_id=school_id and r.kind=p_kind and r.expires_at>now() and (
  (p_kind='parent' and exists(select 1 from private.learning_parent_accounts p join auth.users u on u.id=p.id
   where p.id=r.account_id and p.workspace_id=school_id and p.activated_at is null and p.revoked_at is null and p.expires_at>now()
    and u.email=p.username and u.email like '%@parents.ksi.name.ng' and u.raw_app_meta_data->>'ksi_parent_school'=school_id::text and extensions.digest(u.encrypted_password,'sha256')=r.password_fingerprint))
  or (p_kind='student' and exists(select 1 from public.student_accounts a join public.students s on s.id=a.student_id and s.workspace_id=a.workspace_id
    join auth.users u on u.id=a.user_id where a.student_id=r.account_id and a.workspace_id=school_id and a.password_change_pending and s.active
    and u.raw_app_meta_data->>'ksi_school_learner'=a.student_id::text and u.email like '%@students.ksi.name.ng'
    and extensions.digest(u.encrypted_password,'sha256')=r.password_fingerprint))
 );
 insert into private.school_temporary_login_access_log(workspace_id,actor_id,kind,credential_count) values(school_id,p_actor,p_kind,jsonb_array_length(results));
 return results;
end $$;
revoke all on function public.get_school_assigned_logins(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.get_school_assigned_logins(uuid,text,uuid) to service_role;
