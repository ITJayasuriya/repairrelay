begin;
insert into auth.users(id) values ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),('10000000-0000-0000-0000-000000000003'),('10000000-0000-0000-0000-000000000004');
create function pg_temp.check_that(ok boolean, label text) returns void
language plpgsql as $$ begin
  if ok is distinct from true then raise exception 'FAIL: %', label; end if;
  raise notice 'PASS: %', label;
end $$;
create function pg_temp.rejects(query text, expected text) returns void
language plpgsql as $$ begin
  begin
    execute query;
  exception when others then
    if sqlstate = expected then raise notice 'PASS: rejected with %', expected; return; end if;
    raise;
  end;
  raise exception 'FAIL: expected SQLSTATE % for %', expected, query;
end $$;


set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select public.create_event('20000000-0000-0000-0000-000000000011','Synthetic commands',current_date,'UTC');
select public.set_event_member('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000002',0,'repairer');
select public.set_event_member('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000003',1,'repairer');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"No sound"}'::jsonb)->>'status'='applied'),'create succeeds');
select pg_temp.check_that((select (public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"No sound"}'::jsonb)->'case'->>'ticket_no')::int=1),'lost create response returns original ticket');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"changed"}'::jsonb)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"No sound","assigned_to":"spoof"}'::jsonb)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000011',0,'create','{"category":null,"fault":"No sound"}'::jsonb)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000011',1,'claim','{}',2)$q$,'22023');
select pg_temp.rejects($q$insert into public.repair_cases(id,event_id,ticket_no,category,fault) values(gen_random_uuid(),'20000000-0000-0000-0000-000000000011',2,'x','x')$q$,'42501');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"No sound"}'::jsonb)$q$,'42501');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000011',1,'note','{"body":"Not mine"}'::jsonb)$q$,'42501');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000011',1,'claim','{}'::jsonb)->>'status'='applied'),'repairer claim confirmed');
select pg_temp.check_that((select (public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000011',1,'claim','{}'::jsonb)->'case'->>'version')::int=2),'lost claim response returns original version');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000011',0,'note','{"body":"Diagnosis"}'::jsonb)->>'status'='applied'),'append note tolerates stale base');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000011',0,'note','{"body":"Diagnosis"}'::jsonb)->>'seq'='3'),'lost note response returns same cursor');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000011',0,'note','{"body":"Changed"}'::jsonb)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000011',3,'note','{"body":" "}'::jsonb)$q$,'22023');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000005','30000000-0000-0000-0000-000000000011',3,'archive','{}'::jsonb)$q$,'42501');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000006','30000000-0000-0000-0000-000000000011',1,'claim','{}'::jsonb)->>'status'='conflict'),'second claim returns conflict');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000006','30000000-0000-0000-0000-000000000011',3,'note','{"body":"Not assigned"}'::jsonb)$q$,'42501');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000004',true);
select public.create_event('20000000-0000-0000-0000-000000000012','Other bench',current_date,'UTC');
select pg_temp.check_that((select count(*)=0 from public.repair_cases),'cross-event case reads isolated');
select pg_temp.check_that((select count(*)=0 from public.case_notes),'cross-event notes isolated');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000007','30000000-0000-0000-0000-000000000011',1,'claim','{}'::jsonb)$q$,'42501');
select pg_temp.rejects($q$select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',0)$q$,'42501');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
select pg_temp.check_that((select jsonb_array_length(public.pull_repair_changes('20000000-0000-0000-0000-000000000011',0,2)->'changes')=2),'bounded feed page');
select pg_temp.check_that((select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',0,2)->>'cursor'='2'),'cursor ends at returned page');
select pg_temp.check_that((select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',2,2)->>'cursor'='3'),'next page retains note');
select pg_temp.rejects($q$select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',-1)$q$,'22023');
select pg_temp.rejects($q$select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',0,501)$q$,'22023');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000008','30000000-0000-0000-0000-000000000011',1,'archive','{}'::jsonb)->>'status'='conflict'),'stale archive conflicts');
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000009','30000000-0000-0000-0000-000000000011',3,'archive','{}'::jsonb)->>'status'='applied'),'coordinator archive');
select pg_temp.check_that((select public.pull_repair_changes('20000000-0000-0000-0000-000000000011',3)->'changes'->0->'data'->>'tombstone'='true'),'archive publishes tombstone');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000010','30000000-0000-0000-0000-000000000011',4,'note','{"body":"Late"}'::jsonb)$q$,'55000');
select public.set_event_member('20000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000002',2,null);
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000004','30000000-0000-0000-0000-000000000011',0,'note','{"body":"Diagnosis"}'::jsonb)$q$,'42501');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
reset role;
update public.events set status='closed' where id='20000000-0000-0000-0000-000000000011';
set local role authenticated;
select pg_temp.check_that((select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000011',0,'create','{"category":"Audio","fault":"No sound"}'::jsonb)->>'seq'='1'),'authorized retry after closure returns original result');
select pg_temp.rejects($q$select public.apply_repair_command('20000000-0000-0000-0000-000000000011','40000000-0000-0000-0000-000000000011','30000000-0000-0000-0000-000000000012',0,'create','{"category":"Audio","fault":"No sound"}'::jsonb)$q$,'55000');
reset role;
select pg_temp.check_that((select count(*)=1 from public.case_notes where event_id='20000000-0000-0000-0000-000000000011'),'exactly one note after retries');
select pg_temp.check_that((select change_seq=4 and next_ticket_no=2 from public.events where id='20000000-0000-0000-0000-000000000011'),'rejections do not consume tickets or cursor');
select pg_temp.check_that((select count(*)=4 from public.applied_commands where event_id='20000000-0000-0000-0000-000000000011'),'only committed mutations have receipts');
rollback;
