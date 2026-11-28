create table public.review_notification_dismissals (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  bid_id uuid not null references public.bid_reviews(bid_id) on delete cascade,
  review_version integer not null,
  dismissed_at timestamptz not null default now(),
  primary key (user_id, bid_id, review_version)
);
alter table public.review_notification_dismissals enable row level security;
revoke all on public.review_notification_dismissals from anon, authenticated;
grant select, insert, delete on public.review_notification_dismissals to authenticated;
create policy "admins read own dismissed alerts" on public.review_notification_dismissals for select to authenticated
  using (user_id=(select auth.uid()) and (select public.is_admin()));
create policy "admins dismiss current alerts" on public.review_notification_dismissals for insert to authenticated
  with check (user_id=(select auth.uid()) and (select public.is_admin()) and exists (
    select 1 from public.bid_reviews r where r.bid_id=review_notification_dismissals.bid_id and r.version=review_notification_dismissals.review_version
  ));
create policy "admins restore own alerts" on public.review_notification_dismissals for delete to authenticated
  using (user_id=(select auth.uid()) and (select public.is_admin()));
