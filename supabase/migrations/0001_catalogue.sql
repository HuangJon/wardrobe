-- FORM phase 1A: the catalogue. Every table belongs to one owner and only that owner can see or
-- change its rows (row level security). Links between rows carry the owner too, so a row can
-- never point at someone else's row. Nothing is ever deleted: rows are marked deleted instead,
-- so Undo works and catalogue IDs are never reused. All writes from the app go through
-- apply_writes, which applies a change set whole or not at all and refuses stale revisions.

-- ---------- Tables ----------

create table public.garments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  catalogue_id text not null check (catalogue_id ~ '^(CT|TL|JK|TX|TE|KN|SW|SH|TR|DN|CG|SO|FW|BG|BT|JW|HW)-[0-9]{2,4}$'),
  category text not null check (category = left(catalogue_id, 2)),
  name text not null check (char_length(name) between 1 and 80),
  brand text check (char_length(brand) <= 60),
  size_label text check (char_length(size_label) <= 20),
  colour text check (char_length(colour) <= 40),
  status text not null default 'owned' check (status in ('owned', 'arriving', 'wishlist', 'to_sell', 'sold', 'donated', 'archived')),
  qty integer not null default 1 check (qty between 1 and 99),
  price_cents integer check (price_cents between 0 and 100000000),
  year integer check (year between 1900 and 2100),
  season text check (char_length(season) <= 20),
  product_url text check (char_length(product_url) <= 400 and product_url ~* '^https?://'),
  notes text check (char_length(notes) <= 2000),
  raw_measurements_text text check (char_length(raw_measurements_text) <= 2000),
  verification text check (char_length(verification) <= 120),
  measurement_source text check (char_length(measurement_source) <= 120),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, catalogue_id),
  unique (owner_id, id)
);

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  garment_id uuid not null,
  dimension text not null check (dimension in ('shoulder', 'chest_flat', 'length', 'sleeve', 'hem_width', 'waist', 'rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'insole_length', 'outsole_width', 'width', 'height', 'depth', 'strap_drop')),
  value_mm integer not null check (value_mm between 1 and 5000),
  original_value numeric(8, 2) check (original_value > 0),
  original_unit text check (original_unit in ('in', 'cm', 'mm')),
  method text check (method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'other')),
  evidence text not null check (evidence in ('listed', 'physical')),
  source text check (char_length(source) <= 120),
  measured_on date,
  note text check (char_length(note) <= 120),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, garment_id) references public.garments (owner_id, id)
);

create table public.alterations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  garment_id uuid not null,
  description text not null check (char_length(description) between 1 and 200),
  dimension text check (dimension in ('shoulder', 'chest_flat', 'length', 'sleeve', 'hem_width', 'waist', 'rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'insole_length', 'outsole_width', 'width', 'height', 'depth', 'strap_drop')),
  original_mm integer check (original_mm between 1 and 5000),
  target_mm integer check (target_mm between 1 and 5000),
  final_mm integer check (final_mm between 1 and 5000),
  method text check (method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'other')),
  status text not null default 'proposed' check (status in ('proposed', 'scheduled', 'done', 'validated')),
  cost_cents integer check (cost_cents between 0 and 10000000),
  done_by text check (char_length(done_by) <= 120),
  done_on date,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, garment_id) references public.garments (owner_id, id),
  check (target_mm is null or (dimension is not null and method is not null))
);

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  ref_id text check (ref_id ~ '^REF-[0-9]{4,6}$'),
  type text not null check (type in ('product', 'retailer', 'fit', 'flat_lay', 'outfit', 'body', 'inspiration', 'render')),
  ingestion_state text not null default 'placeholder' check (ingestion_state in ('placeholder', 'pending', 'uploading', 'ready', 'failed')),
  object_key text check (char_length(object_key) <= 300),
  thumb_key text check (char_length(thumb_key) <= 300),
  source text check (char_length(source) <= 120),
  source_url text check (char_length(source_url) <= 400),
  captured_on date,
  notes text check (char_length(notes) <= 2000),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, ref_id),
  unique (owner_id, id)
);

create table public.garment_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  garment_id uuid not null,
  asset_id uuid not null,
  view text check (view in ('front', 'side', 'three_quarter', 'back', 'detail', 'label', 'fit')),
  confirmed boolean not null default true,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, garment_id) references public.garments (owner_id, id),
  foreign key (owner_id, asset_id) references public.assets (owner_id, id),
  unique (owner_id, garment_id, asset_id)
);

create index on public.measurements (owner_id, garment_id);
create index on public.alterations (owner_id, garment_id);
create index on public.garment_assets (owner_id, asset_id);

-- ---------- Bookkeeping the app can't fake ----------

