-- Which SpotOn job each QuickBooks job is. Finances is for admins, so only admins can read or change it.
create table public.quickbooks_job_links (
  quickbooks_job_id text primary key,
  -- null: someone said this QuickBooks job isn't in SpotOn
  bid_id uuid unique references public.bids(id) on delete cascade,
  matched_by uuid default auth.uid() references auth.users(id) on delete set null,
  matched_at timestamptz not null default now()
);
create index quickbooks_job_links_matched_by_idx on public.quickbooks_job_links(matched_by);
alter table public.quickbooks_job_links enable row level security;
revoke all on public.quickbooks_job_links from anon, authenticated;
grant select, insert, update, delete on public.quickbooks_job_links to authenticated;
create policy "admins match quickbooks jobs" on public.quickbooks_job_links
  for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));
