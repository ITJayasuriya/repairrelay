-- Keep only an identity/receipt after explicit owner deletion, never repair content.
create table private.deleted_events (
  event_id uuid primary key,
  owner_id uuid not null,
  command_id uuid not null,
  payload_hash bytea not null,
  deleted_at timestamptz not null default clock_timestamp()
);
revoke all on private.deleted_events from public, anon, authenticated;

-- Serialize create retries with deletion, including a create waiting on a deleted row.
create function private.prevent_deleted_event_recreation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.id::text, 0));
  if exists(select 1 from private.deleted_events where event_id=new.id)
    then raise exception 'event_identity_retired' using errcode='55000'; end if;
  return new;
end;
$$;
revoke all on function private.prevent_deleted_event_recreation() from public, anon, authenticated;
create trigger prevent_deleted_event_recreation before insert on public.events
  for each row execute function private.prevent_deleted_event_recreation();

create function public.delete_repair_event(
  p_event_id uuid, p_command_id uuid, p_expected_change_seq bigint, p_expected_membership_version bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  event public.events;
  receipt private.deleted_events;
  fingerprint bytea;
begin
  if actor is null then raise exception 'authentication_required' using errcode='42501'; end if;
  if p_event_id is null or p_command_id is null or p_expected_change_seq is null or p_expected_change_seq < 0
    or p_expected_membership_version is null or p_expected_membership_version < 0
    then raise exception 'invalid_command' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text, 0));
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(
    'event-delete',1,p_expected_change_seq,p_expected_membership_version)::text,'UTF8'));
  select * into receipt from private.deleted_events where event_id=p_event_id;
  if found then
    if receipt.owner_id <> actor then raise exception 'owner_required' using errcode='42501'; end if;
    if receipt.command_id <> p_command_id then
      return jsonb_build_object('status','already-deleted','event_id',receipt.event_id,
        'owner_id',receipt.owner_id,'deleted_at',receipt.deleted_at);
    end if;
    if receipt.payload_hash <> fingerprint then raise exception 'command_identity_reused' using errcode='22023'; end if;
  else
    select * into event from public.events where id=p_event_id for update;
    if not found or event.owner_id <> actor then raise exception 'owner_required' using errcode='42501'; end if;
    if event.status <> 'closed' then raise exception 'close_event_first' using errcode='55000'; end if;
    if exists(select 1 from public.applied_commands where event_id=p_event_id and actor_id=actor and command_id=p_command_id)
      then raise exception 'command_identity_reused' using errcode='22023'; end if;
    if event.change_seq <> p_expected_change_seq or event.membership_version <> p_expected_membership_version
      then return jsonb_build_object('status','conflict','event',to_jsonb(event)); end if;
    insert into private.deleted_events(event_id,owner_id,command_id,payload_hash)
      values(p_event_id,actor,p_command_id,fingerprint) returning * into receipt;
    delete from public.event_changes where event_id=p_event_id;
    delete from public.applied_commands where event_id=p_event_id;
    delete from public.case_notes where event_id=p_event_id;
    delete from public.repair_cases where event_id=p_event_id;
    delete from public.event_members where event_id=p_event_id;
    delete from public.events where id=p_event_id;
  end if;
  return jsonb_build_object('status','deleted','event_id',receipt.event_id,
    'owner_id',receipt.owner_id,'command_id',receipt.command_id,'deleted_at',receipt.deleted_at);
end;
$$;
revoke all on function public.delete_repair_event(uuid,uuid,bigint,bigint) from public, anon;
grant execute on function public.delete_repair_event(uuid,uuid,bigint,bigint) to authenticated;
