// node tools/workflow.mjs [dir]: walks the real job from an empty app, in the order you'd do it:
// import the catalogue, measurements and photo links, fetch product photos, add your own photos named by ID,
// find pieces, build a look, send a study, bring the reply back, log today's outfit.
// Made-up data only. Saves a screenshot per step and notes on anything that didn't go as expected.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';

const out = process.argv[2] || '/tmp/workflow';
mkdirSync(out, { recursive: true });
execFileSync('node', ['tools/build-preview.mjs', '.', 'preview.html']);
writeFileSync('preview-test.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n${readFileSync('preview.html', 'utf8')}`);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const TEE = 'tests/fixtures/made-up-tee.png';
await page.route('https://cdn.shopify.com/**', r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.concat([readFileSync(TEE), Buffer.from(r.request().url())]) }));
const url = pathToFileURL(resolve('preview-test.html')).href;
await page.goto(url);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('form:previewEmpty', '1'); });
await page.reload();

const dialog = page.locator('dialog[open]');
const save = () => dialog.locator('.sheet-foot .btn.primary').click();
const wait = ms => new Promise(r => setTimeout(r, ms));
const choose = async (button, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), button.click()]); await fc.setFiles(files); };
const notes = [];
let n = 0;
const texts = [];
const shot = async name => { n += 1; await wait(300); texts.push(`## ${name}\n${(await ((await dialog.count()) ? dialog : page.locator('body')).innerText()).replace(/\n{2,}/g, '\n')}`); await page.screenshot({ path: join(out, `${String(n).padStart(2, '0')}-${name}.png`), fullPage: !(await dialog.count()) }); };
async function step(name, fn) {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) { notes.push(`${name}: ${e.message.split('\n')[0]}`); console.log(`✗ ${name}: ${e.message.split('\n')[0]}`); await shot(`FAILED-${name.replace(/\W+/g, '-')}`).catch(() => {}); for (let i = 0; i < 4 && await dialog.count(); i += 1) await page.keyboard.press('Escape'); }
  if (errors.length) { notes.push(`${name}: page error ${errors.join(' / ')}`); errors.length = 0; }
}
const text = () => page.locator('body').innerText();
const importFile = async (kind, name, csv) => {
  await page.goto(`${url}#studio`);
  await page.locator('details.more-imports summary').click();
  await page.locator(`[data-action=open-import][data-kind=${kind}]`).click();
  await page.locator('#importFile').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await dialog.locator('[data-testid=dry-run]').waitFor();
};

const CATALOGUE = `ID,Name,Brand,Size,Colour,Status,Quantity,Price paid,Year,Key measurements,Alteration target,Product link,Notes,Season,Measurement source,Alteration status,Verification,Product code,Bought from,Vibes,Materials
TE-01,Heavy boxy tee,Linea Works,M,Black,Owned,1,$40,2025,,,https://cdn.shopify.com/s/files/made-up/tee.png,,,,,Confirmed,LW-100,Made-up Shop,"minimal, boxy",100% Cotton
TE-02,Ringer tee,Linea Works,M,White,Owned,1,$35,2025,,,,,,,,Confirmed,,,,
SH-01,Open-collar shirt,Harbour & Co,48,Ecru,Owned,1,$90,2024,,,,,,,,Confirmed,,,relaxed,"Shell: 55% Linen, 45% Cotton"
TR-01,Wide pleated trousers,Northfold,2,Charcoal,Owned,1,$160,2025,,,,,,,,Confirmed,NF-22,,"tailored, relaxed","Shell: 60% Wool, 40% Polyester / Lining: 100% Cotton"
DN-01,Straight jeans,Denimworks,31,Indigo,Owned,1,$120,2023,,,,,,,,Confirmed,,,,
JK-01,Chore jacket,Harbour & Co,M,Navy,Owned,1,$180,2024,,,,,,,,Confirmed,,,workwear,
FW-01,Leather derby,Stepwell,42,Black,Owned,1,$210,2024,,,,,,,,Confirmed,,,,
FW-02,Canvas sneaker,Stepwell,42,White,Arriving,1,$70,2026,,,,,,,,Unconfirmed,,,,
`;
const MEASURES = `ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note
TE-01,Pit to pit,56,cm,Laid flat,Listed,Brand size chart,,
TE-01,Body length,68,cm,High point shoulder,Mine,,2026-12-01,
TR-01,Waist,42,cm,Laid flat,Mine,,2026-12-01,
TR-01,Inseam,76,cm,Laid flat,Listed,Brand size chart,,
`;
const LINKS = `Reference ID,Garment IDs,Type,Path or URL,View
REF-0001,TE-01,Product photo,https://cdn.shopify.com/s/files/made-up/tee-front.png,Front
REF-0002,TE-01,Product photo,https://cdn.shopify.com/s/files/made-up/tee-back.png,Back
REF-0003,TR-01,Product photo,https://example.com/made-up/trousers.jpg,Front
`;

