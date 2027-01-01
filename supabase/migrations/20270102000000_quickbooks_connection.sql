-- SpotOn's connection to the shop's QuickBooks: one row, with encrypted tokens and a short-lived copy of the figures.
-- Only the server functions touch it. No login can read it, not even an admin's.
create table public.quickbooks_connection (
  id boolean primary key default true check (id),
  realm_id text not null,
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(),
  books jsonb,
  books_year integer,
  books_at timestamptz
);
create index quickbooks_connection_connected_by_idx on public.quickbooks_connection(connected_by);
alter table public.quickbooks_connection enable row level security;
revoke all on public.quickbooks_connection from anon, authenticated;
grant select, insert, update, delete on public.quickbooks_connection to service_role;
comment on table public.quickbooks_connection is 'Server functions only. Row level security is on with no policies on purpose.';
