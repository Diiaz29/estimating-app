-- What a card charge was for. The form asks for it every time; charges entered before this have none.
-- The receipt for the charge starts from it.
-- Job costs use the receipt categories; overhead uses the shop's own list, so a charge has one or the other.
alter table public.card_charges
  add column category text check (category in ('materials', 'delivery', 'travel', 'subs', 'other')),
  add column overhead_category text check (length(overhead_category) between 1 and 200),
  add constraint card_charges_one_category check (category is null or overhead_category is null);
