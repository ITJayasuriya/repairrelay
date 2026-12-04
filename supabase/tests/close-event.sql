begin;
insert into auth.users(id) values ('13000000-0000-0000-0000-000000000001'),('13000000-0000-0000-0000-000000000002'),('13000000-0000-0000-0000-000000000003'),('13000000-0000-0000-0000-000000000004');
create function pg_temp.ok(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.rejects(query text, expected text) returns void language plpgsql as $$
begin
 begin execute query; exception when others then
 if sqlstate=expected then raise notice 'PASS: rejected with %',expected; return; end if; raise; end;
 raise exception 'FAIL: expected % for %',expected,query;
end $$;
create function pg_temp.close_event(seq bigint default 0, membership bigint default 2, command uuid default gen_random_uuid()) returns jsonb language sql as $$
 select public.close_repair_event('24000000-0000-0000-0000-000000000001',command,seq,membership);
$$;
set local role anon;
select pg_temp.rejects($q$select pg_temp.close_event()$q$,'42501');
set local role authenticated;
select pg_temp.rejects($q$select pg_temp.close_event()$q$,'42501');
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000001',true);
select public.create_event('24000000-0000-0000-0000-000000000001','Close event',current_date,'UTC');
select public.set_event_member('24000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000002',0,'coordinator');
select public.set_event_member('24000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000003',1,'repairer');
select pg_temp.rejects($q$select pg_temp.close_event(null)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.close_event(0,-1)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.close_event(0,2,null)$q$,'22023');
select pg_temp.ok(pg_temp.close_event(0,1)->>'status'='conflict','membership changes invalidate close review');
select public.apply_repair_command('24000000-0000-0000-0000-000000000001','46000000-0000-0000-0000-000000000001','35000000-0000-0000-0000-000000000001',0,'create','{"category":"Lamp","fault":"Dark"}');
select pg_temp.ok(pg_temp.close_event(0)->>'status'='conflict','new repair change invalidates close review');
select pg_temp.rejects($q$select pg_temp.close_event(1)$q$,'55000');
select pg_temp.rejects($q$select pg_temp.close_event(1,2,'46000000-0000-0000-0000-000000000001')$q$,'22023');
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000003',true);
select pg_temp.rejects($q$select pg_temp.close_event(1)$q$,'42501');
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000004',true);
select public.create_event('24000000-0000-0000-0000-000000000002','Other',current_date,'UTC');
select pg_temp.rejects($q$select pg_temp.close_event(1)$q$,'42501');
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000002',true);
select public.apply_repair_command('24000000-0000-0000-0000-000000000001',gen_random_uuid(),'35000000-0000-0000-0000-000000000001',1,'archive','{}');
select pg_temp.ok(pg_temp.close_event(2,2,'46000000-0000-0000-0000-000000000002')->'event'->>'status'='closed','coordinator closes once all tickets resolved or archived');
select pg_temp.ok(pg_temp.close_event(2,2,'46000000-0000-0000-0000-000000000002')->>'seq'='3','lost close response returns original receipt');
select pg_temp.rejects($q$select pg_temp.close_event(3,2,'46000000-0000-0000-0000-000000000002')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.close_event(3)$q$,'55000');
select pg_temp.rejects($q$select public.apply_repair_command('24000000-0000-0000-0000-000000000001','46000000-0000-0000-0000-000000000002',gen_random_uuid(),0,'create','{"category":"Tool","fault":"Stopped"}')$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('24000000-0000-0000-0000-000000000001',gen_random_uuid(),gen_random_uuid(),0,'create','{"category":"Tool","fault":"Stopped"}')$q$,'55000');
select pg_temp.ok(public.pull_repair_changes('24000000-0000-0000-0000-000000000001',2)->'changes'->0->>'kind'='event-close','closure appears in cursor feed');
select pg_temp.ok(public.pull_repair_changes('24000000-0000-0000-0000-000000000001',2)->'changes'->0->'case_id'='null'::jsonb,'event change has no fabricated case');
select pg_temp.ok(public.bootstrap_repair_event('24000000-0000-0000-0000-000000000001')->'event'->>'status'='closed','bootstrap observes closure');
select set_config('request.jwt.claim.sub','13000000-0000-0000-0000-000000000001',true);
select pg_temp.rejects($q$select public.set_event_member('24000000-0000-0000-0000-000000000001','13000000-0000-0000-0000-000000000003',2,null)$q$,'55000');
reset role;
select pg_temp.ok((select count(*)=3 from public.applied_commands where event_id='24000000-0000-0000-0000-000000000001'),'closure failures and retries add no extra receipts');
rollback;
