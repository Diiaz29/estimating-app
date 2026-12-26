-- The shop login can't read a price, whatever it opens or asks the database for.
-- Run this after 20261226200000 and after the app that reads those views is live.
-- Everyone else reads exactly what they read before.

-- Named roles, so a login without a role, or a new kind of role, starts out closed.
create function private.can_read_prices() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_of() in ('admin','estimator','pm','office','viewer'), false)
$$;
revoke all on function private.can_read_prices() from public, anon;
grant execute on function private.can_read_prices() to authenticated;

alter policy "team read" on public.bids using ((select private.can_read_prices()));
alter policy "team read" on public.line_items using ((select private.can_read_prices()));
alter policy "team read" on public.materials using ((select private.can_read_prices()));
alter policy "team read" on public.finishes using ((select private.can_read_prices()));
alter policy "team read" on public.change_orders using ((select private.can_read_prices()));
alter policy "team read" on public.revisions using ((select private.can_read_prices()));
alter policy "team read" on public.receipts using ((select private.can_read_prices()));
alter policy "team read" on public.customer_documents using ((select private.can_read_prices()));
alter policy "team read" on public.settings using (
  (select private.can_read_prices())
  and (not private.is_cost_setting(key) or (select private.can_read_costs())));

-- Signed proposals and contracts are kept with the plans. The shop gets the plans.
alter policy "team read" on public.plans using (kind = 'plan' or (select private.can_read_prices()));

-- The same for the stored files themselves.
alter policy "team receipts read" on storage.objects using (bucket_id = 'receipts' and (select private.can_read_prices()));
alter policy "team customer docs read" on storage.objects using (bucket_id = 'customer-docs' and (select private.can_read_prices()));
alter policy "team plans read" on storage.objects using (
  bucket_id = 'plans' and ((select private.can_read_prices())
    or exists (select 1 from public.plans p where p.file_path = objects.name and p.kind = 'plan')));

-- The view reads past the revisions rules, so it needs the check too.
create or replace view public.revision_records with (security_barrier = true) as
  select r.id, r.bid_id, r.rev_number, r.note, r.contract_amount, r.tax,
    case when (select public.is_admin()) then r.true_cost end as true_cost,
    case when (select public.is_admin()) then r.profit end as profit,
    case when (select public.is_admin()) then r.margin_pct end as margin_pct,
    case when (select public.is_admin()) then r.snapshot else private.redact_snapshot(r.snapshot) end as snapshot,
    r.created_by, r.created_at
  from public.revisions r
  where (select private.can_read_prices());
