-- How you wore it: notes on a photo of you ("the waist sat at my hips", "the hem pooled on the
-- shoe"), about particular pieces. Kept as your observations from wearing, never as measurements.
alter table public.observations add column asset_id uuid;
alter table public.observations add constraint observations_asset_fk foreign key (owner_id, asset_id) references public.assets (owner_id, id);
alter table public.observations add column about text check (about in ('waist', 'rise', 'length', 'hem', 'shoulder', 'sleeve', 'chest', 'drape', 'layering', 'comfort', 'other'));
