// Copied from js/core/activity.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** Changes made through the connector, and how to undo one. */

/** The writes that undo one activity record, using each row's current revision. */
export function undoWrites(record, data) {
  const update = [];
  const row = (t, id) => (data[t] || []).find(r => r.id === id);
  for (const d of record.undo?.delete || []) { const r = row(d.table, d.id); if (r && !r.deleted) update.push({ table: d.table, id: r.id, revision: r.revision, fields: { deleted: true } }); }
  for (const x of record.undo?.restore || []) { const r = row(x.table, x.id); if (r) update.push({ table: x.table, id: r.id, revision: r.revision, fields: x.fields }); }
  update.push({ table: 'activity', id: record.id, revision: record.revision, fields: { undone: true } });
  return { insert: {}, update };
}

/** Newest first, and not yet undone ones marked. */
export const recentActivity = (rows, limit = 30) => (rows || []).filter(a => !a.deleted).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, limit);
