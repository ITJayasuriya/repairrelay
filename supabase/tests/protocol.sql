begin;
create function pg_temp.denied() returns void language plpgsql as $$
begin
  begin perform public.read_repair_protocol();
  exception when insufficient_privilege then raise notice 'PASS: protocol requires authenticated identity'; return; end;
  raise exception 'FAIL: unauthenticated protocol access';
end $$;
set local role anon;
select pg_temp.denied();
set local role authenticated;
select pg_temp.denied();
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
do $$ begin
  if public.read_repair_protocol() <> '{"command_versions":[1],"snapshot_versions":[1]}'::jsonb then
    raise exception 'FAIL: protocol capabilities';
  end if;
  raise notice 'PASS: authenticated command/snapshot capability discovery';
end $$;
rollback;
