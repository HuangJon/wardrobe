-- Vibe tags on pieces and looks, and where a piece came from (the shop, and its product code).
create or replace function public.tags_ok(t text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(cardinality(t), 0) <= 20
     and coalesce((select bool_and(char_length(x) between 1 and 30 and x = lower(btrim(x))) from unnest(t) as x), true)
$$;

alter table public.garments add column tags text[] not null default '{}';
alter table public.garments add column product_code text check (char_length(product_code) <= 120);
alter table public.garments add column bought_from text check (char_length(bought_from) <= 120);
alter table public.garments add constraint garments_tags_ok check (public.tags_ok(tags));

alter table public.outfits add column tags text[] not null default '{}';
alter table public.outfits add constraint outfits_tags_ok check (public.tags_ok(tags));
