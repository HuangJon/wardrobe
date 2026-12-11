// Copied from js/data/tables.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * The tables the app reads and writes, and the fields each may set. Both backends and the database
 * itself (supabase/migrations) follow this list; a unit test keeps them in step.
 */
export const TABLES = {
  garments: ['id', 'catalogue_id', 'category', 'name', 'brand', 'size_label', 'colour', 'status', 'qty', 'price_cents', 'year', 'season', 'product_url', 'notes', 'raw_measurements_text', 'verification', 'measurement_source', 'tags', 'product_code', 'bought_from', 'materials', 'not_needed', 'product_name', 'shipping_cents', 'duties_cents', 'other_costs_cents', 'photo_to_add', 'fit_reference', 'deleted'],
  measurements: ['id', 'garment_id', 'dimension', 'value_mm', 'original_value', 'original_unit', 'method', 'evidence', 'source', 'measured_on', 'note', 'config', 'deleted'],
  alterations: ['id', 'garment_id', 'description', 'dimension', 'original_mm', 'target_mm', 'final_mm', 'method', 'status', 'cost_cents', 'done_by', 'done_on', 'deleted'],
  assets: ['id', 'ref_id', 'type', 'ingestion_state', 'object_key', 'thumb_key', 'source', 'source_url', 'captured_on', 'notes', 'deleted',
    'original_filename', 'original_sha256', 'viewing_sha256', 'thumb_sha256', 'mime', 'viewing_bytes', 'thumb_bytes', 'width', 'height', 'backup_status', 'model_height_mm', 'size_shown', 'match', 'canvas', 'handoff_code', 'approved_label', 'approved_role'],
  garment_assets: ['id', 'garment_id', 'asset_id', 'view', 'confirmed', 'tag_x', 'tag_y', 'position', 'deleted'],
  outfits: ['id', 'look_id', 'name', 'status', 'occasion', 'season', 'notes', 'handoff_id', 'tags', 'cover_asset_id', 'variant_of', 'photo_order', 'deleted'],
  outfit_items: ['id', 'outfit_id', 'garment_id', 'aspirational', 'role', 'layer_order', 'styling', 'simulated_length_mm', 'simulated_method', 'note', 'deleted'],
  wear_events: ['id', 'worn_on', 'outfit_id', 'asset_id', 'tag_state', 'note', 'deleted'],
  wear_event_garments: ['id', 'wear_event_id', 'garment_id', 'deleted'],
  studies: ['id', 'study_code', 'type', 'mode', 'question', 'variable', 'snapshot', 'brief', 'reference_confidence', 'conclusion', 'status', 'deleted'],
  study_references: ['id', 'study_id', 'asset_id', 'viewing_sha256', 'sent_as', 'sheet_name', 'deleted'],
  handoffs: ['id', 'handoff_code', 'study_id', 'author', 'schema_version', 'raw', 'content_sha256', 'canvas_ref', 'deleted'],
  study_variants: ['id', 'study_id', 'client_id', 'label', 'outfit_id', 'user_rank', 'user_comment', 'limitations', 'shortlisted', 'deleted'],
  observations: ['id', 'handoff_id', 'study_id', 'author', 'attributed_to', 'text', 'evidence_type', 'garment_refs', 'review_state', 'asset_id', 'about', 'deleted'],
  suggestions: ['id', 'handoff_id', 'study_id', 'target', 'operation', 'value', 'evidence', 'idempotency_key', 'state', 'deleted'],
  evaluations: ['id', 'outfit_id', 'variant_id', 'aesthetic', 'render_fidelity', 'physical_fit', 'note', 'rated_on', 'deleted'],
  activity: ['id', 'actor', 'tool', 'summary', 'undo', 'undone', 'deleted'],
  asset_links: ['id', 'asset_id', 'outfit_id', 'variant_id', 'wear_event_id', 'study_id', 'role', 'deleted'],
};
export const TABLE_NAMES = Object.keys(TABLES);

/** Keeps only the fields a table allows, so nothing unexpected is ever sent. */
export function pick(table, row) {
  const allowed = TABLES[table];
  if (!allowed) throw new Error(`Unknown table ${table}`);
  return Object.fromEntries(Object.entries(row).filter(([k]) => allowed.includes(k)));
}

/**
 * A set of changes that land together or not at all:
 * { insert: { table: [rows] }, update: [{ table, id, revision, fields }] }.
 * An update names the revision it was based on; if the row has changed since, the whole set is
 * refused as a conflict instead of overwriting someone's newer edit.
 */
export const conflictError = (table, id) => Object.assign(new Error(`${table} ${id} changed since it was read`), { code: 'conflict' });
