create schema if not exists private;

create table public.assembly_number_series (
  prefix text primary key check (prefix ~ '^[1-9][0-9]{1,2}$'),
  category text not null references public.assembly_categories (name),
  subcategory text,
  last_number integer not null default 0 check (last_number between 0 and 999)
);

alter table public.assembly_number_series enable row level security;
revoke all on public.assembly_number_series from public, anon, authenticated;
grant select on public.assembly_number_series to authenticated;

create policy "team view assembly numbering"
on public.assembly_number_series for select to authenticated using (true);

insert into public.assembly_categories (name)
values
  ('Base Cabinets'), ('Wall Cabinets'), ('Tall Cabinets'), ('Countertops'),
  ('Panels and Finished Ends'), ('Hardware and Accessories'), ('Custom Millwork'),
  ('Hoover Systems'), ('Sphero')
on conflict do nothing;

insert into public.assembly_number_series (prefix, category, subcategory)
values
  ('10', 'Base Cabinets', 'General base'),
  ('11', 'Base Cabinets', 'Doors only'),
  ('12', 'Base Cabinets', 'Drawers only'),
  ('13', 'Base Cabinets', 'Doors and drawers'),
  ('14', 'Base Cabinets', 'Open cabinets and shelving'),
  ('15', 'Base Cabinets', 'Purpose-built cabinets'),
  ('16', 'Base Cabinets', 'Drawers with an open cubby'),
  ('21', 'Wall Cabinets', 'Doors only'),
  ('24', 'Wall Cabinets', 'Open cabinets and shelving'),
  ('31', 'Tall Cabinets', 'Doors only'),
  ('41', 'Countertops', 'Laminate'),
  ('42', 'Countertops', 'Solid surface'),
  ('43', 'Countertops', 'Unfinished tops'),
  ('44', 'Countertops', 'Custom work surfaces'),
  ('51', 'Panels and Finished Ends', 'Panels and finished ends'),
  ('52', 'Panels and Finished Ends', 'Cubicle inserts'),
  ('61', 'Hardware and Accessories', 'Brackets and supports'),
  ('62', 'Hardware and Accessories', 'Cabinet accessories'),
  ('71', 'Custom Millwork', 'Reception desks'),
  ('72', 'Custom Millwork', 'Feature walls'),
  ('73', 'Custom Millwork', 'Kiosks and displays'),
  ('74', 'Custom Millwork', 'Benches and seating'),
  ('79', 'Custom Millwork', 'Other custom millwork'),
  ('900', 'Hoover Systems', null),
  ('910', 'Sphero', null);

-- Include any assemblies archived after the original numbering rollout.
update public.assembly_number_series series
set last_number = existing.last_number
from (
  select split_part(product_number, '-', 1) as prefix,
         max(split_part(product_number, '-', 2)::integer) as last_number
  from public.assemblies
  where product_number is not null
  group by 1
) existing
where series.prefix = existing.prefix;

-- Keep prefixes for user-created categories separate from standard and client groups.
create sequence private.assembly_category_prefix start with 100 maxvalue 899;

insert into public.assembly_number_series (prefix, category)
select nextval('private.assembly_category_prefix')::text, category.name
from public.assembly_categories category
where not exists (
  select 1 from public.assembly_number_series series where series.category = category.name
)
order by category.name;

create function private.register_assembly_category_series()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.assembly_number_series (prefix, category)
  values (nextval('private.assembly_category_prefix')::text, new.name);
  return new;
end;
$$;

revoke all on function private.register_assembly_category_series() from public, anon, authenticated;

create trigger register_assembly_category_series
after insert on public.assembly_categories
for each row execute function private.register_assembly_category_series();

alter table public.assemblies add column number_series text references public.assembly_number_series (prefix);

create function private.assign_assembly_product_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_series text := new.number_series;
  next_number integer;
begin
  if not new.active then
    new.number_series := null;
    new.product_number := null;
    return new;
  end if;

  -- One-series categories can be assigned directly by the server.
  if selected_series is null then
    select min(prefix) into selected_series
    from public.assembly_number_series
    where category = new.category
    having count(*) = 1;
  end if;

  if selected_series is null or not exists (
    select 1 from public.assembly_number_series
    where prefix = selected_series and category = new.category
  ) then
    raise exception 'Choose a valid subcategory for %.', new.category using errcode = '23514';
  end if;

  -- This row update serializes saves within the same series.
  update public.assembly_number_series
  set last_number = last_number + 1
  where prefix = selected_series and last_number < 999
  returning last_number into next_number;

  if next_number is null then
    raise exception 'Product numbers for series % are full.', selected_series using errcode = '23514';
  end if;

  new.number_series := selected_series;
  new.product_number := selected_series || '-' || lpad(next_number::text, 3, '0');
  return new;
end;
$$;

revoke all on function private.assign_assembly_product_number() from public, anon, authenticated;

create trigger assign_assembly_product_number
before insert on public.assemblies
for each row execute function private.assign_assembly_product_number();
