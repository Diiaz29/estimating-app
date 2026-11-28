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
    'active', a.active, 'sort_order', a.sort_order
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
