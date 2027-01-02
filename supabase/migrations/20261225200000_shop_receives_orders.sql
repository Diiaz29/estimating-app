-- The shop login sees what is on the way and says when it arrives. It still
-- can't order, edit or cancel: there is no update policy for it, only this
-- function, which moves an order between Ordered and Delivered.
drop policy material_requests_read on public.material_requests;
create policy material_requests_read on public.material_requests for select to authenticated
using (
  requested_by = (select auth.uid())
  or (select public.role_of()) in ('admin','estimator','pm')
  or ((select public.role_of()) = 'shop' and status in ('ordered','delivered'))
);

-- p_received false takes back a wrong tap: only your own, and only for a day.
create function public.receive_material_request(p_request_id uuid, p_received boolean, p_updated_at timestamptz)
returns public.material_requests
language plpgsql security definer set search_path = '' as $$
declare
  saved public.material_requests;
begin
  if auth.uid() is null or coalesce(public.role_of(), '') not in ('admin','estimator','pm','shop') then
    raise exception 'You can’t mark orders received.' using errcode = '42501';
  end if;
  update public.material_requests r
  set status = case when p_received then 'delivered' else 'ordered' end
  where r.id = p_request_id and r.updated_at = p_updated_at
    and case when p_received then r.status = 'ordered'
      else r.status = 'delivered' and r.updated_by = auth.uid() and r.delivered_at > now() - interval '1 day' end
  returning r.* into saved;
  if saved.id is null then
    raise exception 'This order changed. Reload the list and try again.' using errcode = 'P0001';
  end if;
  return saved;
end;
$$;
revoke all on function public.receive_material_request(uuid, boolean, timestamptz) from public, anon;
grant execute on function public.receive_material_request(uuid, boolean, timestamptz) to authenticated;
