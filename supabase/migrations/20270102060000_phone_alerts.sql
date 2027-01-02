-- Alerts on the iPhone and Android apps. Triggers put an alert in private.phone_alerts
-- for each person who wants it; the send-alerts function delivers it. Nothing is
-- written for someone who has not turned alerts on in the app.
-- Alerts show on a locked phone, so they never carry prices or amounts.

create table public.push_devices (
  token text primary key check (length(token) between 20 and 4096),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_devices_user_idx on public.push_devices (user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from anon, authenticated;

-- A row means "don't send me these", so a new kind of alert is on until someone turns it off.
create table public.alert_mutes (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('bid_due', 'bid_status', 'follow_ups', 'materials', 'reviews', 'receipts', 'dates', 'change_orders')),
  primary key (user_id, kind)
);
alter table public.alert_mutes enable row level security;
revoke all on public.alert_mutes from anon, authenticated;
grant select, insert, delete on public.alert_mutes to authenticated;
create policy "own alert choices" on public.alert_mutes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table private.phone_alerts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  path text not null,
  -- the same reminder is never queued twice for one person
  dedupe_key text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts integer not null default 0,
  sent_at timestamptz,
  unique (user_id, dedupe_key)
);
create index phone_alerts_waiting_idx on private.phone_alerts (created_at) where sent_at is null;
alter table private.phone_alerts enable row level security;
revoke all on private.phone_alerts from public, anon, authenticated;

