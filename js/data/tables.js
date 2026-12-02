/**
 * The tables the app reads and writes, and the fields each may set. Both backends and the database
 * itself (supabase/migrations) follow this list; a unit test keeps them in step.
 */
export const TABLES = {
  garments: ['id', 'catalogue_id', 'category', 'name', 'brand', 'size_label', 'colour', 'status', 'qty', 'price_cents', 'year', 'season', 'product_url', 'notes', 'raw_measurements_text', 'verification', 'measurement_source', 'deleted'],
  measurements: ['id', 'garment_id', 'dimension', 'value_mm', 'original_value', 'original_unit', 'method', 'evidence', 'source', 'measured_on', 'note', 'deleted'],
  alterations: ['id', 'garment_id', 'description', 'dimension', 'original_mm', 'target_mm', 'final_mm', 'method', 'status', 'cost_cents', 'done_by', 'done_on', 'deleted'],
  assets: ['id', 'ref_id', 'type', 'ingestion_state', 'object_key', 'thumb_key', 'source', 'source_url', 'captured_on', 'notes', 'deleted',
    'original_filename', 'original_sha256', 'viewing_sha256', 'thumb_sha256', 'mime', 'viewing_bytes', 'thumb_bytes', 'width', 'height', 'backup_status'],
  garment_assets: ['id', 'garment_id', 'asset_id', 'view', 'confirmed', 'deleted'],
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
