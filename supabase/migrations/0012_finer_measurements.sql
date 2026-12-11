-- Finer measurements: front length (knits with a longer back), armhole, upper arm, high hip, seat,
-- back rise and outseam; and a way to measure the outseam (down the side from the top of the waistband).
alter table public.measurements drop constraint if exists measurements_dimension_check;
alter table public.measurements add constraint measurements_dimension_check check (dimension in ('shoulder', 'chest_flat', 'length', 'sleeve', 'hem_width', 'waist', 'rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'insole_length', 'outsole_width', 'width', 'height', 'depth', 'strap_drop', 'front_length', 'armhole', 'upper_arm', 'high_hip', 'seat', 'back_rise', 'outseam'));
alter table public.alterations drop constraint if exists alterations_dimension_check;
alter table public.alterations add constraint alterations_dimension_check check (dimension in ('shoulder', 'chest_flat', 'length', 'sleeve', 'hem_width', 'waist', 'rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'insole_length', 'outsole_width', 'width', 'height', 'depth', 'strap_drop', 'front_length', 'armhole', 'upper_arm', 'high_hip', 'seat', 'back_rise', 'outseam'));

alter table public.measurements drop constraint if exists measurements_method_check;
alter table public.measurements add constraint measurements_method_check check (method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'side_seam', 'other'));
alter table public.alterations drop constraint if exists alterations_method_check;
alter table public.alterations add constraint alterations_method_check check (method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'side_seam', 'other'));
alter table public.outfit_items drop constraint if exists outfit_items_simulated_method_check;
alter table public.outfit_items add constraint outfit_items_simulated_method_check check (simulated_method in ('high_point_shoulder', 'back_collar', 'shoulder_seam', 'centre_back', 'seam_to_seam', 'flat', 'around', 'crotch_seam', 'inside', 'outside', 'side_seam', 'other'));

-- Studies: a shortlist of the variants worth keeping, separate from their rank (ties and no rank are fine).
alter table public.study_variants add column shortlisted boolean not null default false;

-- Photo order: you choose which photo comes first (the main photo and thumbnail) and the order after it.
alter table public.garment_assets add column position smallint check (position between 0 and 999);
alter table public.outfits add column photo_order text[] not null default '{}' check (cardinality(photo_order) <= 200);

-- Fit references: the measurements this piece is your reference for (each measurement has one reference per kind of piece).
alter table public.garments add column fit_reference text[] not null default '{}' check (cardinality(fit_reference) <= 30 and fit_reference <@ array['shoulder', 'chest_flat', 'length', 'sleeve', 'hem_width', 'waist', 'rise', 'thigh', 'knee', 'leg_opening', 'inseam', 'insole_length', 'outsole_width', 'width', 'height', 'depth', 'strap_drop', 'front_length', 'armhole', 'upper_arm', 'high_hip', 'seat', 'back_rise', 'outseam']::text[]);

-- Study attempts: each reply to a study is an attempt. Its renders (by the reply's code) and the
-- body photo it used (by reference ID) stay tied to it, so earlier attempts and rejected renders
-- are kept and can be looked back on. Codes, not links, so backups restore in any order.
alter table public.assets add column handoff_code text check (handoff_code ~ '^HO-[0-9]{8}-[0-9]{2}$');
alter table public.handoffs add column canvas_ref text check (canvas_ref ~ '^REF-[0-9]{4,6}$');

-- Approved references: a photo or render you've accepted (like "BODY-01 V3" or "TR-02 front V2"),
-- primary or fallback. While approved it can't be deleted, replaced or changed in kind.
alter table public.assets add column approved_label text check (char_length(approved_label) between 1 and 60);
alter table public.assets add column approved_role text check (approved_role in ('primary', 'fallback'));
alter table public.assets add constraint assets_role_needs_label check (approved_role is null or approved_label is not null);
create function public.keep_approved() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.approved_label is not null and new.approved_label is not null and (new.deleted or new.object_key is distinct from old.object_key
     or new.viewing_sha256 is distinct from old.viewing_sha256 or new.type is distinct from old.type) then
    raise exception 'approved_locked: % is an approved reference; unapprove it first', old.ref_id using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger keep_approved before update on public.assets for each row execute function public.keep_approved();
