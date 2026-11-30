create table public.repair_cases (
  id uuid primary key,
  event_id uuid not null references public.events(id),
  ticket_no integer not null check (ticket_no > 0),
  category text not null check (length(btrim(category)) between 1 and 80),
  fault text not null check (length(btrim(fault)) between 1 and 500),
  assigned_to uuid references auth.users(id),
  status text not null default 'queued' check (status in ('queued', 'in-progress')),
  version bigint not null default 1 check (version > 0),
  archived_at timestamptz,
  unique (event_id, ticket_no),
  unique (event_id, id)
);
create table public.case_notes (
  id uuid primary key,
  event_id uuid not null,
  case_id uuid not null,
  author_id uuid not null references auth.users(id),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (event_id, case_id) references public.repair_cases(event_id, id)
);
create index case_notes_case on public.case_notes(event_id, case_id);
create table public.applied_commands (
  event_id uuid not null references public.events(id),
  actor_id uuid not null references auth.users(id),
  command_id uuid not null,
  payload_hash bytea not null,
  result jsonb not null,
  primary key (event_id, actor_id, command_id)
);
create table public.event_changes (
  event_id uuid not null references public.events(id),
  seq bigint not null check (seq > 0),
  case_id uuid not null,
  kind text not null check (kind in ('create', 'claim', 'note', 'archive')),
  data jsonb not null,
  primary key (event_id, seq)
);
alter table public.repair_cases enable row level security;
alter table public.case_notes enable row level security;
alter table public.applied_commands enable row level security;
alter table public.event_changes enable row level security;
revoke all on public.repair_cases, public.case_notes, public.applied_commands, public.event_changes from public, anon, authenticated;
grant select on public.repair_cases, public.case_notes to authenticated;
create policy member_read_cases on public.repair_cases for select to authenticated
  using (private.event_role(event_id) is not null);
create policy member_read_notes on public.case_notes for select to authenticated
  using (private.event_role(event_id) is not null);

-- Every mutation, receipt and feed entry commits under the same event-row lock.
create function public.apply_repair_command(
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
begin
  if actor is null then raise exception 'authentication_required' using errcode = '42501'; end if;
  select * into event from public.events where id = p_event_id for update;
  actor_role := private.event_role(p_event_id);
  if not found or actor_role is null then raise exception 'membership_required' using errcode = '42501'; end if;
  if p_schema_version is distinct from 1 or p_command_id is null or p_case_id is null
    or p_base_version is null or p_base_version < 0 or p_kind is null
    or p_kind not in ('create', 'claim', 'note', 'archive')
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
    if p_kind = 'archive' and actor_role not in ('owner', 'coordinator')
      or p_kind = 'note' and actor_role = 'repairer' and repair.assigned_to is distinct from actor
    then raise exception 'case_permission_denied' using errcode = '42501'; end if;
    if p_kind in ('claim','archive') and p_payload <> '{}'::jsonb
      or p_kind = 'note' and (p_payload - 'body' <> '{}'::jsonb
        or jsonb_typeof(p_payload->'body') is distinct from 'string'
        or length(btrim(p_payload->>'body')) not between 1 and 2000)
    then raise exception 'invalid_payload' using errcode = '22023'; end if;
    if p_kind <> 'note' and repair.version <> p_base_version
      or p_kind = 'claim' and repair.assigned_to is not null
    then return jsonb_build_object('status','conflict','case',to_jsonb(repair)); end if;
    if p_kind = 'claim' then
      update public.repair_cases set assigned_to = actor, status = 'in-progress', version = version + 1
        where id = p_case_id returning * into repair;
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

-- One statement snapshot: the returned cursor never outruns the returned page.
create function public.pull_repair_changes(p_event_id uuid, p_after bigint, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or private.event_role(p_event_id) is null then raise exception 'membership_required' using errcode = '42501'; end if;
  if p_after is null or p_after < 0 or p_limit is null or p_limit not between 1 and 500
    then raise exception 'invalid_cursor' using errcode = '22023'; end if;
  select jsonb_build_object('changes',coalesce(jsonb_agg(to_jsonb(page) order by seq),'[]'::jsonb),
    'cursor',coalesce(max(seq),p_after)) into result
    from (select seq,case_id,kind,data from public.event_changes where event_id=p_event_id and seq>p_after order by seq limit p_limit) page;
  return result;
end;
$$;
revoke all on function public.apply_repair_command(uuid,uuid,uuid,bigint,text,jsonb,integer) from public, anon;
revoke all on function public.pull_repair_changes(uuid,bigint,integer) from public, anon;
grant execute on function public.apply_repair_command(uuid,uuid,uuid,bigint,text,jsonb,integer) to authenticated;
grant execute on function public.pull_repair_changes(uuid,bigint,integer) to authenticated;
