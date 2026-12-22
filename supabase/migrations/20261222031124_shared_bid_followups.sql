-- Team contact history is separate from proposal snapshots and review state.
create table public.bid_followups (
  id uuid primary key,
  bid_id uuid not null references public.bids(id) on delete cascade,
  kind text not null check (kind in ('sent','call','email','note','schedule')),
  note text check (length(note) <= 2000),
  next_on date check (isfinite(next_on)),
  revision_number integer check (revision_number > 0),
  created_at timestamptz not null,
  created_by uuid not null,
  check ((kind = 'sent') = (revision_number is not null)),
  check (kind not in ('call','email','note') or note is not null),
  check (kind <> 'schedule' or next_on is not null)
);
create index bid_followups_history on public.bid_followups (bid_id, created_at desc);
alter table public.bid_followups enable row level security;
revoke all on public.bid_followups from public, anon, authenticated;
grant select on public.bid_followups to authenticated;
create policy "Bid team reads shared follow-ups" on public.bid_followups
  for select to authenticated using ((select public.role_of()) in ('admin','estimator','office'));

-- Only this private function can add entries. Callers cannot supply the
-- author, revision number or timestamp or write to the history table directly.
create function private.record_bid_followup(
  p_id uuid, p_bid_id uuid, p_kind text, p_note text, p_next_on date,
  p_revision_id uuid, p_expected_sent_at timestamptz
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text := public.role_of();
  project public.bids;
  entry public.bid_followups;
  revision_no integer;
  recorded_at timestamptz;
  message text := nullif(btrim(p_note, E' \t\n\r'), '');
begin
  if actor is null or actor_role is null or actor_role not in ('admin','estimator','office')
      or (p_kind = 'sent' and actor_role = 'office') then
    raise exception 'You cannot record this follow-up.' using errcode = '42501';
  end if;
  if p_id is null or p_bid_id is null or p_kind is null or p_kind not in ('sent','call','email','note','schedule') then
    raise exception 'A valid bid, follow-up type and request ID are required.';
  end if;
  if length(p_note) > 2000 then raise exception 'Keep the note within 2,000 characters.'; end if;
  if p_kind in ('call','email','note') and message is null then raise exception 'Enter a note.'; end if;
  if p_kind = 'schedule' and p_next_on is null then raise exception 'Choose a follow-up date.'; end if;
  if p_kind <> 'sent' and p_revision_id is not null then raise exception 'Only a sent proposal takes a revision.'; end if;

  -- Use the signing workflow's lock order. Serialize calls before reading the
  -- sent cycle so an older browser cannot reschedule a newer proposal.
  perform pg_advisory_xact_lock(hashtextextended(p_bid_id::text, 0));
  select * into project from public.bids where id = p_bid_id for update;
  if not found or project.status not in ('received','working','sent')
      or project.completed_at is not null or exists (select 1 from public.bid_archives where bid_id = p_bid_id) then
    raise exception 'Choose an open, unarchived bid.';
  end if;
  if p_kind <> 'sent' and project.status <> 'sent' then raise exception 'Only sent proposals can be followed up.'; end if;

  -- A retry after a lost response has the old expected timestamp for a send.
  -- Match the author, content and cycle before returning the original result.
  select * into entry from public.bid_followups where id = p_id;
  if found then
    if entry.created_by <> actor or entry.bid_id <> p_bid_id or entry.kind <> p_kind
        or entry.note is distinct from message or entry.next_on is distinct from p_next_on
        or project.status <> 'sent'
        or (p_kind = 'sent' and (entry.created_at is distinct from project.sent_at or not exists (
          select 1 from public.revisions where id = p_revision_id and bid_id = p_bid_id and rev_number = entry.revision_number
        )))
        or (p_kind <> 'sent' and (project.sent_at is distinct from p_expected_sent_at or entry.created_at < project.sent_at)) then
      raise exception 'This request is no longer current. Refresh the bid.';
    end if;
    return jsonb_build_object('entry',entry,'sent_at',project.sent_at);
  end if;
  if project.sent_at is distinct from p_expected_sent_at then
    raise exception 'The proposal changed. Refresh the bid before recording a follow-up.' using errcode = '40001';
  end if;
  -- Keep successive events ordered even when they share a transaction or
  -- millisecond. A new send begins a new cycle at exactly its own timestamp.
  select greatest(date_trunc('milliseconds',clock_timestamp()),
                  date_trunc('milliseconds',max(created_at)) + interval '1 millisecond')
    into recorded_at from public.bid_followups where bid_id = p_bid_id;
  if p_kind = 'sent' then
    select v.rev_number into revision_no
      from public.bid_reviews r join public.revisions v on v.id = r.revision_id and v.bid_id = r.bid_id
      where r.bid_id = p_bid_id and r.stage = 'signed' and v.id = p_revision_id and v.rev_number > 0
      for share of r, v;
    if not found then raise exception 'Select the current signed proposal revision.'; end if;
    update public.bids set status = 'sent', sent_at = recorded_at where id = p_bid_id
      returning sent_at into project.sent_at;
  elsif project.sent_at > recorded_at then
    raise exception 'The sent date is in the future. Check the proposal date and try again.';
  end if;

  insert into public.bid_followups (id,bid_id,kind,note,next_on,revision_number,created_at,created_by)
    values (p_id,p_bid_id,p_kind,message,p_next_on,revision_no,recorded_at,actor) returning * into entry;
  return jsonb_build_object('entry',entry,'sent_at',project.sent_at);
end;
$$;

create function public.record_bid_followup(
  p_id uuid, p_bid_id uuid, p_kind text, p_note text, p_next_on date,
  p_revision_id uuid, p_expected_sent_at timestamptz
) returns jsonb language sql security invoker set search_path = '' as $$
  select private.record_bid_followup($1,$2,$3,$4,$5,$6,$7)
$$;
revoke all on function private.record_bid_followup(uuid,uuid,text,text,date,uuid,timestamptz) from public, anon, authenticated;
revoke all on function public.record_bid_followup(uuid,uuid,text,text,date,uuid,timestamptz) from public, anon, authenticated;
grant execute on function private.record_bid_followup(uuid,uuid,text,text,date,uuid,timestamptz) to authenticated;
grant execute on function public.record_bid_followup(uuid,uuid,text,text,date,uuid,timestamptz) to authenticated;
