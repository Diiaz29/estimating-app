alter table public.assembly_categories
add column prefix text check (prefix ~ '^(8[0-9]|9[0-9]|[1-9][0-9]{2})$');

create or replace function private.register_assembly_category_series()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.prefix is not null then
    insert into public.assembly_number_series (prefix, category)
    values (new.prefix, new.name);
    return new;
  end if;

  -- Older app versions may still omit the prefix during deployment.
  loop
    insert into public.assembly_number_series (prefix, category)
    values (nextval('private.assembly_category_prefix')::text, new.name)
    on conflict (prefix) do nothing;
    exit when found;
  end loop;

  return new;
end;
$$;
