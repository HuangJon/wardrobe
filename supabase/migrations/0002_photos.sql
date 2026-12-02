-- FORM phase 1B: photos. Each photo is stored once in a private bucket, in a folder named after
-- its owner; only that owner can read or add files there. Photo records gain the facts needed
-- to spot duplicates, check backups and count storage.

alter table public.assets add column original_filename text check (char_length(original_filename) <= 200);
alter table public.assets add column original_sha256 text check (original_sha256 ~ '^[0-9a-f]{64}$');
alter table public.assets add column viewing_sha256 text check (viewing_sha256 ~ '^[0-9a-f]{64}$');
alter table public.assets add column thumb_sha256 text check (thumb_sha256 ~ '^[0-9a-f]{64}$');
alter table public.assets add column mime text check (mime in ('image/jpeg'));
alter table public.assets add column viewing_bytes integer check (viewing_bytes between 1 and 3145728);
alter table public.assets add column thumb_bytes integer check (thumb_bytes between 1 and 3145728);
alter table public.assets add column width integer check (width between 1 and 10000);
alter table public.assets add column height integer check (height between 1 and 10000);
alter table public.assets add column backup_status text not null default 'not_backed_up' check (backup_status in ('not_backed_up', 'in_archive_export', 'verified'));
-- A stored file lives in its owner's folder, under its own record's id.
alter table public.assets add constraint assets_keys_in_own_folder check (
  (object_key is null or object_key = owner_id::text || '/' || id::text || '.jpg')
  and (thumb_key is null or thumb_key = owner_id::text || '/' || id::text || '-thumb.jpg'));
alter table public.assets add constraint assets_ready_has_file check (ingestion_state <> 'ready' or (object_key is not null and thumb_key is not null));
create index on public.assets (owner_id, original_sha256);

-- The private bucket: JPEGs only, up to 3 MB each (the app sends about 150–450 KB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];

-- Owners read and add files in their own folder. Nobody replaces or deletes a file from the app:
-- a photo is removed by marking its record deleted, so Undo works.
create policy photos_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy photos_owner_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
