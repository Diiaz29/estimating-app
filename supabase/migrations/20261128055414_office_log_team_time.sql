-- Store the recipient separately from the person who entered the hours.
-- Keep the recipient ID and name on historical entries if an account is removed.
alter table public.time_entries add column logged_for_profile_id uuid;
create index time_entries_logged_for_profile on public.time_entries (logged_for_profile_id)
  where logged_for_profile_id is not null;

create policy "office read active shop workers" on public.shop_workers
  for select to authenticated using (active and (select public.role_of()) = 'office');

create policy "time recipient assigned by logging function" on public.time_entries
  as restrictive for insert to authenticated with check (logged_for_profile_id is null);

create function private.log_team_time(p_person_id uuid, p_is_shop_worker boolean, p_bid_id uuid,
  p_work_date date, p_hours numeric, p_note text, p_kind text, p_night boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor_email text;
  worker_name text;
  entry_id uuid;
begin
  if auth.uid() is null or not coalesce(public.role_of() in ('office', 'admin'), false) then
    raise exception 'Only office staff and admins may log time for someone else.' using errcode = '42501';
  end if;
  select email into actor_email from public.profiles where id = auth.uid();
  perform 1 from public.bids where id = p_bid_id and status = 'won' and completed_at is null for share;
  if not found then raise exception 'Choose an active job.'; end if;
  if p_work_date is null or not isfinite(p_work_date) or p_hours is null or p_hours <= 0 or p_hours > 24 then
    raise exception 'Choose a valid date and enter hours greater than 0 and no more than 24.';
  end if;

  if p_is_shop_worker is null or p_kind is null or p_kind not in ('shop','field','site_visit','punch_list') or p_night is null then
    raise exception 'Choose a valid person, time category, and night work setting.';
  end if;

  if p_is_shop_worker then
    select concat_ws(' ', first_name, last_name) into worker_name from public.shop_workers
      where id = p_person_id and active for share;
  else
    select coalesce(nullif(concat_ws(' ', nullif(trim(first_name), ''), nullif(trim(last_name), '')), ''), email)
      into worker_name from public.profiles where id = p_person_id and role <> 'shop' for share;
  end if;
  if not found then raise exception 'Choose a valid team member.'; end if;

  insert into public.time_entries (bid_id, worker, work_date, hours, note, kind, night,
    created_by, shop_worker_id, logged_for_profile_id)
  values (p_bid_id, worker_name, p_work_date, p_hours, nullif(trim(p_note), ''), p_kind, p_night,
    actor_email, case when p_is_shop_worker then p_person_id end,
    case when not p_is_shop_worker then p_person_id end)
  returning id into entry_id;
  return entry_id;
end;
$$;

create function public.log_team_time(p_person_id uuid, p_is_shop_worker boolean, p_bid_id uuid,
  p_work_date date, p_hours numeric, p_note text, p_kind text, p_night boolean)
returns uuid language sql security invoker set search_path = '' as $$
  select private.log_team_time(p_person_id, p_is_shop_worker, p_bid_id, p_work_date, p_hours, p_note, p_kind, p_night);
$$;

revoke all on function private.log_team_time(uuid,boolean,uuid,date,numeric,text,text,boolean) from public, anon;
revoke all on function public.log_team_time(uuid,boolean,uuid,date,numeric,text,text,boolean) from public, anon;
grant execute on function private.log_team_time(uuid,boolean,uuid,date,numeric,text,text,boolean) to authenticated;
grant execute on function public.log_team_time(uuid,boolean,uuid,date,numeric,text,text,boolean) to authenticated;