-- On insert: the row belongs to whoever is signed in, starts at revision 1, is stamped now.
create function public.stamp_insert() returns trigger language plpgsql set search_path = '' as $$
begin
  new.owner_id := auth.uid();
  new.revision := 1;
  new.created_at := now();
  new.updated_at := now();
  new.deleted := coalesce(new.deleted, false);
  return new;
end $$;

-- On update: the revision goes up by one; owner, id and creation time never change.
create function public.stamp_update() returns trigger language plpgsql set search_path = '' as $$
begin
  new.id := old.id;
  new.owner_id := old.owner_id;
  new.created_at := old.created_at;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end $$;

-- Catalogue IDs are permanent, and links never move to other rows.
create function public.keep_garment_id() returns trigger language plpgsql set search_path = '' as $$
begin
  new.catalogue_id := old.catalogue_id;
  new.category := old.category;
  return new;
end $$;
create function public.keep_parent() returns trigger language plpgsql set search_path = '' as $$
begin
  new.garment_id := old.garment_id;
  return new;
end $$;
create function public.keep_link() returns trigger language plpgsql set search_path = '' as $$
begin
  new.garment_id := old.garment_id;
  new.asset_id := old.asset_id;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['garments', 'measurements', 'alterations', 'assets', 'garment_assets'] loop
    execute format('create trigger stamp_insert before insert on public.%I for each row execute function public.stamp_insert()', t);
    execute format('create trigger stamp_update before update on public.%I for each row execute function public.stamp_update()', t);
  end loop;
end $$;
create trigger keep_garment_id before update on public.garments for each row execute function public.keep_garment_id();
create trigger keep_parent before update on public.measurements for each row execute function public.keep_parent();
create trigger keep_parent before update on public.alterations for each row execute function public.keep_parent();
create trigger keep_link before update on public.garment_assets for each row execute function public.keep_link();

-- ---------- Who may do what ----------

alter table public.garments enable row level security;
alter table public.measurements enable row level security;
alter table public.alterations enable row level security;
alter table public.assets enable row level security;
alter table public.garment_assets enable row level security;

do $$
declare t text;
begin
  foreach t in array array['garments', 'measurements', 'alterations', 'assets', 'garment_assets'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    -- Signed-in owners read, add and change their own rows. Nobody deletes: rows are marked deleted.
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('create policy owner_add on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
    execute format('create policy owner_change on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
  end loop;
end $$;

-- ---------- One change set, all or nothing ----------

-- writes = { "insert": { "<table>": [rows] }, "update": [{ "table", "id", "revision", "fields" }] }
-- Runs as the caller (security invoker), so every row still passes the owner rules above.
-- A stale revision (or a row the caller can't see) refuses the whole set with "conflict".
create function public.apply_writes(writes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  allowed constant text[] := array['garments', 'assets', 'measurements', 'alterations', 'garment_assets'];
  protected constant text[] := array['id', 'owner_id', 'revision', 'created_at', 'updated_at', 'catalogue_id', 'category', 'garment_id', 'asset_id'];
  t text; rows jsonb; u jsonb; cols text; n integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  for t in select jsonb_object_keys(coalesce(writes -> 'insert', '{}'::jsonb)) loop
    if not t = any (allowed) then raise exception 'unknown table %', t using errcode = '22023'; end if;
  end loop;
  -- Parents before children, so links in the same set find their rows.
  foreach t in array allowed loop
    rows := writes -> 'insert' -> t;
    continue when rows is null or jsonb_array_length(rows) = 0;
    select string_agg(quote_ident(a.attname), ', ') into cols
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped
       and a.attname not in ('owner_id', 'revision', 'created_at', 'updated_at')
       and a.attname in (select jsonb_object_keys(r) from jsonb_array_elements(rows) r);
    execute format('insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1)', t, cols, cols, t) using rows;
  end loop;
  for u in select * from jsonb_array_elements(coalesce(writes -> 'update', '[]'::jsonb)) loop
    t := u ->> 'table';
    if not t = any (allowed) then raise exception 'unknown table %', t using errcode = '22023'; end if;
    select string_agg(quote_ident(a.attname), ', ') into cols
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped
       and not a.attname = any (protected)
       and a.attname in (select jsonb_object_keys(u -> 'fields'));
    continue when cols is null;
    execute format('update public.%I set (%s) = (select %s from jsonb_populate_record(null::public.%I, $1)) where id = $2 and revision = $3', t, cols, cols, t)
      using u -> 'fields', (u ->> 'id')::uuid, (u ->> 'revision')::integer;
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'conflict: % % changed since it was read', t, u ->> 'id' using errcode = 'P0001';
    end if;
  end loop;
end $$;

revoke all on function public.apply_writes(jsonb) from public, anon;
grant execute on function public.apply_writes(jsonb) to authenticated;
