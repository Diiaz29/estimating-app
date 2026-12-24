-- Card charges the office sees on the statement before the receipt is in.
-- A charge is a reminder only: job costs still come from receipts, so nothing is counted twice.
create table public.card_charges (
  id uuid primary key default gen_random_uuid(),
  payment_method_id uuid references public.payment_methods (id) on delete set null,
  charged_on date not null,
  merchant text not null check (length(btrim(merchant)) between 1 and 200),
  -- refunds are negative
  amount numeric(12,2) not null check (amount <> 0),
  note text check (length(note) <= 1000),
  -- who has the receipt; admins pick up the ones with nobody named
  assigned_to uuid references public.profiles (id) on delete set null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index card_charges_assigned_idx on public.card_charges (assigned_to);
create index card_charges_method_idx on public.card_charges (payment_method_id);

-- One receipt settles one charge. Deleting that receipt puts the charge back on the list.
alter table public.receipts add column charge_id uuid unique references public.card_charges (id) on delete set null;

alter table public.card_charges enable row level security;
revoke all on public.card_charges from anon, authenticated;
grant select, insert, update, delete on public.card_charges to authenticated;
create policy "own charges, office and admin all" on public.card_charges
  for select to authenticated
  using (assigned_to = (select auth.uid()) or (select public.role_of()) in ('office', 'admin'));
create policy "office admin add" on public.card_charges
  for insert to authenticated with check ((select public.role_of()) in ('office', 'admin'));
create policy "office admin change" on public.card_charges
  for update to authenticated
  using ((select public.role_of()) in ('office', 'admin')) with check ((select public.role_of()) in ('office', 'admin'));
create policy "office admin remove" on public.card_charges
  for delete to authenticated using ((select public.role_of()) in ('office', 'admin'));
