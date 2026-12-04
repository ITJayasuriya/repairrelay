-- Additive workflow extension; existing schema-v1 command receipts remain valid.
alter table public.repair_cases drop constraint repair_cases_status_check;
alter table public.repair_cases add column outcome text;
alter table public.repair_cases add constraint repair_cases_status_check
  check (status in ('queued','in-progress','waiting-for-part','completed','unrepairable'));
alter table public.repair_cases add constraint repair_cases_outcome_check check (
  (status in ('queued','in-progress','waiting-for-part') and outcome is null)
  or (status='completed' and outcome is not null and outcome in ('repaired','repairable'))
  or (status='unrepairable' and outcome is not null and outcome='end-of-life')
);
alter table public.event_changes drop constraint event_changes_kind_check;
alter table public.event_changes add constraint event_changes_kind_check
  check (kind in ('create','claim','note','archive','status','reassign','close'));

create or replace function public.apply_repair_command(
  p_event_id uuid, p_command_id uuid, p_case_id uuid, p_base_version bigint,
  p_kind text, p_payload jsonb, p_schema_version integer default 1
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  event public.events;
  actor_role text;
  repair public.repair_cases;
  note public.case_notes;
  receipt public.applied_commands;
  fingerprint bytea;
  result jsonb;
  target uuid;
begin
  if actor is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  select * into event from public.events where id = p_event_id for update;
  actor_role := private.event_role(p_event_id);
  if not found or actor_role is null then raise exception 'membership_required' using errcode = '42501'; end if;
  if p_schema_version is distinct from 1 or p_command_id is null or p_case_id is null
    or p_base_version is null or p_base_version < 0 or p_kind is null
    or p_kind not in ('create', 'claim', 'note', 'archive', 'status', 'reassign', 'close')
    or p_payload is null or jsonb_typeof(p_payload) <> 'object'
    or octet_length(p_payload::text) > 16000
  then raise exception 'invalid_command' using errcode = '22023'; end if;
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_array(
    p_schema_version, p_case_id, p_base_version, p_kind, p_payload)::text, 'UTF8'));
  select * into receipt from public.applied_commands
    where event_id = p_event_id and actor_id = actor and command_id = p_command_id;
  if found then
    if receipt.payload_hash <> fingerprint then raise exception 'command_identity_reused' using errcode = '22023'; end if;
    return receipt.result;
  end if;
  -- A still-authorized retry may retrieve a receipt after closure; new writes may not.
  if event.status <> 'open' then raise exception 'event_closed' using errcode = '55000'; end if;
  if p_kind = 'create' then
    if actor_role not in ('owner', 'coordinator') then raise exception 'coordinator_required' using errcode = '42501'; end if;
    if p_base_version <> 0 or p_payload - array['category','fault'] <> '{}'::jsonb
      or jsonb_typeof(p_payload->'category') is distinct from 'string'
      or jsonb_typeof(p_payload->'fault') is distinct from 'string'
      or length(btrim(p_payload->>'category')) not between 1 and 80
      or length(btrim(p_payload->>'fault')) not between 1 and 500
    then raise exception 'invalid_intake' using errcode = '22023'; end if;
    -- Global UUID collisions are rejected without disclosing another event's case.
    insert into public.repair_cases(id,event_id,ticket_no,category,fault)
      values(p_case_id,p_event_id,event.next_ticket_no,btrim(p_payload->>'category'),btrim(p_payload->>'fault'))
      on conflict (id) do nothing returning * into repair;
    if not found then raise exception 'case_identity_reused' using errcode = '22023'; end if;
    update public.events set next_ticket_no = next_ticket_no + 1 where id = p_event_id;
  else
    select * into repair from public.repair_cases where event_id = p_event_id and id = p_case_id;
    if not found then raise exception 'case_not_found' using errcode = '22023'; end if;
    if repair.archived_at is not null then raise exception 'case_archived' using errcode = '55000'; end if;
    if p_kind in ('archive','reassign','close') and actor_role not in ('owner', 'coordinator')
      or p_kind in ('note','status') and actor_role = 'repairer' and repair.assigned_to is distinct from actor
    then raise exception 'case_permission_denied' using errcode = '42501'; end if;
    if p_kind in ('claim','archive') and p_payload <> '{}'::jsonb
      or p_kind = 'note' and (p_payload - 'body' <> '{}'::jsonb
        or jsonb_typeof(p_payload->'body') is distinct from 'string'
        or length(btrim(p_payload->>'body')) not between 1 and 2000)
    then raise exception 'invalid_payload' using errcode = '22023'; end if;
    if p_kind = 'status' and (p_payload - 'status' <> '{}'::jsonb
      or jsonb_typeof(p_payload->'status') is distinct from 'string'
      or p_payload->>'status' not in ('in-progress','waiting-for-part'))
      or p_kind = 'close' and (p_payload - 'outcome' <> '{}'::jsonb
        or jsonb_typeof(p_payload->'outcome') is distinct from 'string'
        or p_payload->>'outcome' not in ('repaired','repairable','end-of-life'))
      or p_kind = 'reassign' and (p_payload - 'assigned_to' <> '{}'::jsonb
        or not (p_payload ? 'assigned_to')
        or jsonb_typeof(p_payload->'assigned_to') not in ('string','null'))
    then raise exception 'invalid_payload' using errcode = '22023'; end if;
    if p_kind = 'reassign' then
      begin target := (p_payload->>'assigned_to')::uuid;
      exception when invalid_text_representation then raise exception 'invalid_assignee' using errcode = '22023'; end;
      if target is not null and not exists (
        select 1 from public.events e where e.id=p_event_id and e.owner_id=target
        union all select 1 from public.event_members m where m.event_id=p_event_id and m.user_id=target
      ) then raise exception 'invalid_assignee' using errcode = '22023'; end if;
    end if;
    if p_kind in ('claim','status','reassign','close') and repair.outcome is not null
      then raise exception 'case_closed' using errcode = '55000'; end if;
    if p_kind in ('status','close') and repair.assigned_to is null
      then raise exception 'assignment_required' using errcode = '55000'; end if;
    if p_kind <> 'note' and repair.version <> p_base_version
      or p_kind = 'claim' and repair.assigned_to is not null
    then return jsonb_build_object('status','conflict','case',to_jsonb(repair)); end if;
    if p_kind = 'claim' then
      update public.repair_cases set assigned_to = actor, status = 'in-progress', version = version + 1
        where id = p_case_id returning * into repair;
    elsif p_kind = 'status' then
      update public.repair_cases set status = p_payload->>'status', version = version + 1
        where id = p_case_id returning * into repair;
    elsif p_kind = 'reassign' then
      update public.repair_cases set assigned_to = target,
        status = case when target is null then 'queued' else 'in-progress' end, version = version + 1
        where id = p_case_id returning * into repair;
    elsif p_kind = 'close' then
      update public.repair_cases set outcome = p_payload->>'outcome',
        status = case when p_payload->>'outcome' = 'end-of-life' then 'unrepairable' else 'completed' end,
        version = version + 1 where id = p_case_id returning * into repair;
    elsif p_kind = 'archive' then
      update public.repair_cases set archived_at = clock_timestamp(), version = version + 1
        where id = p_case_id returning * into repair;
    else
      insert into public.case_notes(id,event_id,case_id,author_id,body)
        values(p_command_id,p_event_id,p_case_id,actor,btrim(p_payload->>'body')) returning * into note;
      update public.repair_cases set version = version + 1 where id = p_case_id returning * into repair;
    end if;
  end if;
  update public.events set change_seq = change_seq + 1 where id = p_event_id returning change_seq into event.change_seq;
  result := jsonb_build_object('status','applied','seq',event.change_seq,'case',to_jsonb(repair),'note',
    case when p_kind = 'note' then to_jsonb(note) else null end);
  insert into public.event_changes(event_id,seq,case_id,kind,data)
    values(p_event_id,event.change_seq,p_case_id,p_kind,
      case when p_kind = 'archive' then jsonb_build_object('id',p_case_id,'version',repair.version,'tombstone',true) else result end);
  insert into public.applied_commands values(p_event_id,actor,p_command_id,fingerprint,result);
  return result;
end;
$$;

