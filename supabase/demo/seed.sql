-- Made-up jobs for the demo database. NEVER run this on the real database:
-- demo.reset() empties every table before filling it. It refuses to run if it
-- finds a login that is not a demo one. See README.md in this folder.

create schema if not exists demo;
revoke all on schema demo from public, anon, authenticated;

create or replace function demo.check_is_demo() returns void language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from auth.users where email not like '%@demo.spotonbid.com')
    or exists (select 1 from public.profiles where email not like '%@demo.spotonbid.com') then
    raise exception 'This is not the demo database. Nothing was changed.';
  end if;
  if not exists (select 1 from auth.users) and exists (select 1 from public.bids) and to_regclass('demo.starting_rows') is null then
    raise exception 'This database already holds bids. Nothing was changed.';
  end if;
end $$;
select demo.check_is_demo();

-- What the migrations put in (settings, categories and so on), kept so that a
-- reset can bring it back. Saved once, before any made-up data.
do $$ declare t text; begin
  if to_regclass('demo.starting_rows') is null then
    create table demo.starting_rows (table_name text primary key, data jsonb not null);
    for t in select tablename from pg_tables where schemaname = 'public' and tablename <> 'profiles' loop
      execute format('insert into demo.starting_rows select %L, jsonb_agg(to_jsonb(x)) from public.%I x having count(*) > 0', t, t);
    end loop;
  end if;
end $$;

-- Finished prices for sent and won bids, made by the app itself (revisions.sql).
create table if not exists demo.revisions (bid_no int primary key, data jsonb not null);

create or replace function demo.id(kind int, n int) returns uuid language sql immutable set search_path = '' as
$$ select ('00000000-0000-4000-' || (8000 + kind) || '-' || lpad(n::text, 12, '0'))::uuid $$;

-- A date that many days from today in Texas, moved off weekends.
create or replace function demo.day(days int) returns date language sql stable set search_path = '' as $$
  select d + case extract(isodow from d) when 6 then 2 when 7 then 1 else 0 end
  from (select (now() at time zone 'America/Chicago')::date + days as d) x
$$;
create or replace function demo.at(days int, clock time) returns timestamptz language sql stable set search_path = '' as
$$ select (demo.day(days) + clock) at time zone 'America/Chicago' $$;

