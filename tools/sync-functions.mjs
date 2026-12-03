// node tools/sync-functions.mjs: copies the app's own logic (js/core, js/config/app.js,
// js/data/tables.js) into supabase/functions/_shared/form, so the connector follows exactly the
// same rules as the app. A unit test fails if the copies drift.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const SHARED = 'supabase/functions/_shared/form';
export function files() {
  const out = readdirSync('js/core').filter(f => f.endsWith('.js')).map(f => `core/${f}`);
  return [...out, 'config/app.js', 'data/tables.js'];
}
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const dir of ['core', 'config', 'data']) { rmSync(join(SHARED, dir), { recursive: true, force: true }); mkdirSync(join(SHARED, dir), { recursive: true }); }
  for (const f of files()) writeFileSync(join(SHARED, f), `// Copied from js/${f} by tools/sync-functions.mjs. Edit the original, then run it again.\n${readFileSync(join('js', f), 'utf8')}`);
  console.log(`${files().length} files copied to ${SHARED}`);
}
