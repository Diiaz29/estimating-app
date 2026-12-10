-- Explicit customer acceptance, separate from editable estimates and signed
-- proposal snapshots. Keep the accepted amount and option prices frozen.
create table public.bid_awards (
  bid_id uuid primary key references public.bids(id) on delete cascade,
  revision_number integer check (revision_number > 0),
  proposal_amount numeric(14,2) not null check (proposal_amount >= 0),
  selected_options jsonb not null default '[]'::jsonb check (jsonb_typeof(selected_options) = 'array'),
  contract_amount numeric(14,2) not null check (contract_amount >= 0),
  updated_at timestamptz not null default now()
);
alter table public.bid_awards enable row level security;
revoke all on public.bid_awards from anon, authenticated;
grant select, insert, update on public.bid_awards to authenticated;
create policy "money roles read awarded contracts" on public.bid_awards
  for select to authenticated using ((select public.role_of()) in ('admin','estimator','pm'));
create policy "editors insert awarded contracts" on public.bid_awards
  for insert to authenticated with check ((select public.can_edit()) and exists (
    select 1 from public.bids b where b.id=bid_id and b.status='won'
  ));
create policy "editors update awarded contracts" on public.bid_awards
  for update to authenticated using ((select public.can_edit()))
  with check ((select public.can_edit()) and exists (
    select 1 from public.bids b where b.id=bid_id and b.status='won'
  ));
-- Enforce the same locked basis at approval time, even if two editors
-- approve change orders concurrently or an older browser is still open.
create function public.enforce_change_order_contract_basis()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  accepted numeric;
  prior numeric;
begin
  if new.status <> 'approved' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then return new; end if;
  select contract_amount into accepted
    from public.bid_awards where bid_id = new.bid_id for update;
  if not found then raise exception 'Record the accepted contract before approving a change order.'; end if;
  if exists (select 1 from public.change_orders where bid_id=new.bid_id and status='approved' and id<>new.id and amount is null) then
    raise exception 'An approved change order is missing its locked amount.';
  end if;
  select accepted + coalesce(sum(round(amount,2)),0) into prior
    from public.change_orders where bid_id=new.bid_id and status='approved' and id<>new.id;
  if new.prior_contract is null or round(new.prior_contract,2) <> prior then
    raise exception 'The accepted contract or approved change orders changed. Review the updated contract before approving.';
  end if;
  if new.amount is null then raise exception 'Change order amount is required.'; end if;
  new.prior_contract := prior;
  new.amount := round(new.amount,2);
  return new;
end;
$$;
revoke all on function public.enforce_change_order_contract_basis() from public, anon, authenticated;
create trigger enforce_change_order_contract_basis
before insert or update of status on public.change_orders
for each row execute function public.enforce_change_order_contract_basis();

notify pgrst, 'reload schema';