-- Puts every made-up record back the way it started, dated around today.
create or replace function demo.reset() returns void language plpgsql set search_path = '' as $$
declare entry record; sam uuid := demo.id(0, 1); jordan uuid := demo.id(0, 2); casey uuid := demo.id(0, 3); riley uuid := demo.id(0, 4);
begin
  perform demo.check_is_demo();
  -- Skips alerts and review triggers while records are put back.
  perform set_config('session_replication_role', 'replica', true);

  execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') from pg_tables where schemaname in ('public', 'private') and tablename <> 'profiles');
  for entry in select * from demo.starting_rows loop
    execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)', entry.table_name, entry.table_name) using entry.data;
  end loop;

  -- People. The logins themselves are made once, by demo.add_login.
  delete from public.profiles where id not in (sam, jordan, casey, riley);
  insert into public.profiles (id, email, role, first_name, last_name, signer_name, signer_title, signature_data)
  select v.* from (values
    (sam, 'demo@demo.spotonbid.com', 'admin', 'Sam', 'Rivera', 'Sam Rivera', 'Owner', 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><path d="M5 45C30 0 40 70 60 30S100 50 120 25 160 50 195 20" fill="none" stroke="black" stroke-width="3"/></svg>'),
    (jordan, 'estimator@demo.spotonbid.com', 'estimator', 'Jordan', 'Lee', null, null, null),
    (casey, 'pm@demo.spotonbid.com', 'pm', 'Casey', 'Morgan', null, null, null),
    (riley, 'office@demo.spotonbid.com', 'office', 'Riley', 'Brooks', null, null, null)) v(id, email, role, first_name, last_name, signer_name, signer_title, signature_data)
  join auth.users u on u.id = v.id
  on conflict (id) do update set email = excluded.email, role = excluded.role, first_name = excluded.first_name, last_name = excluded.last_name,
    signer_name = excluded.signer_name, signer_title = excluded.signer_title, signature_data = excluded.signature_data;

  update public.text_settings t set value = v.value from (values
    ('company_name', 'Sample Millwork Co.'), ('company_address', '100 Example Street, Dallas, TX 75201'), ('company_phone', '(555) 010-0100'),
    ('company_email', 'office@example.com'), ('company_web', 'www.example.com')) v(key, value) where t.key = v.key;

  -- Rates are invented, not the shop's.
  insert into public.settings (key, label, group_name, value, format)
  select v.key, initcap(replace(v.key, '_', ' ')), v.group_name, v.value, v.format from (values
    ('price_shop_rate', 'Labor', 80, 'money'), ('cost_shop_rate', 'Labor', 40, 'money'), ('install_rate', 'Labor', 70, 'money'),
    ('material_markup', 'Markups', 1.25, 'factor'), ('sub_markup', 'Markups', 1.1, 'factor'),
    ('fuel_price_per_mile', 'Delivery', 2, 'money'), ('fuel_cost_per_mile', 'Delivery', 1, 'money'),
    ('delivery_rate_in_town', 'Delivery', 5, 'money'), ('delivery_rate_out_of_town', 'Delivery', 9, 'money'), ('delivery_distance_threshold', 'Delivery', 50, 'miles'),
    ('design_hours_per_lf', 'Added costs', 0.1, 'number'), ('punch_pct', 'Added costs', 0.02, 'percent'), ('per_diem_rate', 'Added costs', 50, 'money'),
    ('per_diem_distance_threshold', 'Added costs', 60, 'miles'), ('per_diem_workday_hours', 'Added costs', 10, 'number'), ('hotel_rate', 'Added costs', 140, 'money'),
    ('gc_pct_price', 'Added costs', 0.05, 'percent'), ('gc_pct_cost', 'Added costs', 0.03, 'percent'), ('insurance_pct', 'Added costs', 0.01, 'percent'),
    ('tax_rate', 'Tax', 0.08, 'percent'), ('overhead_pct', 'Overhead', 0.1, 'percent'), ('price_staleness_days', 'App', 90, 'days'), ('followup_days', 'App', 7, 'days')
  ) v(key, group_name, value, format) on conflict (key) do update set value = excluded.value;

  insert into public.customers (id, company, type, phone, email)
  select demo.id(1, n), company, type, '(555) 010-0' || (100 + n), 'bids' || n || '@example.com' from (values
    (1, 'Northgate Builders', 'GC'), (2, 'Cedar & Main Construction', 'GC'), (3, 'Halvorsen Contracting', 'GC'), (4, 'Lakeline Dental Group', 'direct'),
    (5, 'Brightwater General', 'GC'), (6, 'Tallgrass Architects', 'architect'), (7, 'Pioneer Interiors', 'GC')) v(n, company, type);
  insert into public.contacts (id, customer_id, name, role, phone, email)
  select demo.id(10, n), demo.id(1, n), name, role, '(555) 010-02' || lpad(n::text, 2, '0'), 'contact' || n || '@example.com' from (values
    (1, 'Alex Grant', 'Estimator'), (2, 'Morgan Diaz', 'Project manager'), (3, 'Taylor Reed', 'Project manager'), (4, 'Jamie Cole', 'Office manager'),
    (5, 'Robin Hale', 'Superintendent'), (6, 'Drew Park', 'Architect'), (7, 'Avery Stone', 'Estimator')) v(n, name, role);

  insert into public.bids (id, job_number, name, status, due_at, address, distance_miles, labor_heads, install_heads, created_at, updated_at, sent_at, completed_at, lost_reason, inclusions, exclusions, drawings_date, adders)
  select demo.id(2, n), to_char(now(), 'YY') || '-' || (100 + num), name, status, demo.at(due, '14:00'), address, miles, 2, 4,
    demo.at(coalesce(-sent, 0) - 12, '09:00'), demo.at(coalesce(-sent, -1), '16:00'), demo.at(-sent, '15:30'),
    case when n = 11 then demo.at(-20, '16:00') end, case when status = 'lost' then 'Price' end,
    'Submittals and shop drawings. Field measurement before fabrication.', 'Plumbing, electrical and backing in walls. Demolition. Painting.', demo.day(coalesce(-sent, 0) - 20),
    jsonb_build_object('punch', true, 'design', true, 'install', true, 'delivery', true, 'lodging', false, 'per_diem', false, 'insurance', false, 'general_conditions', false)
  from (values
    (1, 18, 'Lakeline Dental, Building B', 'working', 2, '410 Example Pkwy, Plano, TX', 34, null::int),
    (2, 21, 'Harbor Street Clinic Remodel', 'working', 5, '22 Sample St, Dallas, TX', 28, null),
    (3, 22, 'Oak Hollow Elementary Media Center', 'received', 8, '900 Test Rd, Rockwall, TX', 12, null),
    (4, 23, 'Summit Bank Lobby', 'received', 12, '15 Demo Ave, Frisco, TX', 41, null),
    (5, 9, 'Riverbend Hotel Guest Baths', 'sent', -9, '77 Mock Blvd, Fort Worth, TX', 62, 9),
    (6, 12, 'Fieldstone Law Offices', 'sent', -3, '301 Example Way, Dallas, TX', 30, 3),
    (7, 4, 'Mesa Pediatrics', 'sent', -16, '8 Placeholder Ln, Garland, TX', 18, 16),
    (8, 87, 'Willow Creek Library', 'won', -60, '1200 Sample Ave, Allen, TX', 29, 62),
    (9, 91, 'Copper Kettle Cafe', 'won', -52, '14 Demo Sq, Rockwall, TX', 9, 55),
    (10, 95, 'Eastfield Fire Station 4', 'won', -40, '500 Mock St, Mesquite, TX', 20, 41),
    (11, 70, 'Parkway Orthodontics', 'won', -100, '2 Test Ct, Plano, TX', 33, 99),
    (12, 1, 'Delmar Apartments Clubhouse', 'lost', -30, '66 Example Dr, Irving, TX', 38, 31)
  ) v(n, num, name, status, due, address, miles, sent);
  insert into public.bid_customers (bid_id, customer_id, won_through)
  select demo.id(2, b), demo.id(1, c), won from (values (1,4,false),(1,1,false),(2,2,false),(3,5,false),(4,1,false),(5,3,false),(6,7,false),(7,2,false),(8,5,true),(9,2,true),(10,1,true),(11,4,true),(12,7,false)) v(b, c, won);
  insert into public.bid_estimator_assignments (bid_id, estimator_id)
  select demo.id(2, n), case when n in (1, 3) then sam else jordan end from generate_series(1, 4) n
  where exists (select 1 from public.profiles where id = jordan);

  insert into public.materials (id, category, name, unit, cost, supplier, cost_updated_at)
  select demo.id(3, n), category, name, unit, cost, 'Example Supply', now() - case when n = 6 then interval '120 days' else interval '10 days' end from (values
    (1, 'SHEET GOODS', '3/4 white melamine', 'SHEET', 45), (2, 'SHEET GOODS', '1/4 white back', 'SHEET', 20), (3, 'HARDWARE', 'Soft-close hinge', 'EA', 3),
    (4, 'HARDWARE', 'Full-extension slide pair', 'EA', 15), (5, 'HARDWARE', 'Wire pull, 4 in', 'EA', 3), (6, 'SHEET GOODS', '3/4 particleboard', 'SHEET', 30),
    (7, 'EDGING', 'PVC edge, 1 mm', 'LF', 0.3), (8, 'HARDWARE', 'Drawer lock', 'EA', 7)) v(n, category, name, unit, cost);
  insert into public.finishes (id, type, name, brand, color_code, unit, cost)
  select demo.id(4, n), type, name, brand, code, unit, cost from (values
    (1, 'Laminate', 'Natural Oak', 'Sample Lam', 'S-101', 'SHEET', 95), (2, 'Laminate', 'Fog Gray', 'Sample Lam', 'S-204', 'SHEET', 85),
    (3, 'Laminate', 'Harbor Blue', 'Sample Lam', 'S-310', 'SHEET', 90), (4, 'Solid surface', 'Arctic White', 'Sample Solid', 'A-01', 'SHEET', 420)) v(n, type, name, brand, code, unit, cost);
  insert into public.assemblies (id, category, name, pricing_unit, build_minutes, install_minutes, typical_width_in, width_confirmed, product_number)
  select demo.id(5, n), category, name, unit, build, install, width, width is not null, number from (values
    (1, 'Base Cabinets', 'Base, 2 door', 'EA', 95, 35, 30, '11-001'), (2, 'Base Cabinets', 'Base, 3 drawer', 'EA', 130, 35, 24, '12-001'),
    (3, 'Wall Cabinets', 'Upper, 2 door', 'EA', 75, 40, 30, '21-001'), (4, 'Tall Cabinets', 'Tall storage, 2 door', 'EA', 150, 55, 36, '31-001'),
    (5, 'Countertops', 'Laminate top, square edge', 'LF', 22, 12, null, '41-001'), (6, 'Base Cabinets', 'Sink base', 'EA', 90, 40, 36, '15-001'),
    (7, 'Custom Millwork', 'Reception desk', 'LF', 210, 60, null, '71-001')) v(n, category, name, unit, build, install, width, number);
  insert into public.assembly_materials (id, assembly_id, material_id, slot, label, qty)
  select demo.id(6, row_number() over ()::int), demo.id(5, a), case when m is not null then demo.id(3, m) end, slot, label, qty from (values
    (1,1,null,'Box',0.9),(1,2,null,'Back',0.25),(1,3,null,'Hinges',4),(1,5,null,'Pulls',2),(1,null,'CABINET_LAM','Faces',0.35),
    (2,1,null,'Box',0.9),(2,2,null,'Back',0.2),(2,4,null,'Slides',3),(2,5,null,'Pulls',3),(2,null,'CABINET_LAM','Faces',0.35),
    (3,1,null,'Box',0.7),(3,2,null,'Back',0.25),(3,3,null,'Hinges',4),(3,5,null,'Pulls',2),(3,null,'CABINET_LAM','Faces',0.35),
    (4,1,null,'Box',1.8),(4,2,null,'Back',0.6),(4,3,null,'Hinges',6),(4,5,null,'Pulls',2),(4,null,'CABINET_LAM','Faces',0.8),
    (5,6,null,'Core',0.08),(5,null,'PLAM 1','Top',0.09),
    (6,1,null,'Box',0.8),(6,3,null,'Hinges',4),(6,5,null,'Pulls',2),(6,null,'CABINET_LAM','Faces',0.3),
    (7,6,null,'Core',0.5),(7,null,'PLAM 1','Faces',0.5)) v(a, m, slot, label, qty);
  insert into public.bid_finishes (bid_id, slot, finish_id)
  select demo.id(2, n), slot, demo.id(4, case when slot = 'PLAM 1' then 2 when n % 3 = 0 then 3 else 1 end)
  from generate_series(1, 12) n, unnest(array['CABINET_LAM', 'PLAM 1']) slot where n not in (3, 4);

  -- Rooms, with "assembly number:quantity" for what is in them.
  insert into public.areas (id, bid_id, name, sheet_ref, multiplier, is_alternate, sort_order)
  select demo.id(7, b * 10 + s), demo.id(2, b), name, sheet, times, optional, s from demo.rooms;
  insert into public.line_items (id, area_id, kind, assembly_id, quantity, sort_order)
  select demo.id(8, r.b * 1000 + r.s * 100 + i.n::int), demo.id(7, r.b * 10 + r.s), 'assembly', demo.id(5, split_part(i.item, ':', 1)::int), split_part(i.item, ':', 2)::numeric, i.n
  from demo.rooms r, unnest(string_to_array(r.items, ' ')) with ordinality i(item, n);

  -- Prices already sent to customers.
  insert into public.revisions (id, bid_id, rev_number, note, contract_amount, tax, true_cost, profit, margin_pct, snapshot, created_by, created_at)
  select demo.id(9, r.bid_no), b.id, case when b.status <> 'working' then 1 end, case when b.status <> 'working' then 'First send' end, (data->>'contract_amount')::numeric, (data->>'tax')::numeric, (data->>'true_cost')::numeric, (data->>'profit')::numeric, (data->>'margin_pct')::numeric,
    jsonb_set(jsonb_set(data->'snapshot', '{display,job_number}', to_jsonb(b.job_number)), '{bid}', to_jsonb(b)), 'demo@demo.spotonbid.com', coalesce(b.sent_at - interval '1 hour', demo.at(-1, '15:00'))
  from demo.revisions r join public.bids b on b.id = demo.id(2, r.bid_no);
  update public.bids b set bid_value = r.contract_amount from public.revisions r where r.bid_id = b.id;
  -- One bid is waiting for the owner's approval.
  update public.revisions set review_fingerprint = private.bid_review_fingerprint(bid_id) where id = demo.id(9, 2);
  insert into public.bid_reviews (bid_id, revision_id, stage, submitted_by, submitted_at, fingerprint)
  select r.bid_id, r.id, 'ready', jordan, r.created_at, r.review_fingerprint from public.revisions r where r.id = demo.id(9, 2) and exists (select 1 from public.profiles where id = jordan);
  insert into public.bid_awards (bid_id, revision_number, proposal_amount, contract_amount)
  select r.bid_id, 1, r.contract_amount, r.contract_amount from public.revisions r join public.bids b on b.id = r.bid_id where b.status = 'won';
  insert into public.bid_production_scope (bid_id) select id from public.bids where status = 'won';
  insert into public.bid_followups (id, bid_id, kind, note, next_on, revision_number, created_at, created_by) values
    (demo.id(11, 1), demo.id(2, 5), 'call', 'Taylor is still waiting on two other trades.', demo.day(0), null, demo.at(-4, '10:15'), sam),
    (demo.id(11, 2), demo.id(2, 7), 'email', 'Sent a note asking if they need anything else.', demo.day(3), null, demo.at(-6, '09:40'), sam);
  insert into public.change_orders (id, bid_id, co_number, title, description, status, created_by, created_at) values
    (demo.id(12, 1), demo.id(2, 8), 1, 'Add shelving at story corner', 'Owner asked for open shelves along the window wall.', 'draft', 'demo@demo.spotonbid.com', demo.at(-2, '11:00'));
  insert into public.areas (id, bid_id, name, sheet_ref, multiplier, is_alternate, sort_order, change_order_id)
  values (demo.id(7, 89), demo.id(2, 8), 'Story corner shelving', 'A4.5', 1, true, 9, demo.id(12, 1));
  insert into public.line_items (id, area_id, kind, assembly_id, quantity, sort_order) values (demo.id(8, 8901), demo.id(7, 89), 'assembly', demo.id(5, 3), 4, 1);

  insert into public.calendar_events (id, bid_id, kind, title, event_date, end_date, created_by) values
    (demo.id(13, 1), demo.id(2, 8), 'build', 'Ready to ship', demo.day(3), demo.day(3), sam),
    (demo.id(13, 2), demo.id(2, 8), 'install', 'Install', demo.day(7), greatest(demo.day(7), demo.day(9)), sam),
    (demo.id(13, 3), demo.id(2, 9), 'build', 'Ready to ship', demo.day(12), demo.day(12), sam),
    (demo.id(13, 4), demo.id(2, 10), 'install', 'Install', demo.day(0), demo.day(1), sam),
    (demo.id(13, 5), null, 'custom', 'Shop meeting', demo.day(2), demo.day(2), sam);
  insert into public.job_tasks (id, bid_id, name, start_date, business_days, done, sort_order)
  select demo.id(14, b * 10 + s), demo.id(2, b), name, demo.day(starts), length, done, s from generate_series(8, 10) b, (values
    (1, 'Field measure', -20, 1, true), (2, 'Shop drawings', -18, 4, true), (3, 'Order material', -12, 2, true), (4, 'Shop build', -4, 5, false), (5, 'Delivery', 5, 1, false), (6, 'Install', 7, 3, false)) v(s, name, starts, length, done);
  insert into public.time_entries (id, bid_id, worker, work_date, hours, kind, created_by)
  select demo.id(15, n), demo.id(2, b), worker, demo.day(-days), hours, kind, 'demo@demo.spotonbid.com' from (values
    (1, 8, 'Sam Rivera', 1, 6, 'shop'), (2, 8, 'Casey Morgan', 1, 8, 'shop'), (3, 8, 'Casey Morgan', 7, 7.5, 'shop'), (4, 10, 'Casey Morgan', 14, 8, 'field'),
    (5, 9, 'Jordan Lee', 7, 4, 'site_visit'), (6, 11, 'Casey Morgan', 28, 8, 'field'), (7, 11, 'Jordan Lee', 28, 8, 'field')) v(n, b, worker, days, hours, kind);
  insert into public.material_requests (id, bid_id, title, quantity, unit, status, expected_on)
  select demo.id(16, n), demo.id(2, b), title, qty, unit, status, demo.day(days) from (values
    (1, 8, 'Natural Oak laminate', 14, 'sheets', 'requested', 4), (2, 8, 'Soft-close hinges', 120, 'each', 'ordered', 2),
    (3, 9, 'Fog Gray laminate', 6, 'sheets', 'ordered', 6), (4, 10, 'Wire pulls, 4 in', 80, 'each', 'ordered', 1)) v(n, b, title, qty, unit, status, days);
  insert into public.shop_inventory (id, title, unit, on_hand, minimum, checked_at, checked_by) values
    (demo.id(17, 1), '3/4 white melamine', 'each', 42, 20, demo.at(-1, '08:00'), sam), (demo.id(17, 2), 'Soft-close hinge', 'case', 3, 5, demo.at(-1, '08:05'), sam),
    (demo.id(17, 3), 'Contact cement', 'gal', 6, 4, demo.at(-1, '08:10'), sam);
  insert into public.payment_methods (id, name, sort_order, owner_id) values (demo.id(18, 1), 'Amex 0001', 10, sam);
  insert into public.receipts (id, bid_id, file_path, amount, category, note, uploaded_by, receipt_date, payment_method_id, created_at)
  select demo.id(19, n), demo.id(2, b), 'demo/receipt.jpg', amount, category, note, 'demo@demo.spotonbid.com', demo.day(-days), demo.id(18, 1), demo.at(-days, '17:00') from (values
    (1, 8, 1240.55, 'materials', 'Sheet goods', 4), (2, 9, 318.20, 'materials', 'Hardware', 8), (3, 10, 96.40, 'travel', 'Fuel', 2), (4, 11, 2210.00, 'materials', 'Sheet goods', 45)) v(n, b, amount, category, note, days);
  insert into public.card_charges (id, payment_method_id, charged_on, merchant, amount, note, assigned_to, created_by) values
    (demo.id(20, 1), demo.id(18, 1), demo.day(-3), 'Example Hardware', 84.17, null, sam, sam);
  insert into public.quickbooks_job_links (quickbooks_job_id, bid_id, matched_by) select 'demo-' || n, demo.id(2, n), sam from generate_series(8, 11) n;
  insert into public.field_reports (id, bid_id, report_date, crew, work_performed, issues, next_steps, created_by, created_at) values
    (demo.id(21, 1), demo.id(2, 10), demo.day(-2), 'Casey, Jordan', 'Set base cabinets in the kitchen and day room.', 'Outlet in the day room is behind a cabinet.', 'Hang uppers.', 'demo@demo.spotonbid.com', demo.at(-2, '16:30'));

  perform set_config('session_replication_role', 'origin', true);
end $$;

-- Nobody can add themselves. A login that isn't one of the four would also stop the nightly reset.
create or replace function demo.only_demo_logins() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.id not in (select demo.id(0, n) from generate_series(1, 4) n) or new.email not like '%@demo.spotonbid.com' then
    raise exception 'The demo takes no new logins.';
  end if;
  return new;
end $$;
create or replace trigger only_demo_logins before insert or update of id, email on auth.users for each row execute function demo.only_demo_logins();

-- bid, order, room, sheet, how many alike, priced as an option, "assembly:quantity"
create table if not exists demo.rooms (b int, s int, name text, sheet text, times int, optional boolean, items text, primary key (b, s));
truncate demo.rooms;
insert into demo.rooms values
  (1,1,'Reception','A4.1',1,false,'7:12 2:2'), (1,2,'Exam rooms','A4.2',6,false,'6:1 2:1 3:2 5:6'), (1,3,'Break room','A4.3',1,false,'1:4 3:4 5:12'), (1,4,'Lab','A4.4',1,false,'1:6 2:4 4:2 5:24'),
  (2,1,'Front desk','A5.1',1,false,'7:10 2:2'), (2,2,'Exam rooms','A5.2',4,false,'6:1 1:1 3:2 5:6'), (2,3,'Nurse station','A5.3',1,false,'1:4 2:3 5:16'),
  (5,1,'Guest baths','A6.1',48,false,'6:1 5:4'), (5,2,'Lobby desk','A6.4',1,false,'7:18'),
  (6,1,'Reception','A3.1',1,false,'7:14'), (6,2,'File room','A3.2',1,false,'4:6 1:4 5:12'), (6,3,'Coffee bar','A3.3',1,true,'6:1 1:3 3:4 5:12'),
  (7,1,'Reception','A4.1',1,false,'7:10 2:2'), (7,2,'Exam rooms','A4.2',8,false,'6:1 2:1 3:2 5:6'), (7,3,'Break room','A4.3',1,false,'1:4 3:4 5:10'),
  (8,1,'Circulation desk','A7.1',1,false,'7:26 2:4'), (8,2,'Study rooms','A7.2',5,false,'1:2 5:10'), (8,3,'Staff work room','A7.3',1,false,'1:8 3:10 4:4 5:28'), (8,4,'Children''s area','A7.4',1,false,'1:10 5:32'),
  (9,1,'Service counter','A2.1',1,false,'7:16 1:4 2:4'), (9,2,'Back bar','A2.2',1,false,'1:6 3:8 5:18'),
  (10,1,'Kitchen','A8.1',1,false,'1:12 2:6 3:16 4:4 6:2 5:44'), (10,2,'Bunk rooms','A8.2',10,false,'4:2 1:1 5:5'), (10,3,'Day room','A8.3',1,false,'1:8 3:8 5:20'),
  (11,1,'Reception','A4.1',1,false,'7:12 2:2'), (11,2,'Treatment bays','A4.2',5,false,'6:1 2:2 5:8'), (11,3,'Consult room','A4.3',1,false,'1:4 3:4 5:10'),
  (12,1,'Clubhouse kitchen','A9.1',1,false,'1:8 2:4 3:12 6:1 5:26'), (12,2,'Mail room','A9.2',1,false,'4:4 5:12');

revoke all on all tables in schema demo from public, anon, authenticated;
revoke all on all functions in schema demo from public, anon, authenticated;
