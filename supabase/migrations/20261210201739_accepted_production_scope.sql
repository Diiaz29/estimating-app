-- Materialize only non-financial scope metadata. Office/shop/PM roles need
-- production room IDs, not contract amounts or the priced proposal snapshot.
create table public.bid_production_scope (
  bid_id uuid primary key references public.bids(id) on delete cascade,
  accepted_option_ids uuid[] not null default '{}',
  excluded_option_ids uuid[] not null default '{}',
  unresolved_options text[] not null default '{}'
);
alter table public.bid_production_scope enable row level security;
revoke all on public.bid_production_scope from public, anon, authenticated;
grant select on public.bid_production_scope to authenticated;
create policy "team reads production scope" on public.bid_production_scope
  for select to authenticated using ((select public.role_of()) in ('admin','estimator','pm','office','viewer','shop'));

-- The original revision's raw areas and display areas were saved in the
-- same order. Verify the identity before mapping a displayed option key to
-- a room ID. Do not guess by a room name or a current list index.
create function private.refresh_awarded_production_scope(p_award public.bid_awards)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  snap jsonb;
  mapping jsonb := '{}'::jsonb;
  raw_area jsonb;
  display_area jsonb;
  option_key text;
  option_id uuid;
  selected_option jsonb;
  selected_ids uuid[] := '{}';
  excluded_ids uuid[] := '{}';
  all_ids uuid[] := '{}';
  unresolved text[] := '{}';
  idx integer;
begin
  if p_award.revision_number is not null then
    select snapshot into snap from public.revisions
      where bid_id=p_award.bid_id and rev_number=p_award.revision_number;
  end if;
  if jsonb_typeof(snap->'areas')='array' and jsonb_typeof(snap->'display'->'areas')='array'
    and jsonb_array_length(snap->'areas')=jsonb_array_length(snap->'display'->'areas') then
    for idx in 0..jsonb_array_length(snap->'areas')-1 loop
      raw_area := snap->'areas'->idx;
      display_area := snap->'display'->'areas'->idx;
      if raw_area->>'is_alternate'='true' and display_area->>'is_alternate'='true'
        and coalesce(display_area->>'change_order','false')='false'
        and raw_area->>'change_order_id' is null
        and raw_area->>'bid_id'=p_award.bid_id::text
        and raw_area->>'name'=display_area->>'name'
        and raw_area->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and (display_area->>'area_id' is null or display_area->>'area_id'=raw_area->>'id')
      then
        option_id := (raw_area->>'id')::uuid;
        all_ids := array_append(all_ids,option_id);
        mapping := mapping || jsonb_build_object(idx::text,jsonb_build_object('id',option_id,'label',display_area->>'name'));
      end if;
    end loop;
  end if;
  for selected_option in select value from jsonb_array_elements(p_award.selected_options) loop
    option_key := selected_option->>'key';
    if mapping ? coalesce(option_key,'') and mapping->option_key->>'label'=selected_option->>'label' then
      option_id := (mapping->option_key->>'id')::uuid;
      if not(option_id=any(selected_ids)) then selected_ids := array_append(selected_ids,option_id); end if;
    else
      unresolved := array_append(unresolved,coalesce(selected_option->>'label','Unknown accepted option'));
    end if;
  end loop;
  select coalesce(array_agg(distinct id),'{}'::uuid[]) into excluded_ids from unnest(all_ids) id where not(id=any(selected_ids));
  insert into public.bid_production_scope(bid_id,accepted_option_ids,excluded_option_ids,unresolved_options)
    values(p_award.bid_id,selected_ids,excluded_ids,unresolved)
  on conflict(bid_id) do update set accepted_option_ids=excluded.accepted_option_ids,
    excluded_option_ids=excluded.excluded_option_ids,unresolved_options=excluded.unresolved_options;
end;
$$;
revoke all on function private.refresh_awarded_production_scope(public.bid_awards) from public, anon, authenticated;

-- Only the award-row trigger can write the projection. It runs in the same
-- transaction and is not a client-callable function. Preserve mapped IDs if
-- an editor changes only the negotiated contract total later.
create function private.sync_awarded_production_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not coalesce(public.can_edit(),false) then
    raise exception 'Only estimate editors can change awarded scope.';
  end if;
  if tg_op='DELETE' then
    delete from public.bid_production_scope where bid_id=old.bid_id;
    return old;
  end if;
  if tg_op='UPDATE' and old.bid_id<>new.bid_id then
    raise exception 'An awarded contract cannot move to another bid.';
  end if;
  if tg_op='UPDATE' and old.revision_number is not distinct from new.revision_number
      and old.selected_options=new.selected_options
      and exists(select 1 from public.bid_production_scope where bid_id=new.bid_id)
  then return new; end if;
  perform private.refresh_awarded_production_scope(new);
  return new;
end;
$$;
revoke all on function private.sync_awarded_production_scope() from public, anon, authenticated;
create trigger sync_awarded_production_scope
after insert or update or delete on public.bid_awards for each row execute function private.sync_awarded_production_scope();

-- Backfill existing awards without touching any estimate, revision, order,
-- schedule or financial record. The projection survives deletion of a saved
-- revision; deleting a whole bid still cascades to its scope metadata.
do $$ declare a public.bid_awards; begin
  for a in select * from public.bid_awards loop
    perform private.refresh_awarded_production_scope(a);
  end loop;
end $$;
notify pgrst, 'reload schema';
