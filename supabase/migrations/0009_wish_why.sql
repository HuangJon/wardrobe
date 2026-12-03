-- For wishlist pieces: what it would replace or add ("replaces TR-04", "fills a gap in black outer
-- layers"), so each wish can be judged on whether it earns its place.
alter table public.garments add column wish_why text check (char_length(wish_why) <= 200);
