-- What a piece cost beyond its price: shipping, duties and other fees (in cents). The price stays
-- the item's own price; the app adds these up for the total.
alter table public.garments add column shipping_cents integer check (shipping_cents between 0 and 10000000);
alter table public.garments add column duties_cents integer check (duties_cents between 0 and 10000000);
alter table public.garments add column other_costs_cents integer check (other_costs_cents between 0 and 10000000);
