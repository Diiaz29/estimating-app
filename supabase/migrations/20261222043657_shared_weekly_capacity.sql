-- One row per Sunday. NULL follows regular capacity for that crew, while
-- zero is a closure. Resets keep the version so old edits cannot reappear.
create table public.capacity_weekly_hours (
  week_start date primary key check (isfinite(week_start) and extract(dow from week_start) = 0),
  shop numeric check (shop >= 0 and shop < 'Infinity'::numeric and shop = round(shop, 2)),
  install numeric check (install >= 0 and install < 'Infinity'::numeric and install = round(install, 2)),
  version bigint not null default 1 check (version > 0)
);

create function private.check_capacity_week_version()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.version is distinct from old.version + 1 then
    raise exception 'Weekly hours changed. Reload before saving.' using errcode = '40001';
  end if;
  return new;
end;
$$;
revoke all on function private.check_capacity_week_version() from public, anon, authenticated;
create trigger check_capacity_week_version before update on public.capacity_weekly_hours
  for each row execute function private.check_capacity_week_version();

alter table public.capacity_weekly_hours enable row level security;
revoke all on public.capacity_weekly_hours from public, anon, authenticated;
grant select, insert (week_start, shop, install, version), update (shop, install, version)
  on public.capacity_weekly_hours to authenticated;

-- Same access as the shared crew settings. First saves use INSERT, never
-- an upsert that could replace another editor's first save for the week.
create policy "Calendar editors read weekly hours" on public.capacity_weekly_hours
  for select to authenticated
  using ((select public.can_schedule()) or (select public.role_of()) = 'office');
create policy "Calendar editors add weekly hours" on public.capacity_weekly_hours
  for insert to authenticated
  with check (version = 1 and ((select public.can_schedule()) or (select public.role_of()) = 'office'));
create policy "Calendar editors update weekly hours" on public.capacity_weekly_hours
  for update to authenticated
  using ((select public.can_schedule()) or (select public.role_of()) = 'office')
  with check ((select public.can_schedule()) or (select public.role_of()) = 'office');
