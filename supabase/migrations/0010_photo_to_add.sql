-- "I have a photo of me in this to add": a mark the owner sets on a piece, cleared once a photo
-- of them in it (on me or an outfit) is added.
alter table public.garments add column photo_to_add boolean not null default false;
