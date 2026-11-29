-- Track usage even when the line or saved revision is later removed.
lock table public.line_items, public.revisions in share row exclusive mode;
create table private.assembly_bid_usage (
  assembly_id uuid primary key references public.assemblies (id) on delete restrict
);
revoke all on private.assembly_bid_usage from public, anon, authenticated;

insert into private.assembly_bid_usage (assembly_id)
select distinct l.assembly_id
from public.line_items l
where l.assembly_id is not null
on conflict do nothing;

insert into private.assembly_bid_usage (assembly_id)
select distinct a.id
from public.revisions r
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(r.snapshot->'lines') = 'array' then r.snapshot->'lines' else '[]'::jsonb end
) line
join public.assemblies a on a.id::text = line->>'assembly_id'
on conflict do nothing;

create function private.record_assembly_bid_usage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'line_items' then
    if new.assembly_id is not null then
      insert into private.assembly_bid_usage (assembly_id) values (new.assembly_id)
      on conflict do nothing;
    end if;
  else
    insert into private.assembly_bid_usage (assembly_id)
    select distinct a.id
    from jsonb_array_elements(
      case when jsonb_typeof(new.snapshot->'lines') = 'array' then new.snapshot->'lines' else '[]'::jsonb end
    ) line
    join public.assemblies a on a.id::text = line->>'assembly_id'
    on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke all on function private.record_assembly_bid_usage() from public, anon, authenticated;

create trigger record_assembly_bid_usage
after insert or update of assembly_id on public.line_items
for each row execute function private.record_assembly_bid_usage();

create trigger record_assembly_bid_usage
after insert on public.revisions
for each row execute function private.record_assembly_bid_usage();

alter table public.assembly_number_series
add column available_numbers integer[] not null default '{}';

create or replace function private.assign_assembly_product_number()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  selected_series text := new.number_series;
  next_number integer;
  series_row public.assembly_number_series;
begin
  if not new.active then
    new.number_series := null;
    new.product_number := null;
    return new;
  end if;

  if selected_series is null then
    select min(prefix) into selected_series
    from public.assembly_number_series
    where category = new.category
    having count(*) = 1;
  end if;

  select * into series_row
  from public.assembly_number_series
  where prefix = selected_series and category = new.category
  for update;

  if not found then
    raise exception 'Choose a valid subcategory for %.', new.category using errcode = '23514';
  end if;

  select min(n) into next_number from unnest(series_row.available_numbers) n;
  if next_number is not null then
    update public.assembly_number_series
    set available_numbers = array_remove(available_numbers, next_number)
    where prefix = selected_series;
  elsif series_row.last_number < 999 then
    update public.assembly_number_series
    set last_number = last_number + 1
    where prefix = selected_series
    returning last_number into next_number;
  else
    raise exception 'Product numbers for series % are full.', selected_series using errcode = '23514';
  end if;

  new.number_series := selected_series;
  new.product_number := selected_series || '-' || lpad(next_number::text, 3, '0');
  return new;
end;
$$;

create function private.recycle_assembly_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_prefix text := split_part(old.product_number, '-', 1);
  old_number integer := split_part(old.product_number, '-', 2)::integer;
begin
  if old.product_number is null then return null; end if;

  perform 1 from public.assembly_number_series where prefix = old_prefix for update;
  if not found then return null; end if;

  if exists (
    select 1 from public.assemblies where split_part(product_number, '-', 1) = old_prefix
  ) then
    update public.assembly_number_series
    set available_numbers = array_append(available_numbers, old_number)
    where prefix = old_prefix and not old_number = any(available_numbers);
  else
    update public.assembly_number_series
    set last_number = 0, available_numbers = '{}'
    where prefix = old_prefix;
  end if;
  return null;
end;
$$;
revoke all on function private.recycle_assembly_number() from public, anon, authenticated;

create trigger recycle_assembly_number
after delete on public.assemblies
for each row execute function private.recycle_assembly_number();

create function private.remove_library_assembly(p_assembly_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.can_edit(), false) then
    raise exception 'Only library editors may remove assemblies.' using errcode = '42501';
  end if;

  -- Local previews use an empty request to detect database support.
  if p_assembly_id is null then return null; end if;

  perform 1 from public.assemblies where id = p_assembly_id for update;
  if not found then return 'deleted'; end if;

  if exists (select 1 from private.assembly_bid_usage where assembly_id = p_assembly_id) then
    update public.assemblies set active = false where id = p_assembly_id and active;
    return 'archived';
  end if;

  delete from public.assemblies where id = p_assembly_id;
  return 'deleted';
end;
$$;

revoke all on function private.remove_library_assembly(uuid) from public, anon, authenticated;
grant execute on function private.remove_library_assembly(uuid) to authenticated;

create function public.remove_library_assembly(p_assembly_id uuid) returns text
language sql security invoker set search_path = '' as $$
  select private.remove_library_assembly(p_assembly_id);
$$;

