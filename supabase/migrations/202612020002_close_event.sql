-- Event metadata changes share the repair cursor; no fabricated case identity.
alter table public.event_changes alter column case_id drop not null;
alter table public.event_changes drop constraint event_changes_kind_check;
alter table public.event_changes add constraint event_changes_kind_check
  check (kind in ('create','claim','note','archive','status','reassign','close','event-close'));
alter table public.event_changes add constraint event_changes_entity_check
  check ((kind='event-close' and case_id is null) or (kind<>'event-close' and case_id is not null));

create function public.close_repair_event(
  p_event_id uuid, p_command_id uuid, p_expected_change_seq bigint, p_expected_membership_version bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  event public.events;
  actor uuid := auth.uid();
  actor_role text;
  receipt public.applied_commands;
  fingerprint bytea;
  result jsonb;
begin
  if actor is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  select * into event from public.events where id=p_event_id for update;
  actor_role := private.event_role(p_event_id);
  if not found or actor_role is null then raise exception 'membership_required' using errcode = '42501'; end if;
  if actor_role not in ('owner','coordinator') then raise exception 'coordinator_required' using errcode = '42501'; end if;
  if p_command_id is null or p_expected_change_seq is null or p_expected_change_seq < 0
    or p_expected_membership_version is null or p_expected_membership_version < 0
    then raise exception 'invalid_command' using errcode = '22023'; end if;
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(
    'event-close',1,p_expected_change_seq,p_expected_membership_version)::text,'UTF8'));
  select * into receipt from public.applied_commands
    where event_id=p_event_id and actor_id=actor and command_id=p_command_id;
  if found then
    if receipt.payload_hash <> fingerprint then raise exception 'command_identity_reused' using errcode = '22023'; end if;
    return receipt.result;
  end if;
  if event.status <> 'open' then raise exception 'event_closed' using errcode = '55000'; end if;
  if event.change_seq <> p_expected_change_seq or event.membership_version <> p_expected_membership_version
    then return jsonb_build_object('status','conflict','event',to_jsonb(event)); end if;
  if exists(select 1 from public.repair_cases where event_id=p_event_id and archived_at is null and outcome is null)
    then raise exception 'unfinished_cases' using errcode = '55000'; end if;
  update public.events set status='closed',change_seq=change_seq+1 where id=p_event_id returning * into event;
  result := jsonb_build_object('status','applied','seq',event.change_seq,'event',to_jsonb(event));
  insert into public.event_changes(event_id,seq,case_id,kind,data) values(p_event_id,event.change_seq,null,'event-close',result);
  insert into public.applied_commands values(p_event_id,actor,p_command_id,fingerprint,result);
  return result;
end;
$$;
revoke all on function public.close_repair_event(uuid,uuid,bigint,bigint) from public, anon;
grant execute on function public.close_repair_event(uuid,uuid,bigint,bigint) to authenticated;
