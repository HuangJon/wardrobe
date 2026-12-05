-- Looks: a chosen cover photo, and "a variation of" another look (one clothing piece or the shoes
-- different). Photos: where a piece sits on a photo (0–1000 across and down), for the tags you tap.
alter table public.outfits add column cover_asset_id uuid;
alter table public.outfits add column variant_of uuid;
alter table public.outfits add constraint outfits_cover_fk foreign key (owner_id, cover_asset_id) references public.assets (owner_id, id);
alter table public.outfits add constraint outfits_variant_fk foreign key (owner_id, variant_of) references public.outfits (owner_id, id);
alter table public.outfits add constraint outfits_not_own_variant check (variant_of is null or variant_of <> id);

alter table public.garment_assets add column tag_x smallint check (tag_x between 0 and 1000);
alter table public.garment_assets add column tag_y smallint check (tag_y between 0 and 1000);
alter table public.garment_assets add constraint garment_assets_tag_both check ((tag_x is null) = (tag_y is null));
