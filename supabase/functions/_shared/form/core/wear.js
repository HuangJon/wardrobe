// Copied from js/core/wear.js by tools/sync-functions.mjs. Edit the original, then run it again.
/** Wear log: each day's outfit (photo or not), the pieces in it, and what that says per piece. */

const live = rows => (rows || []).filter(r => !r.deleted);
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Pieces in each wear event: Map(event id → [garment ids]). */
export function piecesByEvent(data) {
  const m = new Map();
  for (const l of live(data.wear_event_garments)) {
    if (!m.has(l.wear_event_id)) m.set(l.wear_event_id, []);
    m.get(l.wear_event_id).push(l.garment_id);
  }
  return m;
}

/** Per piece: how many days it was worn and the last day. Untagged photos count for nothing yet. */
export function wearStats(data) {
  const byEvent = piecesByEvent(data), out = new Map();
  for (const e of live(data.wear_events)) {
    for (const gid of new Set(byEvent.get(e.id) || [])) {
      const s = out.get(gid) || { days: new Set(), last: null };
      s.days.add(e.worn_on);
      if (!s.last || e.worn_on > s.last) s.last = e.worn_on;
      out.set(gid, s);
    }
  }
  return new Map([...out].map(([gid, s]) => [gid, { count: s.days.size, last: s.last }]));
}

/** How many of the last `days` days (ending today) have anything logged. */
export function coverage(data, today, days = 30) {
  const from = addDays(today, -(days - 1));
  const logged = new Set(live(data.wear_events).filter(e => e.worn_on >= from && e.worn_on <= today).map(e => e.worn_on));
  return { logged: logged.size, days };
}

/** Outfit photos still waiting for their pieces, newest first. */
export const toTag = data => live(data.wear_events).filter(e => e.tag_state === 'to_tag').sort((a, b) => (b.worn_on > a.worn_on ? 1 : b.worn_on < a.worn_on ? -1 : 0));

/**
 * Earlier outfits to repeat with one tap ("same as"), newest first, one per distinct set of pieces.
 * Each: { event, garmentIds }.
 */
export function recentSets(data, limit = 4) {
  const byEvent = piecesByEvent(data), seen = new Set(), out = [];
  const events = live(data.wear_events).filter(e => (byEvent.get(e.id) || []).length).sort((a, b) => (b.worn_on > a.worn_on ? 1 : b.worn_on < a.worn_on ? -1 : 0));
  for (const e of events) {
    const ids = [...new Set(byEvent.get(e.id))].sort();
    const key = ids.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ event: e, garmentIds: ids });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Pieces to offer first when tagging: worn in the last 14 days (most worn first), then the rest of
 * what's owned. Only owned or arriving pieces. Returns garment rows.
 */
export function tagSuggestions(data, today, limit = 8) {
  const owned = live(data.garments).filter(g => g.status === 'owned' || g.status === 'arriving');
  const from = addDays(today, -13), byEvent = piecesByEvent(data), recent = new Map();
  for (const e of live(data.wear_events).filter(x => x.worn_on >= from && x.worn_on <= today)) {
    for (const gid of byEvent.get(e.id) || []) recent.set(gid, (recent.get(gid) || 0) + 1);
  }
  return owned.filter(g => recent.has(g.id)).sort((a, b) => recent.get(b.id) - recent.get(a.id)).slice(0, limit);
}

/**
 * The writes for one day's outfit. garmentIds may be empty (then it waits as "to tag" if there's a
 * photo). Returns a change set, or { error }.
 */
export function wearWrites({ id, worn_on, asset_id = null, outfit_id = null, garmentIds = [], note = '', uid, today }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(worn_on || '')) return { error: 'Choose the day.' };
  if (today && worn_on > today) return { error: 'That day hasn’t happened yet.' };
  const ids = [...new Set(garmentIds)];
  if (!asset_id && !ids.length) return { error: 'Choose at least one piece, or add a photo.' };
  return {
    insert: {
      wear_events: [{ id, worn_on, asset_id, outfit_id, tag_state: ids.length ? 'tagged' : 'to_tag', note: note.trim().slice(0, 200) || null }],
      wear_event_garments: ids.map(garment_id => ({ id: uid(), wear_event_id: id, garment_id })),
    },
  };
}

/** The writes that make an event's pieces exactly `garmentIds` (adding, removing, bringing back). */
export function retagWrites(data, event, garmentIds, uid) {
  const want = new Set(garmentIds), links = (data.wear_event_garments || []).filter(l => l.wear_event_id === event.id);
  const insert = [], update = [];
  for (const gid of want) {
    const l = links.find(x => x.garment_id === gid);
    if (!l) insert.push({ id: uid(), wear_event_id: event.id, garment_id: gid });
    else if (l.deleted) update.push({ table: 'wear_event_garments', id: l.id, revision: l.revision, fields: { deleted: false } });
  }
  for (const l of links) if (!l.deleted && !want.has(l.garment_id)) update.push({ table: 'wear_event_garments', id: l.id, revision: l.revision, fields: { deleted: true } });
  const state = want.size ? 'tagged' : 'to_tag';
  if (event.tag_state !== state) update.push({ table: 'wear_events', id: event.id, revision: event.revision, fields: { tag_state: state } });
  return { insert: { wear_event_garments: insert }, update };
}
