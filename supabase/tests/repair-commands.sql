begin;
insert into auth.users(id) values
 ('11000000-0000-0000-0000-000000000001'),
 ('11000000-0000-0000-0000-000000000002'),
 ('11000000-0000-0000-0000-000000000003');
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
 select public.apply_repair_command('22000000-0000-0000-0000-000000000001',command,'33000000-0000-0000-0000-000000000001',base,kind,payload);
$$;
set local role anon;
select pg_temp.rejects($q$select pg_temp.command('create')$q$,'42501');
select pg_temp.rejects($q$select public.pull_repair_changes('22000000-0000-0000-0000-000000000001',0)$q$,'42501');
set local role authenticated;
select pg_temp.rejects($q$select pg_temp.command('create')$q$,'42501');
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000001',true);
select public.create_event('22000000-0000-0000-0000-000000000001','Commands',current_date,'UTC');
select public.set_event_member('22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000002',0,'repairer');
select pg_temp.rejects($q$select pg_temp.command('create','{"category":"Lamp","fault":"Dark","ticket_no":99}',0)$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('create','{"category":null,"fault":"Dark"}',0)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('22000000-0000-0000-0000-000000000001',gen_random_uuid(),gen_random_uuid(),0,'create','{}',2)$q$,'22023');
select pg_temp.ok(pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0,'44000000-0000-0000-0000-000000000001')->>'status'='applied','intake succeeds');
select pg_temp.ok(pg_temp.command('create','{"fault":"Dark","category":"Lamp"}',0,'44000000-0000-0000-0000-000000000001')->>'seq'='1','key order independent hash returns original receipt');
select pg_temp.rejects($q$select pg_temp.command('create','{"category":"Lamp","fault":"Changed"}',0,'44000000-0000-0000-0000-000000000001')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('claim','{}',1,'44000000-0000-0000-0000-000000000001')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0)$q$,'22023');
select pg_temp.ok((select next_ticket_no=2 and change_seq=1 from public.events),'retry/rejection allocate no ticket or feed entry');
select pg_temp.rejects($q$update public.repair_cases set assigned_to=auth.uid()$q$,'42501');
select pg_temp.rejects($q$insert into public.case_notes values(gen_random_uuid(),'22000000-0000-0000-0000-000000000001','33000000-0000-0000-0000-000000000001',auth.uid(),'bypass',now())$q$,'42501');
select pg_temp.rejects($q$select * from public.applied_commands$q$,'42501');
select pg_temp.rejects($q$select * from public.event_changes$q$,'42501');
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0)$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('note','{"body":"not assigned"}')$q$,'42501');
select pg_temp.rejects($q$select pg_temp.command('archive')$q$,'42501');
select pg_temp.ok(pg_temp.command('claim','{}',0)->>'status'='conflict','stale claim returns current snapshot');
select pg_temp.ok(pg_temp.command('claim','{}',1,'44000000-0000-0000-0000-000000000003')->'case'->>'assigned_to'=auth.uid()::text,'claim authoritatively assigns caller');
select pg_temp.ok(pg_temp.command('claim','{}',1,'44000000-0000-0000-0000-000000000003')->'case'->>'version'='2','lost claim response returns original version');
select pg_temp.ok(pg_temp.command('note','{"body":"First"}',0,'44000000-0000-0000-0000-000000000002')->>'seq'='3','append note permits old base without overwriting fields');
select pg_temp.ok(pg_temp.command('note','{"body":"First"}',0,'44000000-0000-0000-0000-000000000002')->>'seq'='3','lost note response returns same receipt');
select pg_temp.rejects($q$select pg_temp.command('note','{"body":"Changed"}',0,'44000000-0000-0000-0000-000000000002')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('note','{"body":" "}')$q$,'22023');
select pg_temp.rejects($q$select pg_temp.command('note',jsonb_build_object('body',repeat('x',2001)))$q$,'22023');
select pg_temp.ok((select count(*)=1 from public.case_notes),'one immutable note after retry');
select pg_temp.rejects($q$update public.case_notes set body='rewrite'$q$,'42501');
select pg_temp.ok(public.pull_repair_changes('22000000-0000-0000-0000-000000000001',0,2)->>'cursor'='2','page cursor ends at last returned change');
select pg_temp.ok(jsonb_array_length(public.pull_repair_changes('22000000-0000-0000-0000-000000000001',2)->'changes')=1,'next page includes note');
select pg_temp.ok(public.pull_repair_changes('22000000-0000-0000-0000-000000000001',3)->>'cursor'='3','empty page preserves cursor');
select pg_temp.rejects($q$select public.pull_repair_changes('22000000-0000-0000-0000-000000000001',-1)$q$,'22023');
select pg_temp.rejects($q$select public.pull_repair_changes('22000000-0000-0000-0000-000000000001',0,501)$q$,'22023');
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000003',true);
select public.create_event('22000000-0000-0000-0000-000000000002','Other',current_date,'UTC');
select pg_temp.ok((select count(*)=0 from public.repair_cases),'other-event owner cannot read cases');
select pg_temp.ok((select count(*)=0 from public.case_notes),'other-event owner cannot read notes');
select pg_temp.rejects($q$select pg_temp.command('claim')$q$,'42501');
select pg_temp.rejects($q$select public.pull_repair_changes('22000000-0000-0000-0000-000000000001',0)$q$,'42501');
select pg_temp.rejects($q$select public.apply_repair_command('22000000-0000-0000-0000-000000000002',gen_random_uuid(),'33000000-0000-0000-0000-000000000001',3,'archive','{}')$q$,'22023');
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000001',true);
select pg_temp.ok(pg_temp.command('claim','{}',3)->>'status'='conflict','cannot steal confirmed ownership');
select pg_temp.ok(pg_temp.command('archive','{}',1)->>'status'='conflict','stale archive cannot hide a case');
select pg_temp.ok(pg_temp.command('archive','{}',3)->>'seq'='4','coordinator archive advances feed');
select pg_temp.ok(public.pull_repair_changes('22000000-0000-0000-0000-000000000001',3)->'changes'->0->'data'->>'tombstone'='true','archive sends bounded tombstone');
select pg_temp.rejects($q$select pg_temp.command('note','{"body":"late"}')$q$,'55000');
select public.set_event_member('22000000-0000-0000-0000-000000000001','11000000-0000-0000-0000-000000000002',1,null);
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select pg_temp.command('note','{"body":"First"}',0,'44000000-0000-0000-0000-000000000002')$q$,'42501');
select pg_temp.ok((select count(*)=0 from public.case_notes),'revocation removes note visibility');
reset role;
update public.events set status='closed' where id='22000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','11000000-0000-0000-0000-000000000001',true);
select pg_temp.ok(pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0,'44000000-0000-0000-0000-000000000001')->>'seq'='1','closed event still returns authorized prior receipt');
select pg_temp.rejects($q$select pg_temp.command('create','{"category":"Lamp","fault":"Dark"}',0)$q$,'55000');
reset role;
select pg_temp.ok((select count(*)=4 from public.applied_commands where event_id='22000000-0000-0000-0000-000000000001'),'only committed mutations have receipts');
rollback;
