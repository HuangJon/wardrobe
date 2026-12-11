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
