-- FORM phases 1C, 2A and 2B: the wear log, outfits, studies and what assistants send back.
-- Same rules as before: every row belongs to its owner, links carry the owner so they can never
-- cross to someone else's rows, nothing is deleted (rows are marked deleted), and all writes go
-- through apply_writes. Human-readable IDs (LOOK-001, ST-20261202-01, HO-20261202-01) are
-- permanent like catalogue IDs.

-- ---------- Outfits (the lookbook) ----------

create table public.outfits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  look_id text not null check (look_id ~ '^LOOK-[0-9]{3,5}$'),
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'concept' check (status in ('concept', 'to_try', 'real')),
  occasion text check (char_length(occasion) <= 60),
  season text check (char_length(season) <= 20),
  notes text check (char_length(notes) <= 2000),
  handoff_id uuid,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, look_id),
  unique (owner_id, id)
);

create table public.outfit_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  outfit_id uuid not null,
  garment_id uuid,
  aspirational text check (char_length(aspirational) between 1 and 120),
  role text not null check (role in ('headwear', 'base', 'mid', 'outer', 'trousers', 'footwear', 'accessory', 'bag')),
  layer_order integer not null default 0 check (layer_order between 0 and 20),
  styling text check (char_length(styling) <= 60),
  simulated_length_mm integer check (simulated_length_mm between 1 and 5000),
  simulated_method text check (simulated_method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'other')),
  note text check (char_length(note) <= 200),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, outfit_id) references public.outfits (owner_id, id),
  foreign key (owner_id, garment_id) references public.garments (owner_id, id),
  -- A real piece from the catalogue, or a clearly labelled piece you don't own ("NEW: …"), never both.
  check (num_nonnulls(garment_id, aspirational) = 1)
);

-- ---------- The wear log ----------

create table public.wear_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  worn_on date not null,
  outfit_id uuid,
  asset_id uuid,
  tag_state text not null default 'to_tag' check (tag_state in ('tagged', 'to_tag')),
  note text check (char_length(note) <= 200),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, outfit_id) references public.outfits (owner_id, id),
  foreign key (owner_id, asset_id) references public.assets (owner_id, id),
  unique (owner_id, id)
);

create table public.wear_event_garments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  wear_event_id uuid not null,
  garment_id uuid not null,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, wear_event_id) references public.wear_events (owner_id, id),
  foreign key (owner_id, garment_id) references public.garments (owner_id, id),
  unique (owner_id, wear_event_id, garment_id)
);

-- ---------- Studies ----------

create table public.studies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  study_code text not null check (study_code ~ '^ST-[0-9]{8}-[0-9]{2}$'),
  type text not null check (type in ('A', 'B', 'C')),
  mode text not null default 'focused' check (mode in ('focused', 'overview')),
  question text check (char_length(question) <= 500),
  variable text check (char_length(variable) <= 200),
  snapshot jsonb not null,
  brief text not null check (char_length(brief) <= 200000),
  reference_confidence text check (reference_confidence in ('high', 'moderate', 'low', 'exploratory')),
  conclusion text check (char_length(conclusion) <= 4000),
  status text not null default 'open' check (status in ('open', 'closed')),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, study_code),
  unique (owner_id, id)
);

create table public.study_references (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  study_id uuid not null,
  asset_id uuid not null,
  viewing_sha256 text check (viewing_sha256 ~ '^[0-9a-f]{64}$'),
  sent_as text not null check (sent_as in ('individual', 'sheet')),
  sheet_name text check (char_length(sheet_name) <= 120),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, study_id) references public.studies (owner_id, id),
  foreign key (owner_id, asset_id) references public.assets (owner_id, id)
);

create table public.handoffs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  handoff_code text not null check (handoff_code ~ '^HO-[0-9]{8}-[0-9]{2}$'),
  study_id uuid,
  author text not null check (author in ('chatgpt', 'claude', 'me')),
  schema_version integer not null check (schema_version between 1 and 99),
  raw jsonb not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, study_id) references public.studies (owner_id, id),
  unique (owner_id, handoff_code),
  unique (owner_id, content_sha256),
  unique (owner_id, id)
);

-- An outfit idea remembers which reply it came from.
alter table public.outfits add constraint outfits_handoff_fk foreign key (owner_id, handoff_id) references public.handoffs (owner_id, id);

create table public.study_variants (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  study_id uuid not null,
  client_id text not null check (char_length(client_id) between 1 and 60),
  label text not null check (char_length(label) between 1 and 40),
  outfit_id uuid,
  user_rank integer check (user_rank between 1 and 99),
  user_comment text check (char_length(user_comment) <= 2000),
  limitations text check (char_length(limitations) <= 2000),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, study_id) references public.studies (owner_id, id),
  foreign key (owner_id, outfit_id) references public.outfits (owner_id, id),
  unique (owner_id, study_id, client_id),
  unique (owner_id, id)
);

create table public.observations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  handoff_id uuid,
  study_id uuid,
  author text not null check (author in ('chatgpt', 'claude', 'me')),
  attributed_to text not null default 'assistant' check (attributed_to in ('user', 'assistant')),
  text text not null check (char_length(text) between 1 and 2000),
  evidence_type text not null check (evidence_type in ('user_confirmed', 'physical_measurement', 'physical_fitting', 'published_spec', 'assistant_unverified', 'concept_visualisation', 'hypothesis', 'aspirational', 'pending_alteration')),
  garment_refs text[] check (cardinality(garment_refs) <= 40),
  -- Imported claims, even "user confirmed" ones, stay unreviewed until the owner endorses them.
  review_state text not null default 'unreviewed' check (review_state in ('unreviewed', 'endorsed', 'rejected')),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, handoff_id) references public.handoffs (owner_id, id),
  foreign key (owner_id, study_id) references public.studies (owner_id, id)
);

