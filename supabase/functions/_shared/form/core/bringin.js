// Copied from js/core/bringin.js by tools/sync-functions.mjs. Edit the original, then run it again.
/**
 * "Bring things in": one door for anything coming back from ChatGPT or Claude. It reads what
 * arrived (tables, photos, notes, a study reply, or a FORM handoff zip), matches every piece it
 * mentions to your catalogue — including when the sender used its own made-up IDs — and plans
 * the saves through the same importers as everything else. Pure: the screen reads the files and
 * does the uploads.
 *
 * The FORM handoff zip (what the app asks ChatGPT and Claude to send):
 *   pieces.csv        ID,Name,Brand,Product name,Size,Colour,Materials,Product code,Product link,Price,Status,Notes
 *   measurements.csv  ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note
 *   photos.csv        Pieces,Kind,View,File or link,Model height cm,Size shown,Notes
 *   photos/…          image files named in photos.csv (or named by ID, like "TR-05 front.jpg")
 *   notes.md          anything to read; a findings table (ID,Problem,Suggested fix,How sure) is listed
 */
import { csvObjects } from './csv.js';
import { normalizeId, parseId, nextId, uuid, PREFIXES, compareIds } from './ids.js';
import { mapColumns, GARMENT_COLUMNS, planCatalogueImport, typeFrom, viewFrom } from './catalogue-import.js';
import { planMeasurementImport } from './measurement-import.js';
import { parsePhotoName } from './photo-names.js';
import { nextRefId } from './photos.js';
import { extractJson } from './handoff.js';

export const HANDOFF_HEADERS = {
  pieces: 'ID,Name,Brand,Product name,Size,Colour,Materials,Product code,Product link,Price,Status,Notes',
  measurements: 'ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note',
  photos: 'Pieces,Kind,View,File or link,Model height cm,Size shown,Notes',
  findings: 'ID,Problem,Suggested fix,How sure',
};

/**
 * How to hand the answer back: as one Markdown file to download (a long answer pasted in chat
 * is hard to copy on a phone), with the tables inside as csv code blocks so Bring things in reads it.
 */
export const replyAsFile = name => `Give me your answer as a file, not just in chat: put everything (each table as a \`\`\`csv code block with the headers above, your findings, notes and the pages you used) into one Markdown file named ${name}, and give me the download link. In chat, write only a short summary of what you found. If you also have photo files to send, use the .zip described below instead, with that Markdown file inside as notes.md.`;

/** The few lines every outgoing message carries, so replies come back in a form the app reads. */
export const HANDOFF_FORMAT = `If you send files (photos, or anything too long to paste), send one .zip, not separate files:
- pieces.csv: ${HANDOFF_HEADERS.pieces}
- measurements.csv: ${HANDOFF_HEADERS.measurements}
- photos.csv: ${HANDOFF_HEADERS.photos} ("File or link" is a file in photos/ or a direct image link; Kind is On me, Product, Model or Detail)
- photos/: the image files, unchanged
- notes.md: anything else to read, with findings as a table: ${HANDOFF_HEADERS.findings}
Use my catalogue IDs exactly. For a piece that isn't in my catalogue, leave ID empty; never make up an ID. Leave a table out if it would be empty.`;