-- A phone belongs to whoever signed in on it last.
create function public.register_push_device(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  insert into public.push_devices (token, user_id, platform) values (p_token, (select auth.uid()), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;
create function public.remove_push_device(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = (select auth.uid());
$$;
revoke all on function public.register_push_device(text, text), public.remove_push_device(text) from public, anon;
grant execute on function public.register_push_device(text, text), public.remove_push_device(text) to authenticated;

-- Queues one alert for each of these people, except whoever caused it.
create function private.queue_alert(p_users uuid[], p_kind text, p_title text, p_body text, p_path text, p_key text default null) returns void
language sql security definer set search_path = '' as $$
  insert into private.phone_alerts (user_id, kind, title, body, path, dedupe_key)
  select p.id, p_kind, left(p_title, 120), left(p_body, 240), p_path, p_key
  from public.profiles p
  where p.id = any (p_users)
    and p.id is distinct from (select auth.uid())
    and exists (select 1 from public.push_devices d where d.user_id = p.id)
    and not exists (select 1 from public.alert_mutes m where m.user_id = p.id and m.kind = p_kind)
  on conflict (user_id, dedupe_key) do nothing;
$$;
create function private.people_with_role(variadic p_roles text[]) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id), '{}') from public.profiles where role = any (p_roles);
$$;
create function private.job_label(p_bid_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select job_number || ' ' || name from public.bids where id = p_bid_id;
$$;
create function private.day_label(p_day date) returns text
language sql immutable set search_path = '' as $$ select to_char(p_day, 'FMDy, FMMon FMDD') $$;

-- One trigger function for every table. An alert that goes wrong must never stop someone's work from saving.
create function private.alert_on_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_job text; v_what text;
begin
  if tg_table_name = 'bids' then
    if new.status is distinct from old.status then
      perform private.queue_alert(private.people_with_role('admin', 'estimator', 'pm', 'office'), 'bid_status',
        new.job_number || ' ' || new.name,
        case new.status when 'sent' then 'The bid was sent.' when 'won' then 'The bid is now Won.' when 'lost' then 'The bid is now Lost.'
          when 'working' then 'The bid is now Working.' else 'The bid is now Received.' end,
        '/bids/' || new.id);
    end if;

  elsif tg_table_name = 'material_requests' then
    perform private.queue_alert(private.people_with_role('admin', 'estimator', 'pm'), 'materials',
      'New material request',
      trim_scale(new.quantity) || ' ' || new.unit || ' ' || new.title || ' for ' || coalesce(private.job_label(new.bid_id), 'the shop'),
      '/material-orders');

  elsif tg_table_name = 'bid_reviews' then
    if tg_op = 'UPDATE' and new.stage = old.stage and new.submitted_at = old.submitted_at then return null; end if;
    v_job := private.job_label(new.bid_id);
    if new.stage = 'ready' then
      perform private.queue_alert(private.people_with_role('admin'), 'reviews', v_job, 'This bid is waiting for your approval.', '/bids/' || new.bid_id || '/estimate');
    elsif new.stage in ('approved', 'changes_requested') then
      perform private.queue_alert(array[new.submitted_by, (select estimator_id from public.bid_estimator_assignments where bid_id = new.bid_id)], 'reviews', v_job,
        case new.stage when 'approved' then 'Your bid was approved.' else 'Your bid was sent back with changes to make.' end, '/bids/' || new.bid_id || '/estimate');
    end if;

  elsif tg_table_name = 'card_charges' then
    if tg_op = 'UPDATE' and new.assigned_to is not distinct from old.assigned_to then return null; end if;
    perform private.queue_alert(case when new.assigned_to is null then private.people_with_role('admin') else array[new.assigned_to] end, 'receipts',
      'Receipt needed', new.merchant || ', ' || private.day_label(new.charged_on) || '. Add the receipt when you can.', '/receipts');

  elsif tg_table_name = 'calendar_events' then
    if new.kind = 'custom' or new.deleted_at is not null or (new.event_date = old.event_date and new.end_date = old.end_date) then return null; end if;
    v_what := case new.kind when 'build' then 'Ready to ship' else 'Install' end;
    perform private.queue_alert(private.people_with_role('admin', 'estimator', 'pm', 'office', 'viewer', 'shop'), 'dates', private.job_label(new.bid_id),
      v_what || ' moved from ' || private.day_label(old.event_date) || ' to ' || private.day_label(new.event_date) || '.', '/schedule');

  elsif tg_table_name = 'change_orders' then
    if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then
      perform private.queue_alert(private.people_with_role('admin', 'estimator', 'pm'), 'change_orders', private.job_label(new.bid_id),
        'Change order ' || new.co_number || ' was approved: ' || new.title, '/bids/' || new.bid_id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'Phone alert skipped for %: %', tg_table_name, sqlerrm;
  return null;
end $$;

create trigger phone_alert after update of status on public.bids for each row execute function private.alert_on_change();
create trigger phone_alert after insert on public.material_requests for each row execute function private.alert_on_change();
create trigger phone_alert after insert or update on public.bid_reviews for each row execute function private.alert_on_change();
create trigger phone_alert after insert or update of assigned_to on public.card_charges for each row execute function private.alert_on_change();
create trigger phone_alert after update of event_date, end_date on public.calendar_events for each row execute function private.alert_on_change();
create trigger phone_alert after insert or update of status on public.change_orders for each row execute function private.alert_on_change();

-- The morning reminders. Runs every few minutes and only acts from 7 to 11 in the shop's time zone, so
-- daylight saving needs no care and a short outage doesn't lose a day. The keys stop repeats.
create function private.queue_morning_alerts(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c_zone constant text := 'America/Chicago';
  v_today date := (p_now at time zone c_zone)::date;
  r record;
begin
  if extract(hour from p_now at time zone c_zone) not between 7 and 10 then return; end if;

  for r in
    select b.id, b.job_number || ' ' || b.name as job, b.due_at at time zone c_zone as due, a.estimator_id
    from public.bids b left join public.bid_estimator_assignments a on a.bid_id = b.id
    where b.status in ('received', 'working') and (b.due_at at time zone c_zone)::date in (v_today, v_today + 3)
      and not exists (select 1 from public.bid_archives x where x.bid_id = b.id)
  loop
    -- With nobody assigned yet, every estimator hears about it.
    perform private.queue_alert(
      private.people_with_role('admin') || case when r.estimator_id is null then private.people_with_role('estimator') else array[r.estimator_id] end,
      'bid_due', r.job,
      case when r.due::date = v_today then 'This bid is due today at ' || to_char(r.due, 'FMHH12:MI AM') || '.'
        else 'This bid is due in 3 days, ' || private.day_label(r.due::date) || '.' end,
      '/bids/' || r.id, 'due:' || r.id || ':' || r.due::date || ':' || v_today);
  end loop;

  -- The same dates as "Follow up" on Today (followUpSummary in proposalFollowUps.ts): the latest one
  -- picked since the bid was sent, or the usual number of days after sending.
  for r in
    select b.id, b.job_number || ' ' || b.name as job, a.estimator_id
    from public.bids b left join public.bid_estimator_assignments a on a.bid_id = b.id
    where b.status = 'sent' and not exists (select 1 from public.bid_archives x where x.bid_id = b.id)
      and v_today = coalesce(
        (select f.next_on from public.bid_followups f
          where f.bid_id = b.id and f.next_on is not null and f.created_at >= coalesce(b.sent_at, '-infinity') order by f.created_at desc limit 1),
        ((b.sent_at + coalesce(b.followup_days, (select value from public.settings where key = 'followup_days'), 7) * interval '24 hours') at time zone c_zone)::date)
  loop
    perform private.queue_alert(
      private.people_with_role('admin', 'office') || case when r.estimator_id is null then private.people_with_role('estimator') else array[r.estimator_id] end,
      'follow_ups', r.job, 'Time to follow up on this bid.', '/bids/' || r.id || '#follow-ups', 'follow:' || r.id || ':' || v_today);
  end loop;

  for r in
    select e.id, e.kind, e.event_date, private.job_label(e.bid_id) as job from public.calendar_events e
    where e.kind in ('build', 'install') and e.deleted_at is null and e.event_date = v_today + 1
  loop
    perform private.queue_alert(private.people_with_role('admin', 'estimator', 'pm', 'office', 'viewer', 'shop'), 'dates', r.job,
      case r.kind when 'build' then 'Ready to ship tomorrow.' else 'Install starts tomorrow.' end,
      '/schedule', 'date:' || r.id || ':' || r.event_date);
  end loop;

  delete from private.phone_alerts where created_at < now() - interval '30 days';
end $$;

-- What the send-alerts function works from. Only the server's own key can call these.
create function public.claim_phone_alerts() returns table (alert_id bigint, title text, body text, path text, token text, platform text)
language sql security definer set search_path = '' as $$
  with waiting as (
    select a.id from private.phone_alerts a
    -- Late news is worse than none, and three tries are enough.
    where a.sent_at is null and a.created_at > now() - interval '6 hours' and a.attempts < 3
      and (a.claimed_at is null or a.claimed_at < now() - interval '2 minutes')
    order by a.id limit 200 for update skip locked
  ), claimed as (
    update private.phone_alerts a set claimed_at = now(), attempts = a.attempts + 1
    from waiting w where a.id = w.id returning a.*
  )
  select c.id, c.title, c.body, c.path, d.token, d.platform from claimed c join public.push_devices d on d.user_id = c.user_id;
$$;
create function public.finish_phone_alerts(p_sent bigint[], p_dead_tokens text[]) returns void
language sql security definer set search_path = '' as $$
  update private.phone_alerts set sent_at = now() where id = any (p_sent);
  delete from public.push_devices where token = any (p_dead_tokens);
$$;
revoke all on function public.claim_phone_alerts(), public.finish_phone_alerts(bigint[], text[]) from public, anon, authenticated;
grant execute on function public.claim_phone_alerts(), public.finish_phone_alerts(bigint[], text[]) to service_role;

-- The password the database sends with each call is made below and never leaves the vault.
-- The function asks here whether the one it was given is right.
create function public.is_alerts_key(p_key text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce(length(p_key) > 20 and p_key = (select decrypted_secret from vault.decrypted_secrets where name = 'alerts_key'), false);
end $$;
revoke all on function public.is_alerts_key(text) from public, anon, authenticated;
grant execute on function public.is_alerts_key(text) to service_role;

-- Wakes the send-alerts function when something is waiting. Does nothing until its
-- address is saved in the vault as alerts_url.
create function private.run_phone_alerts() returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_key text;
begin
  perform private.queue_morning_alerts();
  if not exists (select 1 from private.phone_alerts where sent_at is null and attempts < 3 and created_at > now() - interval '6 hours') then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'alerts_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'alerts_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alerts-key', v_key));
end $$;

revoke all on function private.queue_alert(uuid[], text, text, text, text, text), private.people_with_role(text[]), private.job_label(uuid),
  private.day_label(date), private.alert_on_change(), private.queue_morning_alerts(timestamptz), private.run_phone_alerts() from public, anon, authenticated;

do $$
begin
  -- A plain Postgres used for testing has neither.
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
    if not exists (select 1 from vault.secrets where name = 'alerts_key') then
      perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'alerts_key');
    end if;
    perform cron.schedule('phone-alerts', '* * * * *', 'select private.run_phone_alerts()');
  end if;
end $$;

notify pgrst, 'reload schema';
