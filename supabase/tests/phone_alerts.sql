-- Run on a scratch copy with the demo data. Everything is rolled back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.check(p_ok boolean, p_what text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'FAILED: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
create function pg_temp.who(p_kind text) returns text language sql as $$
  select coalesce(string_agg(p.role, ',' order by p.role), '') from private.phone_alerts a join public.profiles p on p.id = a.user_id where a.kind = p_kind $$;
create temp table t as select (select id from public.bids where status = 'working' limit 1) as bid,
  (select id from public.profiles where role = 'admin') as admin, (select id from public.profiles where role = 'estimator') as estimator,
  (select id from public.profiles where role = 'shop') as shop;
grant select on t to authenticated;
delete from public.bid_estimator_assignments where bid_id = (select bid from t);

-- Nobody has the app yet
update public.bids set status = 'sent' where id = (select bid from t);
select pg_temp.check((select count(*) = 0 from private.phone_alerts), 'nothing is queued before anyone turns alerts on');

insert into public.push_devices (token, user_id, platform) select 'device-token-for-' || role || '-phone', id, 'ios' from public.profiles;
select set_config('request.jwt.claims', json_build_object('sub', (select admin from t), 'role', 'authenticated')::text, true);
update public.bids set status = 'won' where id = (select bid from t);
select pg_temp.check(pg_temp.who('bid_status') = 'estimator,office,pm', 'a status change reaches the office team, not the person who made it');
select pg_temp.check((select bool_and(body = 'The bid is now Won.') from private.phone_alerts where kind = 'bid_status'), 'and says the new status');

insert into public.alert_mutes (user_id, kind) select id, 'materials' from public.profiles where role = 'pm';
select set_config('request.jwt.claims', json_build_object('sub', (select shop from t), 'role', 'authenticated')::text, true);
set local role authenticated;
insert into public.material_requests (bid_id, title, quantity, unit) select bid, 'Oak edge band', 12.50, 'rolls' from t;
reset role;
select pg_temp.check(pg_temp.who('materials') = 'admin,estimator', 'a material request skips someone who turned those off');
select pg_temp.check((select bool_and(body like '12.5 rolls Oak edge band for %') from private.phone_alerts where kind = 'materials'), 'and reads well');

insert into public.card_charges (charged_on, merchant, amount, assigned_to) select '2026-12-22', 'Home Depot', 512.34, estimator from t;
select pg_temp.check(pg_temp.who('receipts') = 'estimator', 'a charge asks the person who has the receipt');
insert into public.card_charges (charged_on, merchant, amount) values ('2026-12-22', 'Lowes', 10);
select pg_temp.check(pg_temp.who('receipts') = 'admin,estimator', 'a charge with nobody named asks the admins');

update public.calendar_events set event_date = event_date + 1, end_date = end_date + 1 where id = (select id from public.calendar_events where kind = 'install' and deleted_at is null limit 1);
select pg_temp.check((select count(*) > 0 and bool_and(body like 'Install moved from % to %') from private.phone_alerts where kind = 'dates'), 'a moved install date says both dates');
select pg_temp.check((select bool_and(body !~ '\$|512') from private.phone_alerts), 'no amounts in any alert');

delete from private.phone_alerts;
update public.bids set status = 'working', due_at = '2027-03-15 14:00 America/Chicago' where id = (select bid from t);
delete from private.phone_alerts;
select private.queue_morning_alerts('2027-03-12 06:59 America/Chicago');
select pg_temp.check(pg_temp.who('bid_due') = '', 'no reminder before 7');
select private.queue_morning_alerts('2027-03-12 07:01 America/Chicago');
select private.queue_morning_alerts('2027-03-12 07:06 America/Chicago');
select pg_temp.check(pg_temp.who('bid_due') = 'admin,estimator', 'three days before, once each');
select private.queue_morning_alerts('2027-03-13 07:01 America/Chicago');
select pg_temp.check((select count(*) = 2 from private.phone_alerts where kind = 'bid_due'), 'quiet in between');
-- the clocks changed on March 14
select private.queue_morning_alerts('2027-03-15 07:01 America/Chicago');
select pg_temp.check((select count(*) = 2 from private.phone_alerts where kind = 'bid_due' and body = 'This bid is due today at 2:00 PM.'), 'and the morning it is due, at the right time');

-- Follow-ups: a week after sending unless a date was picked since
delete from private.phone_alerts;
update public.settings set value = 7 where key = 'followup_days';
update public.bids set status = 'sent', sent_at = '2027-03-10 22:30 America/Chicago', followup_days = null where id = (select bid from t);
delete from private.phone_alerts;
insert into public.bid_followups (id, bid_id, kind, next_on, created_at, created_by) select gen_random_uuid(), bid, 'schedule', '2027-03-12', '2027-03-01 12:00Z', admin from t;
create function pg_temp.follows() returns bigint language sql as $$ select count(*) from private.phone_alerts where kind = 'follow_ups' and path = '/bids/' || (select bid from t) || '#follow-ups' $$;
select private.queue_morning_alerts('2027-03-12 07:01 America/Chicago');
select pg_temp.check(pg_temp.follows() = 0, 'a follow-up date from before the bid was sent again is ignored');
-- 7 days of 24 hours across the clock change, as on Today
select private.queue_morning_alerts('2027-03-17 07:01 America/Chicago');
select private.queue_morning_alerts('2027-03-17 07:06 America/Chicago');
select pg_temp.check(pg_temp.follows() = 3 and pg_temp.who('follow_ups') = 'admin,estimator,office', 'a sent bid is followed up a week later, once each');
insert into public.bid_followups (id, bid_id, kind, note, next_on, created_at, created_by) select gen_random_uuid(), bid, 'call', 'Call back', '2027-03-22', '2027-03-17 15:00Z', admin from t;
delete from private.phone_alerts;
select private.queue_morning_alerts('2027-03-17 08:01 America/Chicago');
select pg_temp.check(pg_temp.follows() = 0, 'moving the date moves the reminder');
select private.queue_morning_alerts('2027-03-22 07:01 America/Chicago');
select pg_temp.check(pg_temp.follows() = 3, 'and it comes on the new date');

-- Delivery
select pg_temp.check((select count(*) > 0 from public.claim_phone_alerts()), 'the sender picks up what is waiting');
select pg_temp.check((select count(*) = 0 from public.claim_phone_alerts()), 'and not twice');
select public.finish_phone_alerts((select array_agg(id) from private.phone_alerts), array['device-token-for-shop-phone']);
select pg_temp.check((select bool_and(sent_at is not null) from private.phone_alerts) and not exists (select 1 from public.push_devices where token like '%shop%'), 'sent alerts are marked and dead phones dropped');

-- Access
select set_config('request.jwt.claims', json_build_object('sub', (select shop from t), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.register_push_device('device-token-for-admin-phone', 'ios');
select pg_temp.check((select count(*) = 0 from public.alert_mutes), 'nobody sees another person''s choices');
do $$ begin perform public.claim_phone_alerts(); raise exception 'FAILED: a signed-in person could read alerts'; exception when insufficient_privilege then raise notice 'ok: only the server can read alerts'; end $$;
do $$ begin perform * from public.push_devices; raise exception 'FAILED: phones are readable'; exception when insufficient_privilege then raise notice 'ok: phone addresses are private'; end $$;
reset role;
select pg_temp.check((select user_id = (select shop from t) from public.push_devices where token = 'device-token-for-admin-phone'), 'a shared phone follows whoever signed in last');

-- A broken alert must not stop the work
alter table private.phone_alerts drop column body;
update public.bids set status = 'lost' where id = (select bid from t);
select pg_temp.check((select status = 'lost' from public.bids where id = (select bid from t)), 'a broken alert does not stop a save');
rollback;
