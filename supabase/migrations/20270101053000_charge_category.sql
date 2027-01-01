-- What a card charge was for, when the office already knows. The receipt for it starts from this.
-- Job costs use the receipt categories; overhead uses the shop's own list, so a charge has one or the other.
alter table public.card_charges
  add column category text check (category in ('materials', 'delivery', 'travel', 'subs', 'other')),
  add column overhead_category text check (length(overhead_category) between 1 and 200),
  add constraint card_charges_one_category check (category is null or overhead_category is null);
