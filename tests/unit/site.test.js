import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { APP_VERSION } from '../../js/config/app.js';
import { SUPABASE_URL } from '../../js/config/supabase.js';
import { TABLES } from '../../js/data/tables.js';

const sw = readFileSync('sw.js', 'utf8');
const listed = new Set([...sw.matchAll(/'(\.\/[^']+)'/g)].map(m => m[1]));
const html = readFileSync('index.html', 'utf8');

test('every app file is kept for offline use, and every listed file exists', () => {
  for (const dir of ['css', 'js/config', 'js/core', 'js/data', 'js/ui']) {
    for (const f of readdirSync(dir)) if (/\.(css|js)$/.test(f)) assert.ok(listed.has(`./${dir}/${f}`), `${dir}/${f} is missing from sw.js`);
  }
  for (const f of listed) if (f !== './') assert.doesNotThrow(() => readFileSync(f.slice(2)), `${f} is listed but doesn't exist`);
});

test('the offline cache and the app version move together', () => {
  assert.equal(sw.match(/const CACHE = '([^']+)'/)[1], APP_VERSION, 'bump both for every release');
});

test('the service worker never touches the database', () => {
  assert.ok(!/supabase\.co/.test(sw.replace(/\/\*[\s\S]*?\*\//g, '')), 'sw.js must not mention the database host');
});

test('the page policy allows the one inline script exactly as written', () => {
  const inline = html.match(/<script>(.*?)<\/script>/s)[1];
  const hash = createHash('sha256').update(inline).digest('base64');
  assert.ok(html.includes(`'sha256-${hash}'`), 'update the hash in the Content-Security-Policy after changing the inline script');
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline event handlers, which the policy would block');
});

test('no secret keys in the repository config', () => {
  const cfg = readFileSync('js/config/supabase.js', 'utf8');
  const code = cfg.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
  assert.ok(!/service_role|sb_secret_/.test(code), 'never a secret key');
  if (SUPABASE_URL) assert.match(SUPABASE_URL, /^https:\/\/[a-z0-9]+\.supabase\.co$/);
});

test('the database has a column for every field the app writes', () => {
  const sql = readdirSync('supabase/migrations').sort().map(f => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
  for (const [table, fields] of Object.entries(TABLES)) {
    const body = sql.match(new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`))?.[1];
    assert.ok(body, `no create table for ${table}`);
    const added = [...sql.matchAll(new RegExp(`alter table public\\.${table} add column (\\w+) `, 'g'))].map(m => m[1]);
    for (const f of fields) assert.ok(new RegExp(`^\\s+${f} `, 'm').test(body) || added.includes(f), `${table}.${f} is missing from the migrations`);
    const looped = [...sql.matchAll(/array\[([^\]]+)\] loop[\s\S]{0,600}?enable row level security/g)].some(m => m[1].includes(`'${table}'`));
    assert.ok(new RegExp(`alter table public\\.${table} enable row level security`).test(sql) || looped, `${table} needs row level security`);
  }
});

test('the connector uses exactly the app’s own rules (run node tools/sync-functions.mjs after changing them)', async () => {
  const { files, SHARED } = await import('../../tools/sync-functions.mjs');
  const { readFileSync } = await import('node:fs');
  for (const f of files()) {
    const copy = readFileSync(`${SHARED}/${f}`, 'utf8');
    assert.equal(copy.slice(copy.indexOf('\n') + 1), readFileSync(`js/${f}`, 'utf8'), `${f} differs from the app’s`);
  }
});

test('the live connector is allowed to read every table its tools ask for', () => {
  const index = readFileSync('supabase/functions/mcp/index.ts', 'utf8');
  const allowed = new Set([...index.match(/const TABLES = new Set\(\[([^\]]*)\]\)/)[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]));
  const src = readFileSync('supabase/functions/_shared/form/connector.js', 'utf8');
  const asked = new Set();
  for (const m of src.matchAll(/(?:load\(|_TABLES = )\[([^\]]*)\]/g)) for (const t of m[1].matchAll(/'([a-z_]+)'/g)) asked.add(t[1]);
  for (const t of asked) assert.ok(allowed.has(t), `${t} is read by the connector but not allowed in mcp/index.ts`);
});
