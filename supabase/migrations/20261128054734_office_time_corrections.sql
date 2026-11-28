create policy "office correct team time" on public.time_entries
  for update to authenticated
  using ((select public.role_of()) = 'office')
  with check ((select public.role_of()) = 'office');

-- Office corrections retain the worker and original entry attribution.
create function private.guard_office_time_correction() returns trigger
language plpgsql set search_path = '' as $$
declare
  editable_fields constant text[] := array['bid_id', 'work_date', 'hours', 'kind', 'night', 'note'];
begin
  if public.role_of() is distinct from 'office' then
    return new;
  end if;
  if (to_jsonb(new) - editable_fields) is distinct from (to_jsonb(old) - editable_fields) then
    raise exception 'Office can correct time details only.' using errcode = '42501';
  end if;
  if new.hours is null or new.hours <= 0 or new.hours > 24
     or new.work_date is null or not isfinite(new.work_date) then
    raise exception 'Choose a valid date and enter hours greater than 0 and no more than 24.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_office_time_correction() from public, anon, authenticated;
create trigger guard_office_time_correction before update on public.time_entries
  for each row execute function private.guard_office_time_correction();

create policy "office delete team time" on public.time_entries
  for delete to authenticated
  using ((select public.role_of()) = 'office');
