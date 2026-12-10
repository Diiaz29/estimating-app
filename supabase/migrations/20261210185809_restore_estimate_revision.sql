-- A working estimate restore is a single transaction. Backups are deliberately
-- separate from numbered client revisions and internal review submissions.
create table public.estimate_restore_backups (
  id uuid primary key default gen_random_uuid(),
  bid_id uuid not null references public.bids(id) on delete cascade,
  source_label text not null,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object')
);

create index estimate_restore_backups_bid_created_idx
  on public.estimate_restore_backups(bid_id, created_at desc);
alter table public.estimate_restore_backups enable row level security;
revoke all on public.estimate_restore_backups from anon, authenticated;
grant select, insert on public.estimate_restore_backups to authenticated;
create policy "estimate editors read restore backups" on public.estimate_restore_backups
  for select to authenticated using ((select public.can_edit()));
create policy "estimate editors create restore backups" on public.estimate_restore_backups
  for insert to authenticated with check (
    (select public.can_edit()) and created_by = (select auth.uid())
  );

-- Read both sources by ID from the same bid: no caller-supplied arbitrary
-- snapshot and no edits to signed revisions, change orders or job history.
create function public.restore_estimate_version(
  p_bid_id uuid, p_source_id uuid, p_source_kind text
) returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  current_bid public.bids;
  saved_bid public.bids;
  source_snapshot jsonb;
  source_label text;
  backup_id uuid;
  room_ids uuid[];
  room_count integer;
  line_count integer;
  scope_only boolean;
  legacy_room_picks boolean;
  source_revision integer;
  source_backup_date timestamptz;
  restored_adders jsonb;
