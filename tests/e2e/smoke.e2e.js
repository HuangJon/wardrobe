// Opens the built preview on a phone-size screen and walks every main flow like a person would,
// failing on any page error or sideways scrolling. Screenshots go to $SHOTS (if set), light and dark.
// CHROME_PATH can point at an installed Chrome when Playwright's own browser isn't available.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

execFileSync('node', ['tools/build-preview.mjs', '.', 'preview.html']);
writeFileSync('preview-test.html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n${readFileSync('preview.html', 'utf8')}`);
const shots = process.env.SHOTS;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const errors = [];
const fail = m => { throw new Error(m); };
/** Waits up to 3 seconds for something to become true; the data answers a moment after each change. */
async function eventually(check, message) {
  for (let i = 0; i < 60; i += 1) { if (await check()) return; await new Promise(r => setTimeout(r, 50)); }
  fail(message);
}
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const url = pathToFileURL(resolve('preview-test.html')).href;
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();

const shot = async name => {
  if (!shots) return;
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.screenshot({ path: `${shots}/${name}-${scheme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
};
const noSideways = async where => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  if (w > 390) fail(`${where} scrolls sideways (${w}px wide)`);
};
const dialog = page.locator('dialog[open]');
const save = () => dialog.locator('.sheet-foot .btn.primary').click();

/* ---------- Closet ---------- */
await page.getByRole('heading', { name: 'Closet' }).waitFor();
const cards = page.locator('[data-testid=card]');
await eventually(async () => (await cards.count()) > 10, 'The closet shows the example pieces');
if (!(await page.locator('.progress').innerText()).includes('complete')) fail('The progress panel shows how much is complete');
await noSideways('Closet');
await shot('closet');

await page.locator('[data-action=closet-group][data-key=bottoms]').click();
await eventually(async () => (await cards.count()) === 3, 'Bottoms filter shows the three owned bottoms');
await page.locator('[data-action=closet-gap][data-key=measurements]').click();
await eventually(async () => (await cards.count()) === 1, 'Only the cargo trousers still need measurements');
if (!(await cards.first().innerText()).includes('CG-01')) fail('CG-01 is the one needing measurements');
await page.locator('[data-action=closet-gap][data-key=measurements]').click();
await page.locator('[data-action=closet-group][data-key=all]').click();
await page.locator('#closetSearch').fill('derby');
await eventually(async () => (await cards.count()) === 1, 'Search finds the derby');
await page.locator('#closetSearch').fill('');
await page.locator('[data-action=closet-tab][data-key=arriving]').click();
await eventually(async () => (await cards.count()) === 3, 'Three pieces are arriving');
await page.locator('[data-action=closet-tab][data-key=past]').click();
await eventually(async () => (await cards.count()) === 1, 'One past piece');
await page.locator('[data-action=closet-tab][data-key=owned]').click();

/* ---------- Item: measurements, units, comparison ---------- */
await page.locator('[data-testid=card]', { hasText: 'TR-01' }).click();
await page.getByRole('heading', { name: 'Wide pleated trousers' }).waitFor();
const table = page.locator('.mtable');
if (!(await table.innerText()).includes('15.6″')) fail('Waist shows in inches: 395 mm → 15.6″');
await page.locator('.seg.mini [data-u=cm]').click();
await eventually(async () => (await table.innerText()).includes('39.5 cm'), 'Switching to cm shows 39.5 cm');
await page.locator('#compareWith').selectOption({ label: 'TR-02 Extra-wide gabardine trousers' });
await eventually(async () => (await page.locator('.crow').count()) >= 5, 'The comparison lists each measurement');
if (!(await page.locator('.crow', { hasText: 'Inseam' }).innerText()).includes('−1 cm')) fail('Inseam: 760 vs 770 mm is −1 cm');
await noSideways('Item');
await shot('item');
await page.locator('.seg.mini [data-u=in]').click();

/* ---------- Adding a measurement: the method is required ---------- */
await page.goto(`${url}#g-TE-03`);
await page.getByRole('heading', { name: 'Faded band-style tee' }).waitFor();
await page.locator('.btn', { hasText: 'Add a measurement' }).click();
await dialog.waitFor();
if (await page.locator('#mfDim').inputValue() !== 'chest_flat') fail('A new measurement starts with the first one still needed');
await page.locator('#mfValue').fill('22.5');
await page.locator('#mfMethod').selectOption('');
if (!(await page.locator('#mfSave').isDisabled())) fail('Saving needs the method');
if (!(await page.locator('#mfWhy').innerText()).includes('how it was measured')) fail('The reason shows beside the button');
await page.locator('#mfMethod').selectOption('flat');
if ((await page.locator('#mfSave').innerText()) !== 'Add my pit to pit 22.5″') fail(`The button says what it does, got "${await page.locator('#mfSave').innerText()}"`);
await shot('measure-form');
await page.locator('#mfValue').blur();
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await table.innerText()).includes('22.5″'), 'The new measurement shows');
// The method is remembered: the next pit-to-pit starts with "flat".
await page.locator('.mcell', { hasText: '22.5″' }).click();
await dialog.waitFor();
if (await page.locator('#mfMethod').inputValue() !== 'flat') fail('Editing keeps the method');
await page.locator('[data-action=mf-delete]').click();
await eventually(async () => !(await table.innerText()).includes('22.5″'), 'Deleting removes it');
await page.locator('#toast button', { hasText: 'Undo' }).click();
await eventually(async () => (await table.innerText()).includes('22.5″'), 'Undo brings it back');

/* ---------- Planning a change: never shown as done ---------- */
await page.locator('[data-action=add-alteration]').click();
await dialog.waitFor();
await page.locator('#afDesc').fill('Hem to 24″');
await page.locator('#afDim').selectOption('length');
await page.locator('#afTarget').fill('24');
if (!(await page.locator('#afSave').isDisabled())) fail('A target needs its method');
await page.locator('#afMethod').selectOption('high_point_shoulder');
await page.locator('#afTarget').blur();
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await page.locator('section', { hasText: 'Changes' }).innerText()).includes('Proposed'), 'The change shows as Proposed');

