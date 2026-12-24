create table private.parent_feedback_replies (
  feedback_id uuid primary key references private.parent_feedback_intake(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 2 and 2000),
  sent_at timestamptz not null default clock_timestamp()
);
alter table private.parent_feedback_replies enable row level security;
revoke all on private.parent_feedback_replies from public,anon,authenticated,service_role;

-- The bridge never accepts a parent or learner ID. Only the original feedback
-- record chooses the recipient. Replays of exactly the same reply are harmless.
create function public.parent_feedback_bridge_reply(p_workspace uuid,p_school uuid,p_campus uuid,p_feedback uuid,p_body text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved private.parent_feedback_replies%rowtype;
begin
  perform private.require_parent_feedback_bridge_pair(p_workspace,p_school,p_campus);
  if p_body is null or char_length(btrim(p_body)) not between 2 and 2000 then
    raise exception 'Invalid reply' using errcode='22023';
  end if;
  if not exists (
    select 1 from private.parent_feedback_intake f
    join private.family_directory d on d.id=f.parent_id and d.workspace_id=f.workspace_id and d.active
    join private.learning_parent_accounts p on p.id=d.account_id and p.workspace_id=f.workspace_id
      and p.activated_at is not null and p.revoked_at is null
    where f.workspace_id=p_workspace and f.id=p_feedback and f.bridge_acknowledged_at is not null
  ) then raise exception 'Feedback reply not available' using errcode='42501'; end if;
  insert into private.parent_feedback_replies(feedback_id,body)
    values (p_feedback,btrim(p_body)) on conflict (feedback_id) do nothing returning * into saved;
  if not found then
    select * into strict saved from private.parent_feedback_replies where feedback_id=p_feedback;
  end if;
  if saved.body<>btrim(p_body) then
    raise exception 'A reply has already been recorded' using errcode='22023';
  end if;
  return jsonb_build_object('sentAt',saved.sent_at);
end $$;
revoke all on function public.parent_feedback_bridge_reply(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.parent_feedback_bridge_reply(uuid,uuid,uuid,uuid,text) to service_role;

create or replace function public.get_my_parent_feedback()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce((
    select jsonb_build_object(
      'available', true,
      'urgentContact', actor.urgent_contact,
      'alternateUrgentContact', actor.alternate_urgent_contact,
      'items', coalesce((
        select jsonb_agg(to_jsonb(recent) order by recent.created_at desc, recent.id desc)
        from (
          select f.id, f.category, f.body, f.created_at,
            r.body as "reply", r.sent_at as "repliedAt"
          from private.parent_feedback_intake f
          left join private.parent_feedback_replies r on r.feedback_id=f.id
          where f.workspace_id=actor.workspace_id and f.parent_id=actor.parent_id
          order by f.created_at desc, f.id desc limit 25
        ) recent
      ), '[]'::jsonb)
    ) from private.parent_feedback_identity() actor
  ), '{"available":false}'::jsonb)
$$;