begin
  if auth.uid() is null or not coalesce(public.can_edit(), false) then
    raise exception 'Only admins and estimators can restore an estimate.' using errcode = '42501';
  end if;
  if p_bid_id is null or p_source_id is null or p_source_kind is null
    or p_source_kind not in ('revision','backup') then
    raise exception 'Choose a saved revision or working backup.';
  end if;

  -- Serialize restores on the same bid. Existing review triggers still run.
  select * into current_bid from public.bids where id = p_bid_id for update;
  if not found then raise exception 'Estimate not found.'; end if;
  if p_source_kind = 'revision' then
    select snapshot, rev_number into source_snapshot, source_revision
    from public.revisions where id = p_source_id and bid_id = p_bid_id and rev_number is not null;
    source_label := 'R' || source_revision;
  else
    select snapshot, created_at into source_snapshot, source_backup_date
    from public.estimate_restore_backups where id = p_source_id and bid_id = p_bid_id;
    source_label := 'working backup from ' || to_char(source_backup_date at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC';
  end if;
  if source_snapshot is null
    or jsonb_typeof(source_snapshot->'bid') is distinct from 'object'
    or jsonb_typeof(source_snapshot->'areas') is distinct from 'array'
    or jsonb_typeof(source_snapshot->'lines') is distinct from 'array'
    or source_snapshot->'bid'->>'id' is distinct from p_bid_id::text then
    raise exception 'This saved version does not contain a restorable estimate for this bid.';
  end if;

  select * into saved_bid from jsonb_populate_record(null::public.bids, source_snapshot->'bid');
  if exists (
    select 1 from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a
    where a.id is null or a.bid_id is distinct from p_bid_id
  ) then raise exception 'The saved room data does not belong to this bid.'; end if;
  if exists (
    select 1 from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a
    group by a.id having count(*) > 1
  ) then raise exception 'The saved estimate has duplicate room IDs.'; end if;
  if exists (
    select 1 from jsonb_populate_recordset(null::public.line_items, source_snapshot->'lines') l
    where l.id is null or l.area_id is null or not exists (
      select 1 from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a where a.id = l.area_id
    )
  ) then raise exception 'The saved estimate contains line items without a matching room.'; end if;

  select coalesce(array_agg(a.id), '{}'::uuid[]) into room_ids
  from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a
  where a.change_order_id is null;
  room_count := cardinality(room_ids);
  -- Restore only original estimate rooms. Never permit a supplied ID to
  -- move or overwrite a room belonging to another bid or change order.
  if exists (
    select 1 from public.areas a where a.id = any(room_ids)
    and (a.bid_id <> p_bid_id or a.change_order_id is not null)
  ) then raise exception 'A saved room now belongs to a different scope. No changes were made.'; end if;

  scope_only := exists (select 1 from public.change_orders where bid_id = p_bid_id)
    or exists (select 1 from public.areas where bid_id = p_bid_id and change_order_id is not null)
    or exists (select 1 from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a where a.change_order_id is not null)
    or coalesce((source_snapshot->>'has_change_orders')::boolean, false)
    or coalesce(saved_bid.adders->'change_orders', '{}'::jsonb) <> '{}'::jsonb;
  legacy_room_picks := jsonb_typeof(source_snapshot->'area_overrides') is distinct from 'array'
    or jsonb_typeof(source_snapshot->'area_finish_overrides') is distinct from 'array';

  -- Capture the actual pre-restore state on the server, inside the same
  -- transaction. A failed restore rolls the backup and all mutations back.
  insert into public.estimate_restore_backups(bid_id, source_label, created_by, snapshot)
  values (p_bid_id, source_label, auth.uid(), jsonb_build_object(
    'bid', to_jsonb(current_bid),
    'has_change_orders', exists (select 1 from public.change_orders where bid_id = p_bid_id),
    'areas', coalesce((select jsonb_agg(to_jsonb(a) order by a.sort_order, a.created_at, a.id) from public.areas a where a.bid_id = p_bid_id), '[]'::jsonb),
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.sort_order, l.created_at, l.id) from public.line_items l join public.areas a on a.id=l.area_id where a.bid_id=p_bid_id), '[]'::jsonb),
    'bid_finishes', coalesce((select jsonb_agg(to_jsonb(f)) from public.bid_finishes f where f.bid_id=p_bid_id), '[]'::jsonb),
    'overrides', coalesce((select jsonb_agg(to_jsonb(o)) from public.bid_material_overrides o where o.bid_id=p_bid_id), '[]'::jsonb),
    'area_overrides', coalesce((select jsonb_agg(to_jsonb(o)) from public.area_material_overrides o join public.areas a on a.id=o.area_id where a.bid_id=p_bid_id), '[]'::jsonb),
    'area_finish_overrides', coalesce((select jsonb_agg(to_jsonb(o)) from public.area_finish_overrides o join public.areas a on a.id=o.area_id where a.bid_id=p_bid_id), '[]'::jsonb)
  )) returning id into backup_id;

  -- Areas retain their original IDs. Keep matching rooms for older
  -- snapshots that didn't save per-room finish and hardware selections.
  delete from public.areas where bid_id = p_bid_id and change_order_id is null and not (id = any(room_ids));
  insert into public.areas(id, bid_id, name, sheet_ref, multiplier, is_alternate, sort_order, created_at, inclusions, exclusions, change_order_id)
  select a.id, p_bid_id, a.name, a.sheet_ref, coalesce(a.multiplier,1), coalesce(a.is_alternate,false),
    coalesce(a.sort_order,0), coalesce(a.created_at,now()), a.inclusions, a.exclusions, null
  from jsonb_populate_recordset(null::public.areas, source_snapshot->'areas') a
  where a.id = any(room_ids)
  on conflict (id) do update set name=excluded.name, sheet_ref=excluded.sheet_ref,
    multiplier=excluded.multiplier, is_alternate=excluded.is_alternate, sort_order=excluded.sort_order,
    inclusions=excluded.inclusions, exclusions=excluded.exclusions
  where public.areas.bid_id=p_bid_id and public.areas.change_order_id is null;
  if (select count(*) from public.areas where bid_id=p_bid_id and change_order_id is null and id=any(room_ids)) <> room_count then
    raise exception 'The saved rooms changed during restoration. No changes were made.';
  end if;

  delete from public.line_items l using public.areas a
    where l.area_id=a.id and a.bid_id=p_bid_id and a.change_order_id is null;
  insert into public.line_items(id,area_id,kind,assembly_id,name,quantity,entry_mode,entry_value,unit_price,unit_cost,rate_override,note,sort_order,created_at,markup_override)
    select l.id,l.area_id,l.kind,l.assembly_id,l.name,l.quantity,coalesce(l.entry_mode,'unit'),l.entry_value,
      l.unit_price,l.unit_cost,l.rate_override,l.note,coalesce(l.sort_order,0),coalesce(l.created_at,now()),l.markup_override
    from jsonb_populate_recordset(null::public.line_items,source_snapshot->'lines') l
    where l.area_id=any(room_ids);
  get diagnostics line_count = row_count;

  if jsonb_typeof(source_snapshot->'area_overrides') = 'array' then
    delete from public.area_material_overrides where area_id=any(room_ids);
    insert into public.area_material_overrides(area_id,from_material_id,to_material_id)
      select o.area_id,o.from_material_id,o.to_material_id
      from jsonb_populate_recordset(null::public.area_material_overrides,source_snapshot->'area_overrides') o
      where o.area_id=any(room_ids);
  end if;
  if jsonb_typeof(source_snapshot->'area_finish_overrides') = 'array' then
    delete from public.area_finish_overrides where area_id=any(room_ids);
    insert into public.area_finish_overrides(area_id,slot,finish_id)
      select o.area_id,o.slot,o.finish_id
      from jsonb_populate_recordset(null::public.area_finish_overrides,source_snapshot->'area_finish_overrides') o
      where o.area_id=any(room_ids);
  end if;

  -- Job-level selections affect both the original estimate and every CO.
  -- Preserve these when either version has change orders so a restoration
  -- cannot silently change the basis of a separately negotiated CO.
  if not scope_only then
    if jsonb_typeof(source_snapshot->'bid_finishes')='array' then
      delete from public.bid_finishes where bid_id=p_bid_id;
      insert into public.bid_finishes(bid_id,slot,finish_id)
        select p_bid_id,f.slot,f.finish_id
        from jsonb_populate_recordset(null::public.bid_finishes,source_snapshot->'bid_finishes') f
        where f.bid_id=p_bid_id;
    end if;
    if jsonb_typeof(source_snapshot->'overrides')='array' then
      delete from public.bid_material_overrides where bid_id=p_bid_id;
      insert into public.bid_material_overrides(bid_id,from_material_id,to_material_id)
        select p_bid_id,o.from_material_id,o.to_material_id
        from jsonb_populate_recordset(null::public.bid_material_overrides,source_snapshot->'overrides') o
        where o.bid_id=p_bid_id;
    end if;
    restored_adders := current_bid.adders || coalesce((
      select jsonb_object_agg(key,value) from jsonb_each(saved_bid.adders)
      where key in ('install','delivery','design','punch','per_diem','lodging','general_conditions','insurance')
        and jsonb_typeof(value)='boolean'
    ), '{}'::jsonb);
    update public.bids set
      adders=restored_adders,
      distance_miles=case when source_snapshot->'bid' ? 'distance_miles' then saved_bid.distance_miles else distance_miles end,
      labor_heads=case when source_snapshot->'bid' ? 'labor_heads' then saved_bid.labor_heads else labor_heads end,
      install_heads=case when source_snapshot->'bid' ? 'install_heads' then saved_bid.install_heads else install_heads end,
      tax_exempt=coalesce(saved_bid.tax_exempt,tax_exempt),
      shop_rate_override=case when source_snapshot->'bid' ? 'shop_rate_override' then saved_bid.shop_rate_override else shop_rate_override end,
      price_adjustment=coalesce(saved_bid.price_adjustment,price_adjustment),
      adjustment_note=case when source_snapshot->'bid' ? 'adjustment_note' then saved_bid.adjustment_note else adjustment_note end,
      adjustment_visible=coalesce(saved_bid.adjustment_visible,adjustment_visible),
      hidden_adjustment=coalesce(saved_bid.hidden_adjustment,hidden_adjustment),
      detail_breakdown=coalesce(saved_bid.detail_breakdown,detail_breakdown),
      inclusions=case when source_snapshot->'bid' ? 'inclusions' then saved_bid.inclusions else inclusions end,
      exclusions=case when source_snapshot->'bid' ? 'exclusions' then saved_bid.exclusions else exclusions end
    where id=p_bid_id;
  end if;

  return jsonb_build_object('backup_id',backup_id,'restored_rooms',room_count,'restored_lines',line_count,
    'scope_only',scope_only,'legacy_room_picks',legacy_room_picks,'source_label',source_label);
end;
$$;
revoke all on function public.restore_estimate_version(uuid,uuid,text) from public, anon;
grant execute on function public.restore_estimate_version(uuid,uuid,text) to authenticated;
