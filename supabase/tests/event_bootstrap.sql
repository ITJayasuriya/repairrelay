begin;
insert into auth.users(id) values ('51000000-0000-0000-0000-000000000001'),('51000000-0000-0000-0000-000000000002');
create function pg_temp.ok(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.denied() returns void language plpgsql as $$
begin
 begin perform public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001');
 exception when insufficient_privilege then raise notice 'PASS: unauthorized bootstrap denied'; return; end;
 raise exception 'FAIL: unauthorized bootstrap';
end $$;
set local role anon;
select pg_temp.denied();
set local role authenticated;
select pg_temp.denied();
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000001',true);
select public.create_event('52000000-0000-0000-0000-000000000001','Bootstrap',current_date,'UTC');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->'cases'='[]'::jsonb,'empty event bootstraps with an empty case array');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->>'cursor'='0','empty event cursor is zero');
select public.apply_repair_command('52000000-0000-0000-0000-000000000001',gen_random_uuid(),'53000000-0000-0000-0000-000000000001',0,'create','{"category":"Lamp","fault":"Synthetic"}');
select public.apply_repair_command('52000000-0000-0000-0000-000000000001',gen_random_uuid(),'53000000-0000-0000-0000-000000000001',1,'note','{"body":"Synthetic note"}');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->>'cursor'='2','snapshot cursor includes note commit');
select pg_temp.ok(jsonb_array_length(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->'notes')=1,'snapshot includes notes');
select public.apply_repair_command('52000000-0000-0000-0000-000000000001',gen_random_uuid(),'53000000-0000-0000-0000-000000000001',2,'archive','{}');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->'cases'='[]'::jsonb,'archived case excluded');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->'notes'='[]'::jsonb,'archived notes excluded');
select pg_temp.ok(public.bootstrap_repair_event('52000000-0000-0000-0000-000000000001')->>'cursor'='3','archive cursor retained without active cases');
select set_config('request.jwt.claim.sub','51000000-0000-0000-0000-000000000002',true);
select pg_temp.denied();
rollback;
