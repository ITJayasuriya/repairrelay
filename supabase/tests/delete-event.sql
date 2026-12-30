begin;
insert into auth.users(id) values ('14000000-0000-0000-0000-000000000001'),('14000000-0000-0000-0000-000000000002'),('14000000-0000-0000-0000-000000000003');
create function pg_temp.ok(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.rejects(query text, expected text) returns void language plpgsql as $$
begin
 begin execute query; exception when others then
 if sqlstate=expected then raise notice 'PASS: rejected with %',expected; return; end if; raise; end;
 raise exception 'FAIL: expected % for %',expected,query;
end $$;
create function pg_temp.erase(seq bigint default 3, member bigint default 1, command uuid default '47000000-0000-0000-0000-000000000001') returns jsonb language sql as $$
 select public.delete_repair_event('25000000-0000-0000-0000-000000000001',command,seq,member);
$$;
set local role anon;
select pg_temp.rejects($q$select pg_temp.erase()$q$,'42501');
set local role authenticated;
select pg_temp.rejects($q$select pg_temp.erase()$q$,'42501');
select set_config('request.jwt.claim.sub','14000000-0000-0000-0000-000000000001',true);
select public.create_event('25000000-0000-0000-0000-000000000001','Delete synthetic event',current_date,'UTC');
select public.create_event('25000000-0000-0000-0000-000000000002','Keep unrelated event',current_date,'UTC');
select public.set_event_member('25000000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000002',0,'coordinator');
select pg_temp.rejects($q$select pg_temp.erase()$q$,'55000');
select public.apply_repair_command('25000000-0000-0000-0000-000000000001',gen_random_uuid(),'36000000-0000-0000-0000-000000000001',0,'create','{"category":"Other","fault":"Synthetic content"}');
select public.apply_repair_command('25000000-0000-0000-0000-000000000001',gen_random_uuid(),'36000000-0000-0000-0000-000000000001',1,'note','{"body":"Synthetic handoff"}');
select public.apply_repair_command('25000000-0000-0000-0000-000000000001',gen_random_uuid(),'36000000-0000-0000-0000-000000000001',2,'archive','{}');
select public.close_repair_event('25000000-0000-0000-0000-000000000001','47000000-0000-0000-0000-000000000002',3,1);
select pg_temp.rejects($q$select pg_temp.erase(null)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.erase(4,-1)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.erase(4,1,null)$q$,'22023');
select pg_temp.ok(pg_temp.erase()->>'status'='conflict','stale deletion review cannot delete');
select pg_temp.rejects($q$select pg_temp.erase(4,1,'47000000-0000-0000-0000-000000000002')$q$,'22023');
select set_config('request.jwt.claim.sub','14000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.erase(4)$q$,'42501');
select set_config('request.jwt.claim.sub','14000000-0000-0000-0000-000000000003',true);
select pg_temp.rejects($q$select pg_temp.erase(4)$q$,'42501');
select set_config('request.jwt.claim.sub','14000000-0000-0000-0000-000000000001',true);
reset role;
create function pg_temp.fail_purge() returns trigger language plpgsql as $$
begin raise exception 'injected_purge_failure' using errcode='55000'; end $$;
create trigger test_fail_purge before delete on public.events for each row execute function pg_temp.fail_purge();
set local role authenticated;
select pg_temp.rejects($q$select pg_temp.erase(4)$q$,'55000');
reset role;
select pg_temp.ok(not exists(select 1 from private.deleted_events where event_id='25000000-0000-0000-0000-000000000001')
 and (select count(*)=1 from public.case_notes where event_id='25000000-0000-0000-0000-000000000001')
 and (select count(*)=4 from public.event_changes where event_id='25000000-0000-0000-0000-000000000001'),'failed purge rolls back content and tombstone atomically');
drop trigger test_fail_purge on public.events;
set local role authenticated;
select pg_temp.ok(pg_temp.erase(4)=pg_temp.erase(4),'exact retry returns identical minimal deletion receipt');
select pg_temp.rejects($q$select pg_temp.erase(3)$q$,'22023');
select pg_temp.ok(pg_temp.erase(4,1,gen_random_uuid())->>'status'='already-deleted','another owner request only confirms absence');
select pg_temp.rejects($q$select public.create_event('25000000-0000-0000-0000-000000000001','Delete synthetic event',current_date,'UTC')$q$,'55000');
select pg_temp.rejects($q$select public.bootstrap_repair_event('25000000-0000-0000-0000-000000000001')$q$,'42501');
select pg_temp.rejects($q$select * from private.deleted_events$q$,'42501');
select pg_temp.ok((select count(*)=1 from public.events),'unrelated event remains');
select set_config('request.jwt.claim.sub','14000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.erase(4)$q$,'42501');
select pg_temp.rejects($q$select public.create_event('25000000-0000-0000-0000-000000000001','Other',current_date,'UTC')$q$,'55000');
reset role;
select pg_temp.ok(not exists(select 1 from public.events where id='25000000-0000-0000-0000-000000000001')
 and not exists(select 1 from public.event_members where event_id='25000000-0000-0000-0000-000000000001')
 and not exists(select 1 from public.repair_cases where event_id='25000000-0000-0000-0000-000000000001')
 and not exists(select 1 from public.case_notes where event_id='25000000-0000-0000-0000-000000000001')
 and not exists(select 1 from public.applied_commands where event_id='25000000-0000-0000-0000-000000000001')
 and not exists(select 1 from public.event_changes where event_id='25000000-0000-0000-0000-000000000001'),'all event content and receipt payloads removed');
select pg_temp.ok((select count(*)=1 from private.deleted_events where event_id='25000000-0000-0000-0000-000000000001'),'one content-free tombstone retained');
rollback;
