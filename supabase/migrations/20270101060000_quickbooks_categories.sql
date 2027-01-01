-- Receipts and card charges use the same categories as QuickBooks, by the same names, so entering them there is a straight copy.
-- Only the ones the shop used in 2026. QuickBooks has many more that nobody files under; add one here if it is ever needed.
create table public.quickbooks_categories (
  quickbooks_id text primary key,
  -- exactly as QuickBooks spells it
  name text not null unique,
  -- which line of a job's estimate a receipt in this category counts against
  job_cost text not null default 'other' check (job_cost in ('materials', 'delivery', 'travel', 'subs', 'other')),
  -- a receipt for a card charge starts as overhead; the person can still pick a job
  usually_overhead boolean not null default false,
  sort_order int not null default 0
);
alter table public.quickbooks_categories enable row level security;
revoke all on public.quickbooks_categories from anon, authenticated;
grant select, insert, update, delete on public.quickbooks_categories to authenticated;
create policy "team reads quickbooks categories" on public.quickbooks_categories for select to authenticated using (true);
create policy "admins add quickbooks categories" on public.quickbooks_categories for insert to authenticated with check ((select public.is_admin()));
create policy "admins change quickbooks categories" on public.quickbooks_categories for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins delete quickbooks categories" on public.quickbooks_categories for delete to authenticated using ((select public.is_admin()));

-- Kept as the name, so a receipt still says what it was filed under if QuickBooks drops the category. Older receipts have none.
alter table public.receipts add column quickbooks_category text check (length(quickbooks_category) between 1 and 200);
alter table public.card_charges add column quickbooks_category text check (length(quickbooks_category) between 1 and 200);

insert into public.quickbooks_categories (quickbooks_id, name, job_cost, usually_overhead, sort_order) values
  ('104', 'Supplies & materials - COGS', 'materials', false, 0),
  ('137', 'Supplies & materials', 'materials', false, 1),
  ('1150040005', 'DIRECT COST SHOP SUPPLIES', 'materials', false, 2),
  ('85', 'Supplies', 'materials', false, 3),
  ('30', 'Contract labor', 'subs', false, 4),
  ('12', 'Shipping', 'delivery', false, 5),
  ('1150040012', 'LODGING', 'travel', false, 6),
  ('90', 'Travel', 'travel', false, 7),
  ('123', 'Travel meals', 'travel', false, 8),
  ('62', 'Meals', 'travel', true, 9),
  ('150', 'Vehicle gas & fuel', 'travel', true, 10),
  ('127', 'Small tools & equipment', 'other', true, 11),
  ('74', 'Repairs & maintenance', 'other', true, 12),
  ('125', 'Office supplies', 'other', true, 13),
  ('64', 'Office expenses', 'other', true, 14),
  ('110', 'Memberships & subscriptions', 'other', true, 15),
  ('41', 'General business expenses', 'other', true, 16),
  ('115', 'Liability insurance', 'other', true, 17),
  ('1150040011', 'Equipment insuranse', 'other', true, 18),
  ('109', 'Workers'' compensation insurance', 'other', true, 19);
