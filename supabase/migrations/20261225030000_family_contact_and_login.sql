-- One deliberate submission registers a new contact and school-issued login.
-- All directory / learner permission records commit together or roll back together.
create function public.register_learning_parent_with_directory(
 school_id uuid,parent_id uuid,parent_name text,learner_ids uuid[],p_input jsonb
) returns void language plpgsql security definer set search_path='' as $$
declare linked_ids uuid[];
begin
 if not private.can_manage_learning_families(school_id) then raise exception 'School administrator access is required.';end if;
 if jsonb_typeof(p_input) is distinct from 'object' or nullif(p_input->>'id','') is not null
 or coalesce((p_input->>'active')::boolean,true) is not true
 or btrim(p_input->>'name') is distinct from btrim(parent_name)
 or jsonb_typeof(p_input->'links') is distinct from 'array'
 then raise exception 'Enter the new parent details and confirm their learners.';end if;
 select array_agg(distinct (item->>'learnerId')::uuid order by (item->>'learnerId')::uuid)
 into linked_ids from jsonb_array_elements(p_input->'links') item;
 if coalesce(cardinality(linked_ids),0) not between 1 and 30
 or cardinality(linked_ids) is distinct from jsonb_array_length(p_input->'links')
 or linked_ids is distinct from (select array_agg(distinct l order by l) from unnest(learner_ids) l)
 then raise exception 'Confirm the exact learners who may use this portal.';end if;
 perform pg_advisory_xact_lock(hashtextextended('family:'||school_id::text,0));
 -- Never match or merge people automatically. Direct a possible duplicate to
 -- its existing card, including when a prior response was lost.
 if exists(select 1 from private.family_directory d join private.family_directory_links l
 on l.parent_id=d.id and l.workspace_id=d.workspace_id
 where d.workspace_id=school_id and lower(d.display_name)=lower(btrim(parent_name)) and l.learner_id=any(linked_ids))
 then raise exception 'A matching family contact already exists. Review their existing card.';end if;
 perform public.register_learning_parent(school_id,parent_id,parent_name,linked_ids);
 -- Existing account trigger made exactly one directory row for this identity.
 if not exists(select 1 from private.family_directory d where d.id=parent_id and d.account_id=parent_id and d.workspace_id=school_id)
 then raise exception 'New contact could not be verified.';end if;
 perform public.save_family_directory_parent(school_id,p_input || jsonb_build_object('id',parent_id,'active',true));
end $$;
revoke all on function public.register_learning_parent_with_directory(uuid,uuid,text,uuid[],jsonb) from public,anon;
grant execute on function public.register_learning_parent_with_directory(uuid,uuid,text,uuid[],jsonb) to authenticated;
