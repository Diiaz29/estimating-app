-- What SpotOn put into QuickBooks: which job went on which charge, who sent it and when. Only the send-jobs server function writes it.
create table public.quickbooks_job_sends (
  id bigint generated always as identity primary key,
  charge_id text not null,
  quickbooks_job_id text not null,
  sent_by uuid references auth.users(id) on delete set null,
  sent_at timestamptz not null default now()
);
create index quickbooks_job_sends_sent_by_idx on public.quickbooks_job_sends(sent_by);
alter table public.quickbooks_job_sends enable row level security;
revoke all on public.quickbooks_job_sends from anon, authenticated;
grant select on public.quickbooks_job_sends to authenticated;
grant select, insert on public.quickbooks_job_sends to service_role;
create policy "admins see what was sent to quickbooks" on public.quickbooks_job_sends
  for select to authenticated using ((select public.is_admin()));
