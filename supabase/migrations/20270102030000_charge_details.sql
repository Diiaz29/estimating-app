-- A purchase's category and note can be corrected in SpotOn before it is sent to QuickBooks. Null keeps what QuickBooks has.
alter table public.charge_jobs
  add column category_id text references public.quickbooks_categories(quickbooks_id) on delete set null,
  add column note text check (length(note) between 1 and 1000);
create index charge_jobs_category_id_idx on public.charge_jobs(category_id);

-- The record of each send also keeps what was changed and what it was before, so it can be put back by hand.
alter table public.quickbooks_job_sends
  add column category_id text, add column category_was text,
  add column note text, add column note_was text;
