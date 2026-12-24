-- The office role files, edits and deletes receipts, for anyone on the team.
create policy "office receipts write" on public.receipts
  for all to authenticated
  using ((select public.role_of()) = 'office') with check ((select public.role_of()) = 'office');
create policy "office receipt files write" on storage.objects
  for insert to authenticated with check (bucket_id = 'receipts' and (select public.role_of()) = 'office');
create policy "office receipt files delete" on storage.objects
  for delete to authenticated using (bucket_id = 'receipts' and (select public.role_of()) = 'office');

-- Who the receipt is for. uploaded_by still says who filed it; empty means the same person.
alter table public.receipts add column purchased_by uuid references public.profiles (id) on delete set null;
create index receipts_purchased_by_idx on public.receipts (purchased_by);
