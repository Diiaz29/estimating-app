-- A purchase's category and note can be corrected in SpotOn before it is sent to QuickBooks. Null keeps what QuickBooks has.
-- Kept apart from charge_jobs, so it can be done before a job is picked and stays if the job is undone.
create table public.charge_edits (
  charge_id text primary key check (length(charge_id) between 1 and 100),
  category_id text references public.quickbooks_categories(quickbooks_id) on delete set null,
  note text check (length(note) between 1 and 1000)
);
create index charge_edits_category_id_idx on public.charge_edits(category_id);
alter table public.charge_edits enable row level security;
revoke all on public.charge_edits from anon, authenticated;
grant select, insert, update, delete on public.charge_edits to authenticated;
grant select on public.charge_edits to service_role;
create policy "admins correct a charge" on public.charge_edits
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- The record of each send also keeps what was changed and what it was before, so it can be put back by hand.
alter table public.quickbooks_job_sends
  add column category_id text, add column category_was text,
  add column note text, add column note_was text;
