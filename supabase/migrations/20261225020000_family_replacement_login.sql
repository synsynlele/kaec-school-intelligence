-- A revoked school-issued login never becomes active again by itself. If an
-- administrator explicitly issues a replacement, retain the family directory
-- record, historical revoked account, and verified learner relationships.
create function public.register_learning_parent_replacement_from_directory(
 school_id uuid,parent_id uuid,directory_id uuid,parent_name text,learner_ids uuid[]
) returns void language plpgsql security definer set search_path='' as $$
declare existing private.family_directory;old_account private.learning_parent_accounts;
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 -- Serialize other directory saves against the selected contact.
 perform pg_advisory_xact_lock(hashtextextended('family:'||school_id::text,0));
 select * into existing from private.family_directory d where d.id=directory_id and d.workspace_id=school_id and d.active for update;
 if not found or existing.account_id is null or btrim(parent_name) is distinct from existing.display_name then raise exception 'Choose an active family contact with a revoked login.';end if;
 select * into old_account from private.learning_parent_accounts a where a.id=existing.account_id and a.workspace_id=school_id and a.revoked_at is not null for share;
 if not found or parent_id=old_account.id then raise exception 'Only a revoked login can be replaced.';end if;
 if coalesce(cardinality(learner_ids),0) not between 1 and 30 or exists(select 1 from unnest(learner_ids) i(id)
  where not exists(select 1 from private.family_directory_links l join public.students s on s.id=l.learner_id and s.workspace_id=l.workspace_id and s.active where l.workspace_id=school_id and l.parent_id=directory_id and l.learner_id=i.id))
 then raise exception 'Confirm active learners already linked to this family contact.';end if;
 perform public.register_learning_parent(school_id,parent_id,parent_name,learner_ids);
 -- The existing account trigger creates a provisional row. Only that row
 -- can be removed; the original contacts and revoked login remain.
 delete from private.family_directory d where d.id=parent_id and d.workspace_id=school_id and d.account_id=parent_id;
 update private.family_directory d set account_id=parent_id,updated_at=now() where d.id=directory_id and d.workspace_id=school_id and d.account_id=old_account.id;
 if not found then raise exception 'Contact record changed. Retry after review.';end if;
end $$;
revoke all on function public.register_learning_parent_replacement_from_directory(uuid,uuid,uuid,text,uuid[]) from public,anon;
grant execute on function public.register_learning_parent_replacement_from_directory(uuid,uuid,uuid,text,uuid[]) to authenticated;
