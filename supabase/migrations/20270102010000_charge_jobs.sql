-- Which job a QuickBooks charge was for, answered in SpotOn. Accounting is for admins, so only admins can read or change it.
create table public.charge_jobs (
  -- the id read-books gives one line of a charge, such as purchase-200-2
  charge_id text primary key,
  -- null: overhead, not for a job. Deleting the job asks the question again.
  bid_id uuid references public.bids(id) on delete cascade,
  answered_by uuid default auth.uid() references auth.users(id) on delete set null,
  answered_at timestamptz not null default now()
);
create index charge_jobs_bid_id_idx on public.charge_jobs(bid_id);
create index charge_jobs_answered_by_idx on public.charge_jobs(answered_by);
alter table public.charge_jobs enable row level security;
revoke all on public.charge_jobs from anon, authenticated;
grant select, insert, update, delete on public.charge_jobs to authenticated;
create policy "admins say which job a charge was for" on public.charge_jobs
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