/* ---------- Editing a piece; text is always shown as text ---------- */
await page.locator('[data-action=edit-garment]').click();
await dialog.waitFor();
await page.locator('#gf-name').fill('<img src=x onerror="window.__xss=1">Tee');
await page.locator('#gf-name').blur();
await save();
await eventually(async () => (await page.locator('h1.detail-title').innerText()).includes('<img'), 'The name shows as typed, as text');
if (await page.evaluate(() => window.__xss)) fail('Typed HTML ran as code');

/* ---------- Import: dry run first, and running it twice adds nothing ---------- */
await page.goto(`${url}#settings`);
await page.locator('[data-action=open-import][data-kind=catalogue]').click();
await dialog.waitFor();
await page.locator('[data-action=import-example]').click();
const counts = async () => page.locator('[data-testid=dry-run]').innerText();
await eventually(async () => /2\s*new/.test(await counts()) && /1\s*changed/.test(await counts()) && /1\s*skipped/.test(await counts()), 'The dry run shows 2 new, 1 changed, 1 skipped');
await shot('import');
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()) !== 'Add 2 new and update 1') fail('The import button says exactly what happens');
await save();
await dialog.waitFor({ state: 'detached' });
await page.locator('[data-action=open-import][data-kind=catalogue]').click();
await page.locator('[data-action=import-example]').click();
await eventually(async () => /0\s*new/.test(await counts()) && /0\s*changed/.test(await counts()), 'The same file again changes nothing');
if (!(await dialog.locator('.sheet-foot .btn.primary').isDisabled())) fail('Nothing to import, so the button is off');
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });

/* ---------- A new piece gets the next free ID ---------- */
await page.locator('[data-action=add-garment]').click();
await dialog.waitFor();
await page.locator('#gfCat').selectOption('KN');
if (!(await page.locator('#gfNextId').innerText()).includes('KN-03')) fail('After KN-01 and the imported KN-02, the next knit is KN-03');
await page.locator('#gf-name').fill('Test cardigan');
if ((await page.locator('#gfSave').innerText()) !== 'Add KN-03 Test cardigan') fail('The add button names the new ID');
await page.locator('#gf-name').blur();
await save();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();
await page.locator('[data-action=remove-garment]').click();
await page.getByRole('heading', { name: 'Closet' }).waitFor();
await page.locator('#toast button', { hasText: 'Undo' }).click();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();

/* ---------- The data survives a reload ---------- */
await page.reload();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();
await page.goto(`${url}#closet`);
await page.locator('.progress').waitFor();
await shot('closet-after');

await browser.close();
if (errors.length) fail(`Page errors:\n${errors.join('\n')}`);
console.log('Smoke test passed');