await step('empty app: first look', async () => { await page.goto(`${url}#closet`); await page.getByRole('heading', { name: 'Closet' }).waitFor(); await shot('empty-closet');
  await page.locator('main [data-action=open-import][data-kind=catalogue]').click(); await dialog.waitFor(); await page.keyboard.press('Escape'); });
await step('empty app: Studio and Looks', async () => { await page.goto(`${url}#studio`); await shot('empty-studio'); await page.goto(`${url}#looks`); await shot('empty-looks'); });

await step('import catalogue', async () => {
  await importFile('catalogue', 'my-catalogue.csv', CATALOGUE); await shot('catalogue-dry-run');
  const btn = (await dialog.locator('.sheet-foot .btn.primary').innerText()).trim();
  if (!/8/.test(btn)) notes.push(`catalogue import button says "${btn}"`);
  await save(); await dialog.waitFor({ state: 'detached' });
  await page.goto(`${url}#closet`); await page.locator('[data-testid=card]').first().waitFor(); await shot('closet-after-import');
});
await step('import measurements', async () => { await importFile('measurements', 'my-measurements.csv', MEASURES); await shot('measure-dry-run'); await save(); await dialog.waitFor({ state: 'detached' }); });
await step('import photo links', async () => { await importFile('references', 'my-links.csv', LINKS); await shot('links-dry-run'); await save(); await dialog.waitFor({ state: 'detached' }); });
await step('fetch product photos', async () => {
  await page.goto(`${url}#studio`); await page.locator('[data-action=fetch-all-photos]').waitFor(); await wait(2500); await page.locator('[data-action=fetch-all-photos]').scrollIntoViewIfNeeded(); await shot('settings-fetch');
  await page.locator('[data-action=fetch-all-photos]').click();
  await dialog.locator('[data-testid=fr-row] img').first().waitFor({ timeout: 20000 }); await wait(1500); await shot('fetch-review'); await save();
  await page.waitForFunction(() => /photos? saved/.test(document.querySelector('#toast')?.innerText || ''), null, { timeout: 30000 });
  notes.push(`after Fetch all, toast: "${await page.locator('#toast').innerText()}"`);
});
await step('my photos, a batch named by ID', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wf-'));
  const files = ['TE-01 on me front.png', 'TR-01_on-me_side.png', 'FW-01 product.png'].map((f, i) => { const p = join(dir, f); writeFileSync(p, Buffer.concat([readFileSync(TEE), Buffer.from(`wf-${i}`)])); return p; });
  await page.goto(`${url}#closet`);
  await page.locator('nav [data-action=add-garment]').click(); await dialog.waitFor(); await shot('add-menu');
  await choose(dialog.locator('[data-action=pick-photos][data-byname="1"]'), files);
  await dialog.locator('[data-testid=from-name]').first().waitFor({ timeout: 20000 }); await shot('named-batch');
  await save(); await dialog.waitFor({ state: 'detached', timeout: 30000 });
});
await step('closet with photos', async () => { await page.goto(`${url}#closet`); await wait(800); await shot('closet-with-photos'); });
await step('search "pants"', async () => {
  await page.locator('#closetSearch').fill('pants'); await wait(400);
  const ids = await page.locator('[data-testid=card] .card-id').allInnerTexts();
  notes.push(`"pants" finds: ${ids.join(', ')}`); await shot('search-pants'); await page.locator('#closetSearch').fill('');
});
await step('a piece: what is missing for studies', async () => { await page.goto(`${url}#g-TE-01`); await page.locator('h1.detail-title').waitFor(); await wait(800); await shot('piece-TE-01'); await page.goto(`${url}#g-JK-01`); await wait(500); await shot('piece-JK-01-bare'); });

