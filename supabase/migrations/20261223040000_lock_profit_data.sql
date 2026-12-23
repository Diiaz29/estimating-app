-- Only admins may read job cost and profit. Until now every signed-in account
-- could read them straight from the API, whatever the screens showed.
--
-- Saved revisions are never rewritten: their rows stay byte for byte as they
-- are, and only who can read which part changes. Deploy the frontend first; it
-- works both before and after this migration.

-- ---------- 1. Internal cost settings ----------
-- Office keeps these because the Actuals page prices recorded hours with them.
create function private.is_cost_setting(p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select p_key in ('cost_shop_rate', 'cost_labor_share') or p_key like 'overhead\_%'
$$;
create function private.can_read_costs() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(public.role_of() in ('admin', 'office'), false)
$$;
revoke all on function private.is_cost_setting(text), private.can_read_costs() from public, anon;
grant execute on function private.is_cost_setting(text), private.can_read_costs() to authenticated;

drop policy "team read" on public.settings;
create policy "team read" on public.settings for select to authenticated
  using (not private.is_cost_setting(key) or (select private.can_read_costs()));

-- ---------- 2. Costs frozen when a change order is approved ----------
-- These lived in bids.adders, which the whole team reads.
create table public.change_order_costs (
  change_order_id uuid primary key,
  bid_id uuid not null references public.bids(id) on delete cascade,
  install_labor_cost numeric not null default 0,
  adder_costs jsonb not null default '{}'::jsonb check (jsonb_typeof(adder_costs) = 'object')
);
create index change_order_costs_bid_idx on public.change_order_costs(bid_id);
alter table public.change_order_costs enable row level security;
revoke all on public.change_order_costs from public, anon, authenticated;
grant select on public.change_order_costs to authenticated;
create policy "cost roles read change order costs" on public.change_order_costs
  for select to authenticated using ((select private.can_read_costs()));

create function private.approval_has_costs(p_approved jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_approved ? 'installLaborCost' or exists (
    select 1 from jsonb_array_elements(coalesce(p_approved->'adders', '[]'::jsonb)) a where a ? 'cost')
$$;
create function private.strip_approval_costs(p_approved jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select (p_approved - 'installLaborCost' - 'costs_pending') || case when jsonb_typeof(p_approved->'adders') = 'array'
    then jsonb_build_object('adders', (select coalesce(jsonb_agg(a - 'cost' order by n), '[]'::jsonb)
      from jsonb_array_elements(p_approved->'adders') with ordinality as x(a, n)))
    else '{}'::jsonb end
$$;
create function private.strip_adders_costs(p_adders jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_adders->'change_orders') = 'object' then
    p_adders || jsonb_build_object('change_orders', (
      select coalesce(jsonb_object_agg(key, case when jsonb_typeof(value->'approved') = 'object'
        then value || jsonb_build_object('approved', private.strip_approval_costs(value->'approved'))
        else value end), '{}'::jsonb)
      from jsonb_each(p_adders->'change_orders')))
    else p_adders end
$$;

create function private.store_approval_costs(p_bid_id uuid, p_change_order_id uuid, p_approved jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  costs jsonb;
  labor numeric := coalesce((p_approved->>'installLaborCost')::numeric, 0);
  crew_cost numeric;
  rate numeric;
begin
  select coalesce(jsonb_object_agg(a->>'key', coalesce((a->>'cost')::numeric, 0)), '{}'::jsonb) into costs
    from jsonb_array_elements(coalesce(p_approved->'adders', '[]'::jsonb)) a;
  -- The approver's browser could not see the hourly cost, so its install costs
  -- leave labor out. Add it here, matching priceBid in src/lib/pricing.ts.
  if coalesce((p_approved->>'costs_pending')::boolean, false) then
    select value into rate from public.settings where key = 'cost_shop_rate';
    crew_cost := (p_approved->>'installHours')::numeric * rate;
    if crew_cost is null then raise exception 'The change order cost could not be calculated. Check the hourly cost in Settings.'; end if;
    costs := costs || jsonb_build_object('install', coalesce((costs->>'install')::numeric, 0) + crew_cost);
    if exists (select 1 from jsonb_array_elements(p_approved->'adders') a where a->>'key' = 'install' and (a->>'enabled')::boolean) then
      labor := labor + crew_cost;
    end if;
  end if;
  insert into public.change_order_costs(change_order_id, bid_id, install_labor_cost, adder_costs)
  values (p_change_order_id, p_bid_id, labor, costs)
  on conflict (change_order_id) do update
    set install_labor_cost = excluded.install_labor_cost, adder_costs = excluded.adder_costs
    where public.change_order_costs.bid_id = excluded.bid_id;
end $$;

create function private.protect_change_order_costs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare entry record; approved jsonb;
begin
  if tg_op = 'UPDATE' then
    for entry in select key, value from jsonb_each(case when jsonb_typeof(new.adders->'change_orders') = 'object'
      then new.adders->'change_orders' else '{}'::jsonb end) loop
      approved := entry.value->'approved';
      if jsonb_typeof(approved) is distinct from 'object' then continue; end if;
      if coalesce((approved->>'costs_pending')::boolean, false) then
        perform private.store_approval_costs(new.id, entry.key::uuid, approved);
      elsif private.approval_has_costs(approved) then
        if auth.uid() is null or private.can_read_costs() then
          perform private.store_approval_costs(new.id, entry.key::uuid, approved);
        elsif not exists (select 1 from public.change_order_costs where change_order_id = entry.key::uuid) then
          -- An app tab from before this change may have an incomplete cost.
          raise exception 'SpotOn Bid was updated. Refresh the page, then approve this change order again.';
        end if;
      end if;
    end loop;
    delete from public.change_order_costs c where c.bid_id = new.id
      and jsonb_typeof(new.adders->'change_orders'->(c.change_order_id::text)->'approved') is distinct from 'object';
  end if;
  new.adders := private.strip_adders_costs(new.adders);
  return new;
end $$;
revoke all on function private.approval_has_costs(jsonb), private.strip_approval_costs(jsonb),
  private.store_approval_costs(uuid, uuid, jsonb), private.protect_change_order_costs() from public, anon, authenticated;
revoke all on function private.strip_adders_costs(jsonb) from public, anon;

-- Move the existing costs. Stripping them changes a bid's review fingerprint
-- but not its estimate, so keep every review that is valid right now valid.
create temporary table current_reviews on commit drop as
  select bid_id, fingerprint from public.bid_reviews
  where fingerprint = private.bid_review_fingerprint(bid_id);
do $$ declare entry record; begin
  for entry in
    select b.id, e.key, e.value->'approved' as approved
    from public.bids b cross join lateral jsonb_each(case when jsonb_typeof(b.adders->'change_orders') = 'object'
      then b.adders->'change_orders' else '{}'::jsonb end) e
    where jsonb_typeof(e.value->'approved') = 'object'
  loop
    if private.approval_has_costs(entry.approved) then
      perform private.store_approval_costs(entry.id, entry.key::uuid, entry.approved);
    end if;
  end loop;
end $$;
alter table public.bids disable trigger user;
update public.bids set adders = private.strip_adders_costs(adders)
  where adders is distinct from private.strip_adders_costs(adders);
alter table public.bids enable trigger user;
update public.bid_reviews r set fingerprint = private.bid_review_fingerprint(r.bid_id)
  from current_reviews c where c.bid_id = r.bid_id
  and r.fingerprint is distinct from private.bid_review_fingerprint(r.bid_id);

create trigger protect_change_order_costs before insert or update of adders on public.bids
  for each row execute function private.protect_change_order_costs();

-- ---------- 3. Revisions saved by someone who cannot see the hourly cost ----------
-- Their browser sends the hours; the hourly cost and approved change order
-- costs are added here, so the saved copy is as complete as an admin's.
create function private.complete_revision_costs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  basis jsonb := new.snapshot->'cost_basis';
  s jsonb := new.snapshot;
  parts jsonb := new.snapshot->'costBreakdown';
  rate numeric; shop numeric; crew numeric; base_install numeric; added numeric := 0;
  co jsonb; co_labor numeric; item record;
begin
  if basis is null then
    if auth.uid() is not null and not private.can_read_costs()
      and jsonb_typeof(s->'settings') = 'object' and not (s->'settings' ? 'cost_shop_rate') then
      raise exception 'SpotOn Bid was updated. Refresh the page, then save this estimate again.';
    end if;
    return new;
  end if;
  select value into rate from public.settings where key = 'cost_shop_rate';
  shop := (basis->>'shopHours')::numeric * rate;
  crew := (basis->>'installHours')::numeric * rate;
  if shop is null or crew is null or jsonb_typeof(parts) is distinct from 'object' then
    raise exception 'The estimate cost could not be calculated. Check the hourly cost in Settings.';
  end if;
  base_install := case when coalesce((s->'bid'->'adders'->>'install')::boolean, false) then crew else 0 end;

  -- Costs of the approved change orders in this contract, enabled rows only.
  select coalesce(jsonb_object_agg(x.key, x.cost), '{}'::jsonb) into co from (
    select a->>'key' as key, sum(coalesce((c.adder_costs->>(a->>'key'))::numeric, 0)) as cost
    from public.change_order_costs c
    cross join lateral jsonb_array_elements(coalesce(s->'bid'->'adders'->'change_orders'->(c.change_order_id::text)->'approved'->'adders', '[]'::jsonb)) a
    where c.bid_id = new.bid_id and basis->'changeOrders' ? c.change_order_id::text and (a->>'enabled')::boolean
    group by 1) x;
  select coalesce(sum(install_labor_cost), 0) into co_labor from public.change_order_costs
    where bid_id = new.bid_id and basis->'changeOrders' ? change_order_id::text;

  parts := parts || jsonb_build_object('shopLabor', shop, 'install', (parts->>'install')::numeric + base_install);
  added := shop + base_install;
  for item in select key, value::numeric as cost from jsonb_each_text(co) loop
    added := added + item.cost;
    parts := jsonb_set(parts, array[case when item.key in ('install', 'delivery') then item.key
        when item.key in ('per_diem', 'lodging') then 'travel' when item.key = 'design' then 'design' else 'other' end],
      to_jsonb(coalesce((parts->>(case when item.key in ('install', 'delivery') then item.key
        when item.key in ('per_diem', 'lodging') then 'travel' when item.key = 'design' then 'design' else 'other' end))::numeric, 0) + item.cost));
  end loop;
  parts := parts - 'design'; -- design time carries no cost bucket in the pricing engine

  s := (s - 'cost_basis') || jsonb_build_object(
    'costBreakdown', parts,
    'installLaborCost', coalesce((s->>'installLaborCost')::numeric, 0) + base_install + co_labor,
    'settings', coalesce(s->'settings', '{}'::jsonb) || (select jsonb_object_agg(key, value) from public.settings where private.is_cost_setting(key)),
    'adders', (select coalesce(jsonb_agg(a || jsonb_build_object('cost', coalesce((a->>'cost')::numeric, 0)
        + coalesce((co->>(a->>'key'))::numeric, 0)
        + case when a->>'key' = 'install' and (base_install > 0 or not co ? 'install') then crew else 0 end) order by n), '[]'::jsonb)
      from jsonb_array_elements(s->'adders') with ordinality as x(a, n)));
  new.snapshot := s;
  new.true_cost := new.true_cost + added;
  new.profit := new.contract_amount - new.true_cost;
  new.margin_pct := case when new.contract_amount > 0 then new.profit / new.contract_amount end;
  return new;
end $$;
revoke all on function private.complete_revision_costs() from public, anon, authenticated;
create trigger complete_revision_costs before insert on public.revisions
  for each row execute function private.complete_revision_costs();

-- ---------- 4. Reading revisions ----------
create function private.redact_snapshot(p_snapshot jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select (p_snapshot - 'costBreakdown' - 'installLaborCost' - 'cost_basis')
    || case when jsonb_typeof(p_snapshot->'settings') = 'object' then jsonb_build_object('settings',
      (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(p_snapshot->'settings') where not private.is_cost_setting(key))) else '{}'::jsonb end
    || case when jsonb_typeof(p_snapshot->'adders') = 'array' then jsonb_build_object('adders',
      (select coalesce(jsonb_agg(a - 'cost' order by n), '[]'::jsonb) from jsonb_array_elements(p_snapshot->'adders') with ordinality as x(a, n))) else '{}'::jsonb end
    || case when jsonb_typeof(p_snapshot->'bid'->'adders') = 'object' then jsonb_build_object('bid',
      (p_snapshot->'bid') || jsonb_build_object('adders', private.strip_adders_costs(p_snapshot->'bid'->'adders'))) else '{}'::jsonb end
$$;
revoke all on function private.redact_snapshot(jsonb) from public, anon;
-- A view checks function permission against the reader. These only remove fields.
grant execute on function private.redact_snapshot(jsonb), private.strip_adders_costs(jsonb), private.strip_approval_costs(jsonb) to authenticated;

-- Deliberately runs as its owner: signed-in users lose direct access to the
-- cost columns below, and this view decides who gets them. It shows the same
-- rows the revisions "team read" policy does.
create view public.revision_records with (security_barrier = true) as
  select r.id, r.bid_id, r.rev_number, r.note, r.contract_amount, r.tax,
    case when (select public.is_admin()) then r.true_cost end as true_cost,
    case when (select public.is_admin()) then r.profit end as profit,
    case when (select public.is_admin()) then r.margin_pct end as margin_pct,
    case when (select public.is_admin()) then r.snapshot else private.redact_snapshot(r.snapshot) end as snapshot,
    r.created_by, r.created_at
  from public.revisions r
  where (select auth.uid()) is not null;
revoke all on public.revision_records from public, anon, authenticated;
grant select on public.revision_records to authenticated;

revoke select on public.revisions from anon, authenticated;
grant select (id, bid_id, rev_number, note, contract_amount, tax, created_by, created_at, review_fingerprint)
  on public.revisions to authenticated;

-- Older restore backups hold a full copy of the bid, including approved costs.
revoke select on public.estimate_restore_backups from anon, authenticated;
grant select (id, bid_id, source_label, created_at, created_by) on public.estimate_restore_backups to authenticated;
-- The restore already checks for an admin or estimator first and touches one
-- bid only. It now needs its owner's rights to read the saved copy.
alter function public.restore_estimate_version(uuid, uuid, text) security definer;

notify pgrst, 'reload schema';
