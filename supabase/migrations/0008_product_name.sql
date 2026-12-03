-- The official product name, exactly as the brand or shop lists it ("LINEN/COTTON HERRINGBONE ZIGZAG
-- CUT-OUT PANTS"), kept beside the short name you use in lists.
alter table public.garments add column product_name text check (char_length(product_name) <= 300);
