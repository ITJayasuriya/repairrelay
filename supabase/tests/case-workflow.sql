begin;
insert into auth.users(id) values
 ('12000000-0000-0000-0000-000000000001'),
 ('12000000-0000-0000-0000-000000000002'),
 ('12000000-0000-0000-0000-000000000003'),
 ('12000000-0000-0000-0000-000000000004');
create function pg_temp.ok(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.rejects(query text, expected text) returns void language plpgsql as $$
begin
 begin execute query; exception when others then
 if sqlstate=expected then raise notice 'PASS: rejected with %',expected; return; end if; raise; end;
 raise exception 'FAIL: expected % for %',expected,query;
end $$;
create function pg_temp.command(kind text, payload jsonb default '{}'::jsonb, base bigint default 1, command uuid default gen_random_uuid())
returns jsonb language sql as $$
 select public.apply_repair_command('23000000-0000-0000-0000-000000000001',command,'34000000-0000-0000-0000-000000000001',base,kind,payload);
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
select public.create_event('23000000-0000-0000-0000-000000000001','Workflow',current_date,'UTC');
select public.set_event_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002',0,'repairer');
select public.set_event_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000003',1,'coordinator');
select pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0);
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"in-progress"}')$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"repaired"}')$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('reassign','{}')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":4}')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":"bad"}')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":"12000000-0000-0000-0000-000000000004"}')$q$,'22023');
select pg_temp.ok(pg_temp.command('reassign','{"assigned_to":"12000000-0000-0000-0000-000000000002"}',1)->'case'->>'status'='in-progress','owner assigns a current member');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000004',true);
select public.create_event('23000000-0000-0000-0000-000000000002','Unrelated',current_date,'UTC');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"waiting-for-part"}',2)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":null}',2)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"repaired"}',2)$q$,'42501');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":null}',2)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"repaired"}',2)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"completed"}',2)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":null}',2)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"waiting-for-part","actor":"spoof"}',2)$q$,'22023');
select pg_temp.ok(pg_temp.command('status','{"status":"waiting-for-part"}',1)->>'status'='conflict','stale status is explicit conflict');
select pg_temp.ok(pg_temp.command('status','{"status":"waiting-for-part"}',2,'45000000-0000-0000-0000-000000000001')->'case'->>'version'='3','assigned repairer waits for part');
select pg_temp.ok(pg_temp.command('status','{"status":"waiting-for-part"}',2,'45000000-0000-0000-0000-000000000001')->>'seq'='3','lost status response retains receipt');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"in-progress"}',2,'45000000-0000-0000-0000-000000000001')$q$,'22023');
select pg_temp.ok(pg_temp.command('status','{"status":"in-progress"}',3)->'case'->>'version'='4','repairer resumes work');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select pg_temp.ok(pg_temp.command('reassign','{"assigned_to":null}',3)->>'status'='conflict','stale reassignment cannot overwrite');
select pg_temp.ok(pg_temp.command('reassign','{"assigned_to":null}',4)->'case'->>'status'='queued','coordinator can return ticket to queue');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"waiting-for-part"}',5)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('note','{"body":"no longer mine"}',5)$q$,'42501');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select pg_temp.command('reassign','{"assigned_to":"12000000-0000-0000-0000-000000000003"}',5);
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":null}',6)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"unknown"}',6)$q$,'22023');
select pg_temp.ok(pg_temp.command('close','{"outcome":"end-of-life"}',5)->>'status'='conflict','stale outcome requires review');
select pg_temp.ok(pg_temp.command('close','{"outcome":"end-of-life"}',6,'45000000-0000-0000-0000-000000000002')->'case'->>'status'='unrepairable','end-of-life closes as unrepairable');
select pg_temp.ok(pg_temp.command('close','{"outcome":"end-of-life"}',6,'45000000-0000-0000-0000-000000000002')->>'seq'='7','closed case retry returns original receipt');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"in-progress"}',7)$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":null}',7)$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"repaired"}',7)$q$,'55000');
select pg_temp.command('note','{"body":"Outcome correction context remains append-only"}',7);
select pg_temp.ok(public.pull_repair_changes('23000000-0000-0000-0000-000000000001',6)->'changes'->0->'data'->'case'->>'outcome'='end-of-life','feed includes explicit outcome');
select pg_temp.ok(public.bootstrap_repair_event('23000000-0000-0000-0000-000000000001')->'cases'->0->>'outcome'='end-of-life','bootstrap includes outcome');
reset role;
select pg_temp.rejects($q$update public.repair_cases set outcome=null where event_id='23000000-0000-0000-0000-000000000001'$q$,'23514');
select pg_temp.rejects($q$update public.repair_cases set outcome='repaired' where event_id='23000000-0000-0000-0000-000000000001'$q$,'23514');
select pg_temp.ok((select count(*)=8 from public.applied_commands where event_id='23000000-0000-0000-0000-000000000001'),'conflicts and rejections leave no receipts');
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000001',true);
do $$
declare item uuid; result jsonb; value text;
begin
  foreach value in array array['repaired','repairable'] loop
    item := gen_random_uuid();
    perform public.apply_repair_command('23000000-0000-0000-0000-000000000001',gen_random_uuid(),item,0,'create','{"category":"Tool","fault":"Stopped"}');
    perform public.apply_repair_command('23000000-0000-0000-0000-000000000001',gen_random_uuid(),item,1,'claim','{}');
    result := public.apply_repair_command('23000000-0000-0000-0000-000000000001',gen_random_uuid(),item,2,'close',jsonb_build_object('outcome',value));
    perform pg_temp.ok(result->'case'->>'status'='completed' and result->'case'->>'outcome'=value,'completed preserves explicit ' || value);
  end loop;
end $$;
select public.set_event_member('23000000-0000-0000-0000-000000000001','12000000-0000-0000-0000-000000000002',2,null);
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":"12000000-0000-0000-0000-000000000002"}',8)$q$,'22023');
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"waiting-for-part"}',2,'45000000-0000-0000-0000-000000000001')$q$,'42501');
reset role;
update public.events set status='closed' where id='23000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-0000-0000-000000000003',true);
select pg_temp.ok(pg_temp.command('close','{"outcome":"end-of-life"}',6,'45000000-0000-0000-0000-000000000002')->>'seq'='7','authorized outcome retry survives event closure');
select pg_temp.rejects($q$select pg_temp.command('status','{"status":"in-progress"}',8)$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('reassign','{"assigned_to":null}',8)$q$,'55000');
select pg_temp.rejects($q$select pg_temp.command('close','{"outcome":"repaired"}',8)$q$,'55000');
rollback;
