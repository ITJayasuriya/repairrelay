-- Additive capability discovery; membership/authorization remain in each RPC.
-- Keep schema 1 accepted for the full lifetime of its saved commands/receipts.
create function public.read_repair_protocol()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  return jsonb_build_object('command_versions',jsonb_build_array(1),
    'snapshot_versions',jsonb_build_array(1));
end;
$$;
revoke all on function public.read_repair_protocol() from public, anon;
grant execute on function public.read_repair_protocol() to authenticated;