-- Suggested changes from a handoff. Until the proposal inbox exists they are a to-do list:
-- the owner applies them through the normal edit screens and ticks them off. Nothing here
-- ever changes a garment by itself.
create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  handoff_id uuid not null,
  study_id uuid,
  target text not null check (char_length(target) between 1 and 20),
  operation text not null check (char_length(operation) between 1 and 60),
  value jsonb,
  evidence text check (char_length(evidence) <= 500),
  idempotency_key text not null check (char_length(idempotency_key) between 1 and 120),
  state text not null default 'open' check (state in ('open', 'applied', 'dismissed')),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, handoff_id) references public.handoffs (owner_id, id),
  foreign key (owner_id, study_id) references public.studies (owner_id, id),
  unique (owner_id, idempotency_key)
);

-- Three separate judgements: how it looks, how faithful a render was, how it really fits.
-- Untested stays empty; one never stands in for another.
create table public.evaluations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  outfit_id uuid,
  variant_id uuid,
  aesthetic integer check (aesthetic between 1 and 10),
  render_fidelity integer check (render_fidelity between 1 and 10),
  physical_fit integer check (physical_fit between 1 and 10),
  note text check (char_length(note) <= 500),
  rated_on date,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, outfit_id) references public.outfits (owner_id, id),
  foreign key (owner_id, variant_id) references public.study_variants (owner_id, id),
  check (num_nonnulls(outfit_id, variant_id) = 1)
);

-- Photos linked to things other than garments. Exactly one target per row, each a real,
-- owner-checked foreign key.
create table public.asset_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  asset_id uuid not null,
  outfit_id uuid,
  variant_id uuid,
  wear_event_id uuid,
  study_id uuid,
  role text check (char_length(role) <= 40),
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (owner_id, asset_id) references public.assets (owner_id, id),
  foreign key (owner_id, outfit_id) references public.outfits (owner_id, id),
  foreign key (owner_id, variant_id) references public.study_variants (owner_id, id),
  foreign key (owner_id, wear_event_id) references public.wear_events (owner_id, id),
  foreign key (owner_id, study_id) references public.studies (owner_id, id),
  check (num_nonnulls(outfit_id, variant_id, wear_event_id, study_id) = 1)
);

create index on public.outfit_items (owner_id, outfit_id);
create index on public.wear_events (owner_id, worn_on);
create index on public.wear_event_garments (owner_id, garment_id);
create index on public.study_references (owner_id, study_id);
create index on public.asset_links (owner_id, asset_id);

-- ---------- Bookkeeping, permanence and owner rules (as in 0001) ----------

-- A study's snapshot and brief are what was sent; they never change afterwards.
create function public.keep_study_snapshot() returns trigger language plpgsql set search_path = '' as $$
begin
  new.study_code := old.study_code;
  new.snapshot := old.snapshot;
  new.brief := old.brief;
  return new;
end $$;
create function public.keep_codes() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'outfits' then new.look_id := old.look_id; end if;
  if tg_table_name = 'handoffs' then new.handoff_code := old.handoff_code; new.raw := old.raw; new.content_sha256 := old.content_sha256; end if;
  return new;
end $$;
create trigger keep_study_snapshot before update on public.studies for each row execute function public.keep_study_snapshot();
create trigger keep_codes before update on public.outfits for each row execute function public.keep_codes();
create trigger keep_codes before update on public.handoffs for each row execute function public.keep_codes();

do $$
declare t text;
begin
  foreach t in array array['outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'studies', 'study_references', 'handoffs', 'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links'] loop
    execute format('create trigger stamp_insert before insert on public.%I for each row execute function public.stamp_insert()', t);
    execute format('create trigger stamp_update before update on public.%I for each row execute function public.stamp_update()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('create policy owner_read on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t);
    execute format('create policy owner_add on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t);
    execute format('create policy owner_change on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
  end loop;
end $$;

-- ---------- apply_writes, now covering every table ----------

create or replace function public.apply_writes(writes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  -- Parents before children, so links in the same set find their rows.
  allowed constant text[] := array['garments', 'assets', 'measurements', 'alterations', 'garment_assets',
    'outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'studies', 'study_references', 'handoffs',
    'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links'];
  protected constant text[] := array['id', 'owner_id', 'revision', 'created_at', 'updated_at', 'catalogue_id', 'category', 'garment_id', 'asset_id'];
  t text; rows jsonb; r jsonb; u jsonb; cols text; n integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  for t in select jsonb_object_keys(coalesce(writes -> 'insert', '{}'::jsonb)) loop
    if not t = any (allowed) then raise exception 'unknown table %', t using errcode = '22023'; end if;
  end loop;
  foreach t in array allowed loop
    rows := writes -> 'insert' -> t;
    continue when rows is null or jsonb_array_length(rows) = 0;
    -- Row by row, naming only the fields each row gives, so the rest take their defaults.
    for r in select * from jsonb_array_elements(rows) loop
      select string_agg(quote_ident(a.attname), ', ') into cols
        from pg_catalog.pg_attribute a
       where a.attrelid = format('public.%I', t)::regclass and a.attnum > 0 and not a.attisdropped
         and a.attname not in ('owner_id', 'revision', 'created_at', 'updated_at')
         and a.attname in (select jsonb_object_keys(r));
      continue when cols is null;
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', t, cols, cols, t) using r;
    end loop;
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