revoke all on function public.remove_library_assembly(uuid) from public, anon, authenticated;
grant execute on function public.remove_library_assembly(uuid) to authenticated;

-- Availability in the library does not change pricing for existing bid lines.
-- Preserve reviews that match the pre-migration estimate. Stale reviews retain
-- their old fingerprints, so a substantive edit is never silently approved.
lock table public.bid_reviews in share row exclusive mode;
create temporary table current_bid_review_fingerprints on commit drop as
select r.bid_id, r.fingerprint
from public.bid_reviews r
where r.stage in ('ready', 'approved', 'signed')
  and r.fingerprint = private.bid_review_fingerprint(r.bid_id);

create or replace function private.bid_review_fingerprint(p_bid_id uuid) returns text
language sql stable security definer set search_path = '' as $$
with job_areas as (select * from public.areas where bid_id=p_bid_id),
job_lines as (select l.* from public.line_items l join job_areas a on a.id=l.area_id),
used_assemblies as (select distinct assembly_id as id from job_lines where assembly_id is not null),
used_materials as (
  select material_id as id from public.assembly_materials where assembly_id in (select id from used_assemblies)
  union select from_material_id from public.bid_material_overrides where bid_id=p_bid_id
  union select to_material_id from public.bid_material_overrides where bid_id=p_bid_id
  union select from_material_id from public.area_material_overrides where area_id in (select id from job_areas)
  union select to_material_id from public.area_material_overrides where area_id in (select id from job_areas)
), used_finishes as (
  select finish_id as id from public.bid_finishes where bid_id=p_bid_id
  union select finish_id from public.area_finish_overrides where area_id in (select id from job_areas)
)
select md5(jsonb_build_object(
  'bid',(select (to_jsonb(b)-array['created_at','updated_at','status','due_at','bid_value','notes','lost_reason','sent_at','followup_days','completed_at','shop_rate_override']) || jsonb_strip_nulls(jsonb_build_object('shop_rate_override',b.shop_rate_override)) from public.bids b where id=p_bid_id),
  'areas',(select jsonb_agg(to_jsonb(a)-'created_at' order by id) from job_areas a),
  'lines',(select jsonb_agg(to_jsonb(l)-'created_at' order by id) from job_lines l),
  'finishes',(select jsonb_agg(to_jsonb(f) order by finish_id,slot) from public.bid_finishes f where bid_id=p_bid_id),
  'overrides',(select jsonb_agg(to_jsonb(o) order by from_material_id) from public.bid_material_overrides o where bid_id=p_bid_id),
  'area_overrides',(select jsonb_agg(to_jsonb(o) order by area_id,from_material_id) from public.area_material_overrides o where area_id in (select id from job_areas)),
  'area_finishes',(select jsonb_agg(to_jsonb(o) order by area_id,slot) from public.area_finish_overrides o where area_id in (select id from job_areas)),
  'change_orders',(select jsonb_agg(to_jsonb(c)-array['created_at','created_by','approved_at'] order by id) from public.change_orders c where bid_id=p_bid_id),
  -- Review depends on the assembly's estimate inputs, not its library classification.
  'assemblies',(select jsonb_agg(jsonb_build_object(
    'id', a.id, 'name', a.name, 'description', a.description,
    'pricing_unit', a.pricing_unit, 'build_minutes', a.build_minutes, 'install_minutes', a.install_minutes,
    'typical_width_in', a.typical_width_in, 'width_confirmed', a.width_confirmed,
    'sort_order', a.sort_order
  ) order by a.id) from public.assemblies a where id in (select id from used_assemblies)),
  'bom',(select jsonb_agg(to_jsonb(m)-'created_at' order by id) from public.assembly_materials m where assembly_id in (select id from used_assemblies)),
  'material_prices',(select jsonb_agg(to_jsonb(m)-array['created_at','updated_at','cost_updated_at'] order by id) from public.materials m where id in (select id from used_materials)),
  'finish_prices',(select jsonb_agg(to_jsonb(f)-array['created_at','updated_at','cost_updated_at'] order by id) from public.finishes f where id in (select id from used_finishes)),
  'settings',(select jsonb_agg(jsonb_build_array(key,value) order by key) from public.settings where key in (
    'material_markup','sub_markup','price_shop_rate','cost_shop_rate','cost_labor_share','install_rate','fuel_price_per_mile','fuel_cost_per_mile',
    'delivery_distance_threshold','delivery_rate_in_town','delivery_rate_out_of_town','equipment_kicker','equipment_kicker_threshold_lf',
    'design_hours_per_lf','punch_pct','per_diem_rate','per_diem_distance_threshold','per_diem_workday_hours','hotel_rate','gc_pct_cost','gc_pct_price','insurance_pct','tax_rate'))
)::text);
$$;

update public.bid_reviews r
set fingerprint = private.bid_review_fingerprint(r.bid_id)
from current_bid_review_fingerprints saved
where r.bid_id = saved.bid_id and r.fingerprint = saved.fingerprint;
