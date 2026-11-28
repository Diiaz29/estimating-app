create table public.assembly_categories (
  name text primary key check (name = btrim(name) and char_length(name) between 1 and 80)
);

create unique index assembly_categories_name_ci on public.assembly_categories (lower(name));

-- Seed the Library from the categories already used by assemblies, including archived ones.
insert into public.assembly_categories (name)
select distinct on (lower(btrim(category))) btrim(category)
from public.assemblies
where char_length(btrim(category)) between 1 and 80
order by lower(btrim(category)), btrim(category);

alter table public.assembly_categories enable row level security;
revoke all on public.assembly_categories from public, anon, authenticated;
grant select, insert on public.assembly_categories to authenticated;

create policy "team view assembly categories" on public.assembly_categories
  for select to authenticated using (true);
create policy "editors add assembly categories" on public.assembly_categories
  for insert to authenticated with check ((select public.can_edit()));
