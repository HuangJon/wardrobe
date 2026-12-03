// Copied from js/core/activity.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** Changes made through the connector, and how to undo one. */

/**
 * The writes that undo one activity record, using each row's current revision. Something it
 * added is only taken away if nothing has changed it since (still at revision 1): a piece that was
 * added, then edited or re-imported, is kept, and listed in `kept` so the person is told why.
 */
export function undoWrites(record, data) {
  const update = [], kept = [];
  const row = (t, id) => (data[t] || []).find(r => r.id === id);
  for (const d of record.undo?.delete || []) {
    const r = row(d.table, d.id);
    if (!r || r.deleted) continue;
    if (r.revision > 1) { kept.push(r.catalogue_id || r.ref_id || r.look_id || r.id); continue; }
    update.push({ table: d.table, id: r.id, revision: r.revision, fields: { deleted: true } });
  }
  for (const x of record.undo?.restore || []) { const r = row(x.table, x.id); if (r) update.push({ table: x.table, id: r.id, revision: r.revision, fields: x.fields }); }
  update.push({ table: 'activity', id: record.id, revision: record.revision, fields: { undone: true } });
  return { insert: {}, update, kept };
}

/** Newest first, and not yet undone ones marked. */
export const recentActivity = (rows, limit = 30) => (rows || []).filter(a => !a.deleted).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, limit);
