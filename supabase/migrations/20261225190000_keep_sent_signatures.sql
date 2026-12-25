-- A signed proposal that went to the customer keeps its signature.
-- bid_reviews holds one review per bid, and any later estimate change (a change
-- order, a library price) clears its signature so new prices need a new review.
-- That stays. This keeps a copy of the signature with the locked revision it was
-- made on, so the version the customer has always prints signed.
create table public.proposal_signatures (
  revision_id uuid primary key references public.revisions(id) on delete cascade,
  bid_id uuid not null references public.bids(id) on delete cascade,
  signed_by uuid references public.profiles(id) on delete set null,
  signed_at timestamptz not null,
  signature_data text not null,
  signer_name text,
  signer_title text
);
create index proposal_signatures_bid on public.proposal_signatures(bid_id);
alter table public.proposal_signatures enable row level security;
revoke all on public.proposal_signatures from anon, authenticated;
grant select on public.proposal_signatures to authenticated;
-- Same readers as bid_reviews. Only the trigger below writes.
create policy "editors read proposal signatures" on public.proposal_signatures for select to authenticated using ((select public.can_edit()));

create function private.keep_sent_signature() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.proposal_signatures(revision_id,bid_id,signed_by,signed_at,signature_data,signer_name,signer_title)
  select r.id,r.bid_id,old.signed_by,old.signed_at,old.signature_data,old.signer_name,old.signer_title
  from public.revisions r join public.bids b on b.id=r.bid_id
  -- Gone when the revision itself is being deleted.
  where r.id=old.revision_id and r.rev_number is not null and (
    b.status='won' or b.sent_at>=old.signed_at
    or exists(select 1 from public.bid_followups f where f.bid_id=r.bid_id and f.kind='sent' and f.revision_number=r.rev_number and f.created_at>=old.signed_at))
  on conflict(revision_id) do update set signed_by=excluded.signed_by,signed_at=excluded.signed_at,
    signature_data=excluded.signature_data,signer_name=excluded.signer_name,signer_title=excluded.signer_title;
  return null;
end; $$;
revoke all on function private.keep_sent_signature() from public, anon, authenticated;
create trigger keep_sent_signature after update on public.bid_reviews for each row
  when (old.stage='signed' and old.signature_data is not null and old.signed_at is not null
    and (new.signature_data is distinct from old.signature_data or new.revision_id is distinct from old.revision_id))
  execute function private.keep_sent_signature();
