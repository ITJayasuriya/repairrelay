-- One statement snapshot binds each roster page to its membership version.
create function public.read_event_members(p_event_id uuid, p_after uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or private.event_role(p_event_id) is null
    then raise exception 'membership_required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'event',to_jsonb(e),
    'members',coalesce((select jsonb_agg(to_jsonb(m) order by m.user_id)
      from (select event_id,user_id,role from public.event_members
        where event_id=e.id and (p_after is null or user_id>p_after)
        order by user_id limit 50) m),'[]'::jsonb)
  ) into result from public.events e where e.id=p_event_id;
  return result;
end;
$$;
revoke all on function public.read_event_members(uuid,uuid) from public, anon;
grant execute on function public.read_event_members(uuid,uuid) to authenticated;
