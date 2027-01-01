-- Receipts and card charges use the same categories as QuickBooks, by the same names, so entering them there is a straight copy.
-- Left out: the ones QuickBooks fills in by itself (payroll, depreciation, amortization, bad debt, reconciling) and "Uncategorized".
create table public.quickbooks_categories (
  quickbooks_id text primary key,
  -- exactly as QuickBooks spells it
  name text not null unique,
  parent text,
  -- which line of a job's estimate a receipt in this category counts against
  job_cost text not null default 'other' check (job_cost in ('materials', 'delivery', 'travel', 'subs', 'other')),
  -- a receipt for a card charge starts as overhead; the person can still pick a job
  usually_overhead boolean not null default false,
  -- listed first
  often_used boolean not null default false,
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

insert into public.quickbooks_categories (quickbooks_id, name, parent, job_cost, usually_overhead, often_used, sort_order) values
  ('104', 'Supplies & materials - COGS', 'Cost of Goods Sold', 'materials', false, true, 0),
  ('137', 'Supplies & materials', 'Supplies', 'materials', false, true, 1),
  ('1150040005', 'DIRECT COST SHOP SUPPLIES', null, 'materials', false, true, 2),
  ('85', 'Supplies', null, 'materials', false, true, 3),
  ('30', 'Contract labor', null, 'subs', false, true, 4),
  ('12', 'Shipping', null, 'delivery', false, true, 5),
  ('1150040012', 'LODGING', null, 'travel', false, true, 6),
  ('90', 'Travel', null, 'travel', false, true, 7),
  ('123', 'Travel meals', 'Meals', 'travel', false, true, 8),
  ('62', 'Meals', null, 'travel', true, true, 9),
  ('150', 'Vehicle gas & fuel', 'Vehicle expenses', 'travel', true, true, 10),
  ('127', 'Small tools & equipment', 'Office expenses', 'other', true, true, 11),
  ('74', 'Repairs & maintenance', null, 'other', true, true, 12),
  ('125', 'Office supplies', 'Office expenses', 'other', true, true, 13),
  ('64', 'Office expenses', null, 'other', true, true, 14),
  ('110', 'Memberships & subscriptions', 'General business expenses', 'other', true, true, 15),
  ('41', 'General business expenses', null, 'other', true, true, 16),
  ('115', 'Liability insurance', 'Insurance', 'other', true, true, 17),
  ('1150040011', 'Equipment insuranse', 'Insurance', 'other', true, true, 18),
  ('109', 'Workers'' compensation insurance', 'Employee benefits', 'other', true, true, 19),
  ('11', 'Cost of Goods Sold', null, 'other', true, false, 20),
  ('101', 'Cost of labor - COGS', 'Cost of Goods Sold', 'subs', false, false, 21),
  ('102', 'Equipment rental - COGS', 'Cost of Goods Sold', 'other', false, false, 22),
  ('103', 'Freight in - COGS', 'Cost of Goods Sold', 'delivery', false, false, 23),
  ('20', 'Advertising & marketing', null, 'other', true, false, 24),
  ('96', 'Listing fees', 'Advertising & marketing', 'other', true, false, 25),
  ('97', 'Social media', 'Advertising & marketing', 'other', true, false, 26),
  ('98', 'Website ads', 'Advertising & marketing', 'other', true, false, 27),
  ('37', 'Employee benefits', null, 'other', true, false, 28),
  ('105', 'Employee retirement plans', 'Employee benefits', 'other', true, false, 29),
  ('106', 'Group term life insurance', 'Employee benefits', 'other', true, false, 30),
  ('107', 'Health insurance & accident plans', 'Employee benefits', 'other', true, false, 31),
  ('108', 'Officers'' life insurance', 'Employee benefits', 'other', true, false, 32),
  ('111', 'Bank fees & service charges', 'General business expenses', 'other', true, false, 33),
  ('112', 'Continuing education', 'General business expenses', 'other', true, false, 34),
  ('113', 'Uniforms', 'General business expenses', 'other', true, false, 35),
  ('44', 'Insurance', null, 'other', true, false, 36),
  ('114', 'Business insurance', 'Insurance', 'other', true, false, 37),
  ('116', 'Property insurance', 'Insurance', 'other', true, false, 38),
  ('47', 'Interest paid', null, 'other', true, false, 39),
  ('117', 'Business loan interest', 'Interest paid', 'other', true, false, 40),
  ('118', 'Credit card interest', 'Interest paid', 'other', true, false, 41),
  ('119', 'Mortgage interest', 'Interest paid', 'other', true, false, 42),
  ('51', 'Legal & accounting services', null, 'other', true, false, 43),
  ('120', 'Accounting fees', 'Legal & accounting services', 'other', true, false, 44),
  ('121', 'Legal Fees', 'Legal & accounting services', 'other', true, false, 45),
  ('122', 'Meals with clients', 'Meals', 'other', true, false, 46),
  ('124', 'Merchant account fees', 'Office expenses', 'other', true, false, 47),
  ('126', 'Printing & photocopying', 'Office expenses', 'other', true, false, 48),
  ('129', 'Shipping & postage', 'Office expenses', 'other', true, false, 49),
  ('128', 'Software & apps', 'Office expenses', 'other', true, false, 50),
  ('24', 'Rent', null, 'other', true, false, 51),
  ('100', 'Building & land rent', 'Rent', 'other', true, false, 52),
  ('99', 'Equipment rental', 'Rent', 'other', true, false, 53),
  ('88', 'Taxes paid', null, 'other', true, false, 54),
  ('139', 'Property taxes', 'Taxes paid', 'other', true, false, 55),
  ('140', 'Airfare', 'Travel', 'travel', false, false, 56),
  ('141', 'Hotels', 'Travel', 'travel', false, false, 57),
  ('142', 'Taxis or shared rides', 'Travel', 'travel', false, false, 58),
  ('143', 'Vehicle rental', 'Travel', 'travel', false, false, 59),
  ('93', 'Utilities', null, 'other', true, false, 60),
  ('144', 'Disposal & waste fees', 'Utilities', 'other', true, false, 61),
  ('145', 'Electricity', 'Utilities', 'other', true, false, 62),
  ('146', 'Heating & cooling', 'Utilities', 'other', true, false, 63),
  ('147', 'Internet & TV services', 'Utilities', 'other', true, false, 64),
  ('148', 'Phone service', 'Utilities', 'other', true, false, 65),
  ('149', 'Water & sewer', 'Utilities', 'other', true, false, 66),
  ('94', 'Vehicle expenses', null, 'other', true, false, 67),
  ('151', 'Parking & tolls', 'Vehicle expenses', 'other', true, false, 68),
  ('152', 'Vehicle fines & penalties', 'Vehicle expenses', 'other', true, false, 69),
  ('153', 'Vehicle insurance', 'Vehicle expenses', 'other', true, false, 70),
  ('154', 'Vehicle registration', 'Vehicle expenses', 'other', true, false, 71),
  ('155', 'Vehicle repairs', 'Vehicle expenses', 'other', true, false, 72),
  ('156', 'Vehicle wash & road services', 'Vehicle expenses', 'other', true, false, 73),
  ('26', 'Business licenses', null, 'other', true, false, 74),
  ('28', 'Commissions & fees', null, 'other', true, false, 75),
  ('31', 'Contributions to charities', null, 'other', true, false, 76),
  ('39', 'Entertainment', null, 'other', true, false, 77),
  ('70', 'Penalties & settlements', null, 'other', true, false, 78),
  ('159', 'Purchases', null, 'materials', false, false, 79);