await step('build a look', async () => {
  await page.goto(`${url}#looks`); await page.locator('[data-action=new-look]').click(); await dialog.waitFor();
  await page.locator('#lookName').fill('Navy and charcoal');
  for (const [role, id] of [['base', 'TE-01'], ['trousers', 'TR-01'], ['footwear', 'FW-01']]) {
    await dialog.locator(`.slot[data-role=${role}] [data-action=look-slot]`).click();
    await dialog.locator('.pick-cell', { hasText: id }).click(); await save();
  }
  await shot('look-builder');
  await dialog.locator('[data-action=look-save]').click(); await page.locator('[data-testid=look-pieces]').waitFor(); await shot('look-detail');
});
let brief = '';
await step('study the look with ChatGPT', async () => {
  await page.locator('[data-action=study-from-outfit]').click(); await dialog.locator('[data-testid=fs-ready]').waitFor(); await shot('study-setup');
  notes.push(`study checklist: ${(await dialog.locator('[data-testid=fs-ready]').innerText()).replace(/\s+/g, ' ')}`);
  await dialog.locator('[data-action=fs-create][data-to=chatgpt]').click();
  await page.locator('textarea.brief').waitFor({ state: 'attached', timeout: 15000 }); await wait(800); await shot('study-ready');
  brief = await page.locator('textarea.brief').inputValue(); writeFileSync(join(out, 'brief.txt'), brief);
  notes.push(`attachments ready: ${await page.locator('[data-testid=ov-files] img').count()}`);
});
await step('bring the reply back', async () => {
  const code = /(ST-\d{8}-\d{2})/.exec(brief)[1];
  const reply = JSON.stringify({ schema_version: 1, handoff_id: code.replace('ST', 'HO'), author: 'chatgpt', study_id: code,
    observations: [{ text: 'The wide leg reads balanced with the boxy tee.', evidence_type: 'concept_visualisation', garment_ids: ['TR-01'] }],
    variants: [{ client_id: 'v-a', label: 'A', limitations: 'Hem approximate' }], outfit_drafts: [{ client_id: 'v-a', name: 'Navy and charcoal A', items: [{ id: 'TE-01' }, { id: 'TR-01' }, { id: 'FW-01' }] }],
    pending_assets: [{ filename: 'render-a.png', type: 'render', variant: 'v-a' }] });
  // As in real life: close it, go to ChatGPT, come back later and find the study again.
  for (let i = 0; i < 4 && await dialog.count(); i += 1) await page.keyboard.press('Escape');
  await page.goto(`${url}#studio`); await wait(500); await shot('studio-after-sending');
  await page.locator(`[data-testid=waiting] [data-action=open-import-reply][data-study="${code}"]`).click(); await dialog.waitFor();
  await page.locator('#replyText').fill(reply); await page.locator('[data-action=reply-check]').click();
  await page.locator('[data-testid=reply-renders]').waitFor(); await choose(dialog.locator('[data-action=pick-renders]'), TEE);
  await dialog.locator('[data-testid=reply-renders] img').first().waitFor({ timeout: 15000 }); await shot('reply-check'); await save();
  await page.locator('[data-testid=variant]').waitFor({ timeout: 15000 }); await shot('study-with-render');
});
await step("log today's outfit", async () => {
  await page.goto(`${url}#closet`);
  await page.locator('nav [data-action=add-garment]').click(); await dialog.waitFor();
  await dialog.locator('[data-action=worn-today]').click(); await wait(400);
  await dialog.locator('[data-action=outfit-pick]').click(); await dialog.locator('#pickerSearch').waitFor();
  for (const id of ['TE-01', 'TR-01', 'FW-01']) await dialog.locator('.pick-cell', { hasText: id }).click();
  await save(); await wait(400); await shot('today-outfit');
  await dialog.locator('[data-action=outfit-save]').click(); await dialog.waitFor({ state: 'detached' });
  await wait(500); await shot('closet-after-wear');
});
await step('a piece with a link to save by hand, light and dark', async () => {
  await page.goto(`${url}#g-TR-01`); await page.locator('[data-testid=photo-links]').waitFor(); await shot('piece-TR-01-links');
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('piece-TR-01-links-dark');
  await page.goto(`${url}#looks`); await shot('looks-dark'); await page.emulateMedia({ colorScheme: 'light' });
});
await step('settings overview', async () => { await page.goto(`${url}#settings`); await wait(500); await shot('settings'); });

writeFileSync(join(out, 'notes.txt'), notes.join('\n'));
writeFileSync(join(out, 'text.md'), texts.join('\n\n'));
console.log(`\nNotes:\n${notes.join('\n')}`);
await browser.close();
