-- STABLE keeps metadata, active cases, notes and cursor on one statement snapshot.
create function public.bootstrap_repair_event(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or private.event_role(p_event_id) is null
    then raise exception 'membership_required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'schema_version',1,
    'event',to_jsonb(e),
    'role',private.event_role(e.id),
    'cursor',e.change_seq,
    'cases',coalesce((select jsonb_agg(to_jsonb(c) order by c.ticket_no)
      from public.repair_cases c where c.event_id=e.id and c.archived_at is null),'[]'::jsonb),
    'notes',coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at,n.id)
      from public.case_notes n join public.repair_cases c on c.id=n.case_id and c.event_id=n.event_id
      where n.event_id=e.id and c.archived_at is null),'[]'::jsonb)
  ) into result from public.events e where e.id=p_event_id;
  return result;
end;
$$;
revoke all on function public.bootstrap_repair_event(uuid) from public, anon;
grant execute on function public.bootstrap_repair_event(uuid) to authenticated;
