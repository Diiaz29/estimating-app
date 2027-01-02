-- A receipt can be added to a QuickBooks purchase on the Accounting page, before anyone has said which job it was for.
alter table public.receipts add column quickbooks_charge_id text unique check (length(quickbooks_charge_id) between 1 and 100);
alter table public.receipts drop constraint receipts_target_check;
alter table public.receipts add constraint receipts_target_check
  check (is_overhead or bid_id is not null or quickbooks_charge_id is not null);

-- The receipt follows its purchase: picking, changing or undoing the job moves it too. Runs as the admin who answered.
create function private.move_purchase_receipt() returns trigger language plpgsql set search_path = '' as $$
declare
  purchase text := case when tg_op = 'DELETE' then old.charge_id else new.charge_id end;
  job uuid := case when tg_op = 'DELETE' then null else new.bid_id end;
  overhead boolean := tg_op <> 'DELETE' and job is null;
begin
  update public.receipts r set bid_id = job, is_overhead = overhead,
    category = case when overhead then 'other' else coalesce((select c.job_cost from public.quickbooks_categories c where c.name = r.quickbooks_category), r.category) end
  where r.quickbooks_charge_id = purchase
    -- Undoing the job leaves a receipt that came from the Receipts page where it was. One added to the purchase waits with it.
    and (tg_op <> 'DELETE' or r.file_path like 'purchases/%');
  return null;
end $$;
revoke all on function private.move_purchase_receipt() from public;
create trigger purchase_receipt_follows after insert or update of bid_id or delete on public.charge_jobs
  for each row execute function private.move_purchase_receipt();
