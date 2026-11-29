alter table public.assembly_number_series
  drop constraint assembly_number_series_category_fkey,
  add constraint assembly_number_series_category_fkey
    foreign key (category) references public.assembly_categories (name) on update cascade;

create function private.manage_custom_assembly_category(
  p_name text, p_expected_prefix text, p_new_name text, p_new_prefix text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_series public.assembly_number_series;
begin
  if auth.uid() is null or not coalesce(public.can_edit(), false) then
    raise exception 'Only library editors may manage categories.' using errcode = '42501';
  end if;

  -- Local previews use an empty request to detect database support.
  if p_name is null then return; end if;

  -- Serialize with assembly inserts and updates while validating the category.
  lock table public.assemblies in share row exclusive mode;

  select s.* into current_series
  from public.assembly_number_series s
  join public.assembly_categories c on c.name = s.category
  where c.name = p_name and s.prefix = p_expected_prefix
    and s.subcategory is null and s.prefix not in ('900','910')
  for update of c, s;

  if not found then
    raise exception 'This category changed or cannot be edited. Refresh and try again.' using errcode = '23514';
  end if;

  if p_new_name is null then
    if current_series.last_number > 0 or exists (
      select 1 from public.assemblies a
      where a.category = p_name or a.number_series = current_series.prefix
         or split_part(a.product_number, '-', 1) = current_series.prefix
    ) then
      raise exception 'Only empty categories with unused product numbers can be deleted.' using errcode = '23514';
    end if;
    delete from public.assembly_number_series where prefix = current_series.prefix;
    delete from public.assembly_categories where name = p_name;
    return;
  end if;

  if p_new_prefix is null or p_new_prefix !~ '^(8[0-9]|9[0-9]|[1-9][0-9]{2})$' then
    raise exception 'Choose a prefix from 080 to 999.' using errcode = '23514';
  end if;
  if p_new_prefix <> current_series.prefix and (
    current_series.last_number > 0 or exists (
      select 1 from public.assemblies a
      where a.number_series = current_series.prefix
         or split_part(a.product_number, '-', 1) = current_series.prefix
    )
  ) then
    raise exception 'A prefix cannot change after product numbers have been assigned.' using errcode = '23514';
  end if;

  update public.assembly_categories
  set name = p_new_name, prefix = p_new_prefix where name = p_name;

  if p_new_prefix <> current_series.prefix then
    update public.assembly_number_series set prefix = p_new_prefix where prefix = current_series.prefix;
  end if;
  if p_new_name <> p_name then
    update public.assemblies set category = p_new_name where category = p_name;
  end if;
end;
$$;

revoke all on function private.manage_custom_assembly_category(text,text,text,text) from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.manage_custom_assembly_category(text,text,text,text) to authenticated;

create function public.manage_custom_assembly_category(
  p_name text, p_expected_prefix text, p_new_name text, p_new_prefix text
) returns void
language sql
security invoker
set search_path = ''
as $$
  select private.manage_custom_assembly_category(p_name, p_expected_prefix, p_new_name, p_new_prefix);
$$;

revoke all on function public.manage_custom_assembly_category(text,text,text,text) from public, anon, authenticated;
grant execute on function public.manage_custom_assembly_category(text,text,text,text) to authenticated;
