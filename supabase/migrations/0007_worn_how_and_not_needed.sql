-- How a garment was worn or set up when a measurement was taken, so readings taken differently are
-- never mixed up: empty = as it is now; the others are kept beside it, never compared with it.
alter table public.measurements add column config text check (config in ('relaxed', 'cinched', 'before_alteration', 'planned'));

-- Jobs that don't apply to a piece (e.g. no photo of it worn), so it stops coming back in lists.
alter table public.garments add column not_needed text[] not null default '{}';
alter table public.garments add constraint garments_not_needed_ok check (not_needed <@ array['measure', 'photo', 'facts']::text[]);
