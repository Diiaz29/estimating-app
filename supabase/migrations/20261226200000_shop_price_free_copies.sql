-- What the shop login reads once the tables with prices are closed to it
-- (20261226201000_lock_prices_from_shop.sql). Each view leaves out every dollar
-- amount. This file only adds: run it before the app that reads the views goes
-- live, and run the lock after.
create view public.job_basics with (security_barrier = true) as
  select id, job_number, name, status, completed_at, address, drawings_date, created_at
  from public.bids where (select public.role_of()) is not null;

create view public.build_lines with (security_barrier = true) as
  select id, area_id, kind, assembly_id, name, quantity, entry_mode, entry_value, sort_order
  from public.line_items where (select public.role_of()) is not null;

create view public.material_names with (security_barrier = true) as
  select id, name from public.materials where (select public.role_of()) is not null;

create view public.finish_names with (security_barrier = true) as
  select id, name, color_code from public.finishes where (select public.role_of()) is not null;

create view public.change_order_statuses with (security_barrier = true) as
  select id, bid_id, status from public.change_orders where (select public.role_of()) is not null;

revoke all on public.job_basics, public.build_lines, public.material_names, public.finish_names, public.change_order_statuses from public, anon, authenticated;
grant select on public.job_basics, public.build_lines, public.material_names, public.finish_names, public.change_order_statuses to authenticated;

notify pgrst, 'reload schema';
