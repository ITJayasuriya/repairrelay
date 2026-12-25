begin;
-- Synthetic fixtures and all changes roll back after this test.
insert into auth.users(id) select ('61000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid from generate_series(1,54) i;
create function pg_temp.ok(value boolean, label text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'FAIL: %',label; end if; raise notice 'PASS: %',label; end $$;
create function pg_temp.denied() returns void language plpgsql as $$
begin
 begin perform public.read_event_members('62000000-0000-4000-8000-000000000001');
 exception when insufficient_privilege then raise notice 'PASS: unauthorized roster denied'; return; end;
 raise exception 'FAIL: unauthorized roster';
end $$;
set local role anon;
select pg_temp.denied();
set local role authenticated;
select pg_temp.denied();
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);
select public.create_event('62000000-0000-4000-8000-000000000001','Roster',current_date,'UTC');
select public.create_event('62000000-0000-4000-8000-000000000002','Other roster',current_date,'UTC');
select pg_temp.ok(public.read_event_members('62000000-0000-4000-8000-000000000001')->'members'='[]'::jsonb,'owner is separate from delegated roster');
select public.set_event_member('62000000-0000-4000-8000-000000000001',('61000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,i-2,'repairer') from generate_series(2,53) i;
select public.set_event_member('62000000-0000-4000-8000-000000000002','61000000-0000-4000-8000-000000000054',0,'coordinator');
do $$
declare first_page jsonb; second_page jsonb; boundary uuid;
begin
 first_page := public.read_event_members('62000000-0000-4000-8000-000000000001');
 perform pg_temp.ok(jsonb_array_length(first_page->'members')=50,'roster first page bounded to 50');
 perform pg_temp.ok(first_page->'event'->>'membership_version'='52','roster includes current membership version');
 boundary := (first_page->'members'->49->>'user_id')::uuid;
 perform pg_temp.ok(boundary='61000000-0000-4000-8000-000000000051','roster ordered by UUID');
 second_page := public.read_event_members('62000000-0000-4000-8000-000000000001',boundary);
 perform pg_temp.ok(jsonb_array_length(second_page->'members')=2,'exclusive cursor returns remaining two members');
 perform pg_temp.ok(second_page->'members'->0->>'user_id'='61000000-0000-4000-8000-000000000052','roster page excludes boundary');
 perform pg_temp.ok(not exists(select 1 from jsonb_array_elements(first_page->'members') m where m->>'event_id'<>'62000000-0000-4000-8000-000000000001'),'roster excludes unrelated event');
end $$;
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000054',true);
select pg_temp.denied();
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);
select pg_temp.ok(jsonb_array_length(public.read_event_members('62000000-0000-4000-8000-000000000001')->'members')=50,'repairer can read its own event roster');
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000001',true);
select public.set_event_member('62000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000002',52,null);
select set_config('request.jwt.claim.sub','61000000-0000-4000-8000-000000000002',true);
select pg_temp.denied();
rollback;