const norm = h => String(h || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim();
const IMAGE = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i;
const TEXT = /\.(csv|tsv|json|md|markdown|txt)$/i;

/** What kind of table this is, from its headers: pieces, measurements, photos, findings, or null. */
export function tableKind(headers) {
  const h = headers.map(norm), has = re => h.some(x => re.test(x));
  if (has(/problem|finding|issue/) && has(/fix|suggest/)) return 'findings';
  if (has(/^measurement$|^dimension$|^what$/) && has(/^value$/)) return 'measurements';
  if (has(/^reference id$|^ref id$/) || (has(/^pieces$|^garment ids?$/) && has(/file|link|url|path/))) return 'photos';
  if (has(/^id$|catalogue id|catalog id|item id/) && has(/name|brand|product|material|size|colour|color|price|code/)) return 'pieces';
  return null;
}

/** Splits pasted text into its parts: csv blocks (fenced or bare), a study reply, and the rest to read. */
function partsOfText(name, text) {
  const out = [];
  const t = String(text || '');
  const fenced = [...t.matchAll(/```([a-z]*)\s*\n([\s\S]*?)```/gi)];
  const blocks = fenced.length ? fenced.map(m => ({ lang: m[1].toLowerCase(), body: m[2].trim() })) : [{ lang: '', body: t.trim() }];
  let i = 0;
  for (const b of blocks) {
    i += 1;
    if (b.lang === 'json' || /^\s*[{[]/.test(b.body)) {
      const j = extractJson(b.body);
      if (!j.error && j.value && (j.value.schema_version != null || j.value.study_code || j.value.outfit_drafts || j.value.observations)) { out.push({ kind: 'study', name, text: b.body }); continue; }
    }
    const { headers } = csvObjects(`${b.body}\n`);
    const kind = headers.length > 1 ? tableKind(headers) : null;
    if (kind) out.push({ kind, name: fenced.length > 1 ? `${name} (table ${i})` : name, text: `${b.body}\n` });
  }
  // Whatever isn't a table is kept to read (findings often sit in prose around the tables).
  const prose = fenced.length ? t.replace(/```[a-z]*\s*\n[\s\S]*?```/gi, '').trim() : (out.length ? '' : t.trim());
  if (prose && !out.some(p => p.kind === 'study')) out.push({ kind: 'note', name, text: prose });
  return out;
}

/**
 * Sorts what arrived. entries: [{ name, text }] for text files and pasted text, [{ name, file }]
 * for images (file is whatever the screen keeps; it's handed back untouched). Returns
 * { pieces, measurements, photos, findings, notes, study, images, ignored } where each table part
 * is { name, text }.
 */
export function sortParts(entries) {
  const out = { pieces: [], measurements: [], photos: [], findings: [], notes: [], study: [], images: [], ignored: [] };
  const named = entries.filter(e => !/(^|\/)(__MACOSX|\.DS_Store)|(^|\/)\._/.test(e.name));
  // A table and its JSON twin (inventory.csv + inventory.json): the table wins.
  const stems = new Set(named.filter(e => /\.csv$/i.test(e.name)).map(e => e.name.replace(/\.csv$/i, '')));
  for (const e of named) {
    const base = e.name.split('/').pop();
    if (e.file || IMAGE.test(base)) { out.images.push(e); continue; }
    if (/sha256sums|checksums/i.test(base)) continue;
    if (/\.json$/i.test(base) && stems.has(e.name.replace(/\.json$/i, ''))) continue;
    if (e.text == null || (!TEXT.test(base) && e.name !== 'Pasted')) { out.ignored.push(e.name); continue; }
    if (/\.(csv|tsv)$/i.test(base)) {
      const text = /\.tsv$/i.test(base) ? e.text.replace(/\t/g, ',') : e.text;
      const kind = tableKind(csvObjects(text).headers);
      if (kind) out[kind === 'findings' ? 'findings' : kind].push({ name: e.name, text });
      else out.ignored.push(e.name);
      continue;
    }
    for (const p of partsOfText(e.name, e.text)) (p.kind === 'note' ? out.notes : out[p.kind === 'findings' ? 'findings' : p.kind]).push({ name: p.name, text: p.text });
  }
  return out;
}

/* ---------- Matching what it says to your pieces ---------- */

// Plain stems, so "beaded" meets "bead" and "rings" meets "ring".
const stem = w => (w.length > 5 && w.endsWith('ed') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = s => new Set(norm(s).split(' ').filter(w => w.length > 1 && !['the', 'and', 'by', 'of', 'with'].includes(w)).map(stem));
const overlap = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n += 1; return n / Math.min(A.size, B.size); };
const brandOf = s => norm(s).replace(/\s+/g, '');
const sameBrand = (a, b) => { const x = brandOf(a), y = brandOf(b); return Boolean(x && y && (x === y || x.includes(y) || y.includes(x))); };
const cleanUrl = u => String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/(en|en-us|en-eu|en-gb)\//, '/');
const UNKNOWN_BRAND = /unknown|unbranded|seller/i;

/** How alike an incoming row and a piece are: 0 (nothing in common) and up. */
export function likeness(row, g) {
  let s = 0;
  if (row.product_code && g.product_code && norm(row.product_code) === norm(g.product_code)) s += 5;
  if (row.product_url && g.product_url && cleanUrl(row.product_url) === cleanUrl(g.product_url)) s += 5;
  const brandKnown = row.brand && !UNKNOWN_BRAND.test(row.brand) && g.brand;
  if (brandKnown && sameBrand(row.brand, g.brand)) s += 2;
  if (brandKnown && !sameBrand(row.brand, g.brand)) s -= 3;
  s += Math.round(nameLikeness(row, g) * 4);
  return s;
}
const nameLikeness = (row, g) => Math.max(overlap(row.name, g.name), overlap(row.name, g.product_name), overlap(row.product_name, g.product_name), overlap(row.product_name, g.name));
const sameThing = (row, g) => (row.product_code && g.product_code && norm(row.product_code) === norm(g.product_code)) || (row.product_url && g.product_url && cleanUrl(row.product_url) === cleanUrl(g.product_url));

/** Guesses the kind (two-letter prefix) for a new piece from its ID or its words. */
const KIND_WORDS = [[/watch|ring|necklace|bracelet|chain|earring|pendant/i, 'JW'], [/belt/i, 'BT'], [/cap|hat|beanie|glasses|sunglasses/i, 'HW'], [/bag|tote|backpack|pouch/i, 'BG'],
  [/boot|shoe|sneaker|loafer|derby|sandal/i, 'FW'], [/jean|denim/i, 'DN'], [/cargo/i, 'CG'], [/short/i, 'SO'], [/trouser|pant|slack|hakama/i, 'TR'], [/coat|parka/i, 'CT'], [/blazer|suit/i, 'TL'],
  [/shell|gore|rain|down|puffer|nuptse|fleece/i, 'TX'], [/jacket|blouson|bomber|trucker/i, 'JK'], [/knit|sweater|cardigan|jumper/i, 'KN'], [/hoodie|sweat|long ?sleeve|henley/i, 'SW'], [/shirt/i, 'SH'], [/tee|t-shirt|top|tank/i, 'TE']];
export function kindFor(row) {
  const p = parseId(normalizeId(row.raw_id || '') || '')?.prefix;
  if (p && PREFIXES[p]) return p;
  const text = `${row.name} ${row.product_name}`;
  return KIND_WORDS.find(([re]) => re.test(text))?.[1] || '';
}

/** The pieces tables as rows with the fields matching needs. */
export function pieceRows(parts) {
  const rows = [];
  for (const part of parts) {
    const { headers, rows: raw } = csvObjects(part.text);
    const { mapped } = mapColumns(headers, GARMENT_COLUMNS);
    raw.forEach((r, i) => {
      const get = f => (mapped[f] ? String(r[mapped[f]] ?? '').trim() : '');
      const raw_id = get('catalogue_id');
      if (!raw_id && !get('name') && !get('product_name')) return;
      const imageCol = headers.find(h => /image (url|link)|photo (url|link)|^image$/.test(norm(h)));
      rows.push({ key: `${part.name}#${i}`, index: i, part: part.name, mapped, raw_id, image: imageCol ? String(r[imageCol] ?? '').trim() : '', id: normalizeId(raw_id), name: get('name'), brand: get('brand'), product_name: get('product_name'), product_code: get('product_code'), product_url: get('product_url'), size: get('size_label') });
    });
  }
  return rows;
}

/**
 * For each incoming piece, what it most likely is: { key, decision, target, suggest, why, category }.
 *  - match: it's this piece (same ID and nothing contradicts it, or clearly the same by code, link or name)
 *  - clash: the ID is one of yours but it describes something else; suggest names the likely piece
 *  - new: nothing here like it
 * Rows that only fill in facts (no name, no brand) under an ID you have are always a match.
 */
export function matchPieces(rows, garments) {
  const live = garments.filter(g => !g.deleted);
  const used = new Set();
  return rows.map(row => {
    const have = row.id && live.find(g => g.catalogue_id === row.id);
    const ranked = live.map(g => ({ g, s: likeness(row, g) })).filter(x => x.s >= 4).sort((a, b) => b.s - a.s || compareIds(a.g.catalogue_id, b.g.catalogue_id));
    const best = ranked.find(x => !used.has(x.g.id))?.g || null;
    const describes = row.name || row.product_name || (row.brand && !UNKNOWN_BRAND.test(row.brand));
    let out;
    // Same ID counts only when nothing says otherwise: a name has to agree too, not just the brand.
    const agrees = have && (!describes || sameThing(row, have) || (!(row.name || row.product_name) ? likeness(row, have) >= 0 : nameLikeness(row, have) >= 0.34));
    if (agrees && (!best || best.id === have.id || likeness(row, best) - likeness(row, have) < 3)) out = { decision: 'match', target: have.id, why: 'Same ID' };
    else if (have) out = best && best.id !== have.id
      ? { decision: 'match', target: best.id, why: `Its ${row.raw_id} is your ${best.catalogue_id}: ${row.name || row.product_name} matches ${best.name}`, clash: have.id }
      : { decision: 'new', target: null, why: `Your ${have.catalogue_id} is ${have.name}; this looks like a different piece`, clash: have.id };
    else if (best) out = { decision: 'match', target: best.id, why: `${row.raw_id ? `${row.raw_id} isn’t one of your IDs, but it` : 'It'} looks like your ${best.catalogue_id} ${best.name}` };
    else out = { decision: 'new', target: null, why: row.raw_id && !row.id ? `“${row.raw_id}” isn’t an ID the app uses` : row.raw_id ? `${row.raw_id} isn’t in your closet` : 'Not in your closet' };
    if (out.target) used.add(out.target);
    return { key: row.key, ...out, category: kindFor(row) };
  });
}

/* ---------- Planning the saves ---------- */

const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** A table with its ID column (whatever it's called) replaced by final IDs; rows mapped to null are dropped. */
function rewriteIds(text, idOf) {
  const { headers, rows } = csvObjects(text);
  const idCol = headers.find(h => /^(id|catalogue id|catalog id|item id)$/.test(norm(h)));
  if (!idCol) return { text, dropped: 0 };
  let dropped = 0;
  const lines = [headers.map(csvCell).join(',')];
  rows.forEach((r, i) => {
    const id = idOf(r[idCol], i);
    if (!id) { dropped += 1; return; }
    lines.push(headers.map(h => csvCell(h === idCol ? id : r[h])).join(','));
  });
  return { text: `${lines.join('\n')}\n`, dropped };
}

/** Photo rows from photos tables: { pieces: [raw ids], kind, view, ref, file, link, model_height_mm, size_shown, notes }. */
export function photoRows(parts) {
  const out = [];
  for (const part of parts) {
    const { headers, rows } = csvObjects(part.text);
    const col = re => headers.find(h => re.test(norm(h)));
    const c = { pieces: col(/^pieces$|^garment ids?$|^garments$|^ids$|^items$/), kind: col(/^kind$|^type$|^photo type$/), view: col(/^view$/), where: col(/^file or link$|^path or url$|^file$|^link$|^url$|^path$|^image$/),
      height: col(/model height/), size: col(/size shown|^size$/), notes: col(/^notes?$/), ref: col(/^reference id$|^ref id$/) };
    for (const r of rows) {
      const where = String(r[c.where] ?? '').trim();
      const pieces = String(r[c.pieces] ?? '').split(/[;,+]/).map(s => s.trim()).filter(Boolean);
      if (!where || !pieces.length) continue;
      const height = Number(String(r[c.height] ?? '').replace(/[^0-9.]/g, ''));
      const notes = String(r[c.notes] ?? '').trim();
      const fromNotes = /(\d{3})\s*cm/i.exec(notes);
      const kindText = String(r[c.kind] ?? '');
      out.push({
        pieces, where, isLink: /^https?:\/\//i.test(where), kind: /outfit/i.test(kindText) ? 'outfit' : /on me|mine|fit|worn by me/i.test(kindText) ? 'fit' : (typeFrom(kindText) || 'product'), view: viewFrom(r[c.view]),
        model_height_mm: height >= 100 && height <= 250 ? Math.round(height * 10) : fromNotes ? Number(fromNotes[1]) * 10 : null,
        size_shown: String(r[c.size] ?? '').trim().slice(0, 30) || null, notes: notes.slice(0, 2000) || null,
      });
    }
  }
  return out;
}

/**
 * Everything bringing it in would do, given the decisions: { writes, files, summary, idMap }.
 * decisions: { [rowKey]: { decision: 'match'|'new'|'skip', target, category } }.
 * files: the images to store afterwards, [{ entry, garmentIds, type, view, model_height_mm, size_shown }].
 */
export function planBringIn(sorted, rows, decisions, data) {
  const usedIds = data.garments.map(g => g.catalogue_id);
  const byUuid = new Map(data.garments.map(g => [g.id, g]));
  const idMap = new Map(); // incoming raw ID (normalised text) → final catalogue ID, or null to leave out
  const newRows = [], matchRows = [];
  const keyOf = raw => String(raw || '').trim().toUpperCase();
  for (const row of rows) {
    const d = decisions[row.key] || { decision: 'skip' };
    if (d.decision === 'match' && byUuid.get(d.target)) {
      const final = byUuid.get(d.target).catalogue_id;
      if (row.raw_id) idMap.set(keyOf(row.raw_id), final);
      matchRows.push({ row, final });
    } else if (d.decision === 'new' && PREFIXES[d.category]) {
      const final = nextId(d.category, usedIds);
      usedIds.push(final);
      if (row.raw_id) idMap.set(keyOf(row.raw_id), final);
      newRows.push({ row, final });
    } else if (row.raw_id) idMap.set(keyOf(row.raw_id), null);
  }
  // IDs mentioned elsewhere (measurements, photos) that no pieces row covers: yours if they exist.
  const resolve = raw => {
    const k = keyOf(raw);
    if (idMap.has(k)) return idMap.get(k);
    const id = normalizeId(raw);
    return id && data.garments.some(g => g.catalogue_id === id && !g.deleted) ? id : null;
  };
  const writes = { insert: {}, update: [] };
  const add = (w) => {
    for (const [t, list] of Object.entries(w.insert || {})) if (list.length) (writes.insert[t] ||= []).push(...list);
    writes.update.push(...(w.update || []));
  };
  const summary = { newPieces: [], filled: [], measurements: 0, links: 0, files: 0, skipped: [], kept: [] };

  // Pieces: new ones in full; matched ones only fill what's empty, never overwrite.
  const pieceTable = (list, fillOnly) => {
    const byPart = new Map();
    for (const x of list) { if (!byPart.has(x.row.part)) byPart.set(x.row.part, []); byPart.get(x.row.part).push(x); }
    const plans = [];
    for (const [part, xs] of byPart) {
      const { headers, rows: raw } = csvObjects(sorted.pieces.find(p => p.name === part).text);
      const idCol = xs[0].row.mapped.catalogue_id, nameCol = xs[0].row.mapped.name;
      const addName = !nameCol && !fillOnly;
      const hs = [...(idCol ? [] : ['ID']), ...headers, ...(addName ? ['Name'] : [])];
      const lines = [hs.map(csvCell).join(',')];
      for (const x of xs) {
        const r = raw[x.row.index];
        lines.push(hs.map(h => csvCell(h === (idCol || 'ID') ? x.final : addName && h === 'Name' ? (x.row.product_name || 'Unnamed piece') : r[h])).join(','));
      }
      plans.push(planCatalogueImport(`${lines.join('\n')}\n`, data, { fillOnly }));
    }
    return plans;
  };
  const pendingGarments = [];
  for (const plan of pieceTable(newRows, false)) {
    add(plan.writes);
    pendingGarments.push(...plan.writes.insert.garments);
    for (const it of plan.items) if (it.kind === 'new') summary.newPieces.push({ id: it.id, name: it.name }); else if (it.kind === 'skipped') summary.skipped.push(`${it.id}: ${it.problems.join('; ')}`);
  }
  for (const plan of pieceTable(matchRows, true)) {
    add(plan.writes);
    for (const it of plan.items) {
      if (it.kind === 'changed') summary.filled.push({ id: it.id, fields: it.changes });
      if (it.kind === 'skipped') summary.skipped.push(`${it.id}: ${it.problems.join('; ')}`);
      for (const w of it.warnings || []) if (/^Kept your/.test(w)) summary.kept.push(`${it.id}: ${w}`);
    }
  }
  const withPending = { ...data, garments: [...data.garments, ...pendingGarments] };

  // Measurements, with IDs translated.
  for (const part of sorted.measurements) {
    const { text, dropped } = rewriteIds(part.text, raw => resolve(raw));
    if (dropped) summary.skipped.push(`${dropped} measurement${dropped === 1 ? '' : 's'} for pieces left out`);
    const plan = planMeasurementImport(text, withPending);
    add(plan.writes);
    summary.measurements += plan.writes.insert.measurements.length;
    for (const it of plan.items) if (it.kind === 'skipped') summary.skipped.push(`${it.id}: ${it.problems.join('; ')}`);
  }

  // Photos: links become waiting references with fresh REF IDs (a sender's REF numbers are never trusted);
  // files are stored by the screen afterwards. A link already on the piece isn't added twice.
  const garmentOf = id => withPending.garments.find(g => g.catalogue_id === id);
  const linksOn = new Map();
  for (const l of data.garment_assets.filter(l => !l.deleted)) {
    const a = data.assets.find(x => x.id === l.asset_id && !x.deleted);
    if (a?.source_url) linksOn.set(`${l.garment_id}|${a.source_url}`, true);
  }
  let ref = nextRefId(data.assets);
  const bump = r => `REF-${String(Number(r.slice(4)) + 1).padStart(4, '0')}`;
  const files = [];
  const imageByName = new Map(sorted.images.map(e => [e.name.split('/').pop().toLowerCase(), e]));
  const claimed = new Set();
  // A pieces table's image column ("product image url") counts as a shop photo link for that piece.
  const fromPieces = [...newRows, ...matchRows].filter(x => /^https?:\/\//i.test(x.row.image)).map(x => ({ pieces: [x.final], final: true, where: x.row.image, isLink: true, kind: 'product', view: null, model_height_mm: null, size_shown: null, notes: 'From the pieces table' }));
  for (const p of [...photoRows(sorted.photos), ...fromPieces]) {
    const gs = (p.final ? p.pieces : p.pieces.map(resolve)).filter(Boolean).map(garmentOf).filter(Boolean);
    if (!gs.length) { summary.skipped.push(`A photo for ${p.pieces.join(' + ')}: no piece to put it on`); continue; }
    if (p.isLink) {
      const fresh = gs.filter(g => !linksOn.has(`${g.id}|${p.where}`));
      if (!fresh.length) continue;
      const id = uuid();
      const host = (() => { try { return new URL(p.where).hostname.replace(/^www\./, ''); } catch { return 'link'; } })();
      (writes.insert.assets ||= []).push({ id, ref_id: ref, type: p.kind, ingestion_state: 'placeholder', source: host.slice(0, 120), source_url: p.where.slice(0, 400), match: 'exact', notes: p.notes,
        ...(p.kind === 'model' && p.model_height_mm ? { model_height_mm: p.model_height_mm } : {}), ...(p.kind === 'model' && p.size_shown ? { size_shown: p.size_shown } : {}) });
      for (const g of fresh) { (writes.insert.garment_assets ||= []).push({ id: uuid(), garment_id: g.id, asset_id: id, view: p.view, confirmed: true }); linksOn.set(`${g.id}|${p.where}`, true); }
      ref = bump(ref); summary.links += 1;
    } else {
      const e = imageByName.get(p.where.split('/').pop().toLowerCase());
      if (!e) { summary.skipped.push(`${p.where}: not in what you picked`); continue; }
      claimed.add(e);
      files.push({ entry: e, garmentIds: gs.map(g => g.id), type: p.kind, view: p.view, model_height_mm: p.model_height_mm, size_shown: p.size_shown });
    }
  }
  // Image files not in a photos table: by the IDs in their names ("JW-05+JW-04 on me.jpeg").
  for (const e of sorted.images) {
    if (claimed.has(e)) continue;
    const n = parsePhotoName(e.name.split('/').pop());
    const gs = n.garmentIds.map(resolve).filter(Boolean).map(garmentOf).filter(Boolean);
    files.push({ entry: e, garmentIds: gs.map(g => g.id), type: n.type || 'fit', view: n.view, unplaced: !gs.length });
  }
  summary.files = files.filter(f => !f.unplaced).length;
  return { writes, files, summary, idMap };
}
