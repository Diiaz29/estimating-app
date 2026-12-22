-- One shared set of planner defaults for the shop. Keep them separate from
-- estimate settings so changing availability cannot affect pricing or reviews.
create table public.capacity_crew_settings (
  id smallint primary key check (id = 1),
  shop integer not null check (shop >= 0),
  install integer not null check (install >= 0),
  hours numeric not null check (hours > 0 and hours <= 24 and hours = round(hours, 2)),
  days integer[] not null check (
    array_ndims(days) = 1 and cardinality(days) between 1 and 7
    and days <@ array[0,1,2,3,4,5,6] and array_position(days, null) is null
  ),
  version bigint not null check (version > 0)
);

insert into public.capacity_crew_settings (id, shop, install, hours, days, version)
values (1, 2, 4, 8, array[1,2,3,4,5], 1);

-- Editors must advance the version they loaded. Never let a second session
-- silently replace a newer change, even if it omitted the version filter.
create function private.check_capacity_crew_update()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.version is distinct from old.version + 1 then
    raise exception 'Crew settings changed. Reload before saving.' using errcode = '40001';
  end if;
  if cardinality(new.days) <> (select count(distinct day) from unnest(new.days) as d(day)) then
    raise exception 'Choose each working day only once.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_capacity_crew_update() from public, anon, authenticated;
create trigger check_capacity_crew_update before update on public.capacity_crew_settings
  for each row execute function private.check_capacity_crew_update();

alter table public.capacity_crew_settings enable row level security;
revoke all on public.capacity_crew_settings from public, anon, authenticated;
grant select, update (shop, install, hours, days, version) on public.capacity_crew_settings to authenticated;

-- Same team members who manage the shared calendar can use the planner.
create policy "Calendar editors read shared crew settings" on public.capacity_crew_settings
  for select to authenticated
  using ((select public.can_schedule()) or (select public.role_of()) = 'office');
create policy "Calendar editors update shared crew settings" on public.capacity_crew_settings
  for update to authenticated
  using ((select public.can_schedule()) or (select public.role_of()) = 'office')
  with check ((select public.can_schedule()) or (select public.role_of()) = 'office');
