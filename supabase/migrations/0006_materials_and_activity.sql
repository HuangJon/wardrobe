-- What a piece is made of, photos of the exact item on a model, the body editing canvas, and a record of changes made through the connector (Claude), each with
-- what it takes to undo it.

alter table public.garments add column materials text check (char_length(materials) <= 500);

-- Photo roles from the evidence standard: the exact item worn by a model (silhouette and drape, never
-- personal fit), with who wore what; and which body photo is the editing canvas (BODY-01).
alter table public.assets drop constraint if exists assets_type_check;
alter table public.assets add constraint assets_type_check check (type in ('product', 'retailer', 'model', 'fit', 'flat_lay', 'outfit', 'body', 'inspiration', 'render'));
alter table public.assets add column model_height_mm integer check (model_height_mm between 1000 and 2500);
alter table public.assets add column size_shown text check (char_length(size_shown) <= 30);
alter table public.assets add column match text check (match in ('exact', 'other_size', 'other_colour', 'other_season'));
alter table public.assets add column canvas boolean not null default false;

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  actor text not null check (actor in ('connector', 'app')),
  tool text not null check (char_length(tool) between 1 and 60),
  summary text not null check (char_length(summary) between 1 and 400),
  undo jsonb not null default '{}'::jsonb check (jsonb_typeof(undo) = 'object' and pg_column_size(undo) <= 200000),
  undone boolean not null default false,
  deleted boolean not null default false,
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, id)
);
create index on public.activity (owner_id, created_at desc);

-- What was done stays as it was; only "undone" can change.
create function public.keep_activity() returns trigger language plpgsql set search_path = '' as $$
begin
  new.actor := old.actor; new.tool := old.tool; new.summary := old.summary; new.undo := old.undo;
  return new;
end $$;
create trigger keep_activity before update on public.activity for each row execute function public.keep_activity();

create trigger stamp_insert before insert on public.activity for each row execute function public.stamp_insert();
create trigger stamp_update before update on public.activity for each row execute function public.stamp_update();
alter table public.activity enable row level security;
revoke all on public.activity from anon, authenticated;
grant select, insert, update on public.activity to authenticated;
create policy owner_read on public.activity for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_add on public.activity for insert to authenticated with check (owner_id = (select auth.uid()));
create policy owner_change on public.activity for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create or replace function public.apply_writes(writes jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  -- Parents before children, so links in the same set find their rows.
  allowed constant text[] := array['garments', 'assets', 'measurements', 'alterations', 'garment_assets',
    'outfits', 'outfit_items', 'wear_events', 'wear_event_garments', 'studies', 'study_references', 'handoffs',
    'study_variants', 'observations', 'suggestions', 'evaluations', 'asset_links', 'activity'];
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
