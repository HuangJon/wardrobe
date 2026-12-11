// Opens the built preview on a phone-size screen and walks every main flow like a person would,
// failing on any page error or sideways scrolling. Screenshots go to $SHOTS (if set), light and dark.
// CHROME_PATH can point at an installed Chrome when Playwright's own browser isn't available.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';
import { makeZip } from '../../js/core/zip.js';

execFileSync('node', ['tools/build-preview.mjs', '.', 'preview.html', '--test']);
writeFileSync('preview-test.html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n${readFileSync('preview.html', 'utf8')}`);
const shots = process.env.SHOTS;
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const errors = [];
const fail = async m => { try { await page.screenshot({ path: 'smoke-failure.png', fullPage: true }); } catch { /* no page yet */ } throw new Error(`${m}\n  at ${page.url()}${errors.length ? `\n  page errors: ${errors.join(' / ')}` : ''}`); };
/** Waits up to 3 seconds for something to become true; the data answers a moment after each change. */
async function eventually(check, message, seconds = 3) {
  for (let i = 0; i < seconds * 20; i += 1) { if (await check()) return; await new Promise(r => setTimeout(r, 50)); }
  await fail(message);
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
  if (w > 390) await fail(`${where} scrolls sideways (${w}px wide)`);
};
const dialog = page.locator('dialog[open]');
/** The open popup's text, or '' when none is open (never waits). */
const dialogText = () => dialog.textContent({ timeout: 200 }).catch(() => '');
/** Taps a button that opens the photo picker and chooses files in it, as a person would. */
const choose = async (button, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), button.click()]); await fc.setFiles(files); };
const save = () => dialog.locator('.sheet-foot .btn.primary').click();
/** Studio's one-table imports sit folded under Bring things in. */
const importTable = async kind => { const d = page.locator('details.more-imports'); if (!(await d.evaluate(e => e.open))) await d.locator('summary').click(); await page.locator(`[data-action=open-import][data-kind=${kind}]`).click(); };
/** The Closet's Filter popup: open it (if it isn't), and close it again. */
const filters = async () => { if (!(await page.locator('[data-testid=filter-sheet]').count())) { await page.locator('[data-testid=closet-filters]').click({ timeout: 10000 }).catch(async e => { await page.screenshot({ path: 'smoke-failure.png', fullPage: true }); throw e; }); await page.locator('[data-testid=filter-sheet]').waitFor(); } };
const filtersDone = async () => { if (await page.locator('[data-testid=filter-sheet]').count()) { await page.locator('[data-testid=filter-done]').click(); await page.locator('[data-testid=filter-sheet]').waitFor({ state: 'detached' }); } };
/** Sets the Photos filter in the popup and closes it. */
const photoFilter = async v => { await filters(); await page.locator('[data-testid=photo-filter]').selectOption(v); await filtersDone(); };

/* ---------- Closet ---------- */
await page.getByRole('heading', { name: 'Closet' }).waitFor();
const cards = page.locator('[data-testid=card]');
await eventually(async () => (await cards.count()) > 10, 'The closet shows the example pieces');
if (!(await page.locator('.progress').innerText()).includes('complete')) await fail('The progress panel shows how much is complete');
await noSideways('Closet');
await shot('closet');

await page.locator('[data-action=closet-group][data-key=bottoms]').click();
await eventually(async () => (await cards.count()) === 3, 'Bottoms filter shows the three owned bottoms');
await filters();
await page.locator('[data-action=closet-gap][data-key=measurements]').click();
if (!/Show 1 piece$/.test((await page.locator('[data-testid=filter-done]').innerText()).trim())) await fail('The popup says how many pieces it will show');
await shot('closet-filters');
await filtersDone();
await eventually(async () => (await cards.count()) === 1, 'Only the cargo trousers still need measurements');
if (!/Needs measurements/.test(await page.locator('[data-testid=filters-on]').innerText())) await fail('The filter that is on shows under the kinds, to take off');
if (!(await cards.first().innerText()).includes('CG-01')) await fail('CG-01 is the one needing measurements');
await page.locator('[data-testid=filters-on] [data-key=gap]').click();
await page.locator('[data-action=closet-group][data-key=all]').click();
await page.locator('#closetSearch').fill('derby');
await eventually(async () => (await cards.count()) === 1, 'Search finds the derby');
await page.locator('#closetSearch').fill('');
await page.locator('[data-action=closet-tab][data-key=arriving]').click();
await eventually(async () => (await cards.count()) === 3, 'Three pieces are arriving');
await page.locator('[data-action=closet-tab][data-key=past]').click();
await eventually(async () => (await cards.count()) === 1, 'One past piece');
await page.locator('[data-action=closet-tab][data-key=owned]').click();

/* ---------- Returning to Closet preserves browsing position ---------- */
await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
const closetY = await page.evaluate(() => window.scrollY);
if (closetY <= 0) await fail('Closet has a scrollable list for the navigation test');
await cards.last().click();
await eventually(() => Promise.resolve(/^#g-/.test(new URL(page.url()).hash)), 'Opening a piece navigates to its detail');
await page.goBack();
await page.getByRole('heading', { name: 'Closet' }).waitFor();
await eventually(async () => Math.abs((await page.evaluate(() => window.scrollY)) - closetY) < 3, 'Back restores Closet scroll position');
await page.evaluate(() => window.scrollTo(0, 0));

/* ---------- Item: measurements, units, comparison ---------- */
await page.locator('[data-testid=card]', { hasText: 'TR-01' }).click();
await page.getByRole('heading', { name: 'Wide pleated trousers' }).waitFor();
const table = page.locator('.mtable');
if (!(await table.innerText()).includes('15.6″')) await fail('Waist shows in inches: 395 mm → 15.6″');
await page.locator('.seg.mini [data-u=cm]').click();
await eventually(async () => (await table.innerText()).includes('39.5 cm'), 'Switching to cm shows 39.5 cm');
await page.locator('[data-testid=compare-pick]').click();
await page.locator('#pickerSearch').fill('gabardine');
await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: 'TR-02' }).click(); // one choice: picking it is enough
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await page.locator('[data-testid=compare-table] .cmp-row:not(.head)').count()) >= 5, 'The comparison lists each measurement');
const inseamRow = await page.locator('[data-testid=compare-table] .cmp-row', { hasText: 'Inseam' }).innerText();
if (!inseamRow.includes('−1 cm') || !inseamRow.includes('76 cm') || !inseamRow.includes('77 cm')) await fail(`Inseam shows both readings and the difference: ${inseamRow}`);
await shot('compare');
// Fit reference: TR-01 is the reference for its inseam; TR-02 then shows against it.
await page.locator('[data-testid=ref-choose]').click();
await dialog.locator('[data-testid=ref-dims] input[data-dim=inseam]').check();
await dialog.locator('[data-testid=ref-save]').click();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => /TR-01 is your reference for inseam/.test(await page.locator('#toast').innerText()), 'Choosing a reference says so');
await eventually(async () => /reference for inseam/.test(await page.locator('[data-testid=fit-refs]').innerText()), 'The piece says it is a reference');
await page.goto(`${url}#g-TR-02`);
await page.locator('[data-testid=ref-table]').waitFor();
const refRow = await page.locator('[data-testid=ref-table] .cmp-row', { hasText: 'Inseam' }).innerText();
if (!/TR-01/.test(refRow) || !/1 cm longer/.test(refRow)) await fail(`TR-02 is shown against the inseam reference: ${refRow}`);
await shot('fit-reference');
await page.goto(`${url}#g-TR-01`);
await page.getByRole('heading', { name: 'Wide pleated trousers' }).waitFor();
await noSideways('Item');
await shot('item');
await page.locator('.seg.mini [data-u=in]').click();

/* ---------- Adding a measurement: the method is required ---------- */
await page.goto(`${url}#g-TE-03`);
await page.getByRole('heading', { name: 'Faded band-style tee' }).waitFor();
await page.locator('.btn', { hasText: 'Add one measurement' }).click();
await dialog.waitFor();
if (await page.locator('#mfDim').inputValue() !== 'chest_flat') await fail('A new measurement starts with the first one still needed');
await page.locator('#mfValue').fill('22.5');
await page.locator('#mfMethod').selectOption('');
if (!(await page.locator('#mfSave').isDisabled())) await fail('Saving needs the method');
await eventually(() => page.locator('.head-save').isDisabled(), 'Header Save is disabled when the method is missing');
if (!(await page.locator('#mfWhy').innerText()).includes('how it was measured')) await fail('The reason shows beside the button');
await page.locator('#mfMethod').selectOption('flat');
await eventually(() => page.locator('.head-save').isEnabled(), 'Header Save becomes enabled after entering the method');
if ((await page.locator('#mfSave').innerText()) !== 'Add my pit to pit 22.5″') await fail(`The button says what it does, got "${await page.locator('#mfSave').innerText()}"`);
await shot('measure-form');
await page.locator('#mfValue').blur();
// A measurement write can fail too: retain the exact reading, method and unit.
await page.evaluate(() => {
  const A = window.__FORM_TEST_STATE__;
  const original = A.backend.apply;
  A.backend.apply = async () => { A.backend.apply = original; throw new Error('Simulated measurement failure'); };
});
await save();
await eventually(async () => /didn’t save/.test(await page.locator('#mfWhy').innerText()), 'Measurement failure remains visible');
if (await page.locator('#mfValue').inputValue() !== '22.5' || await page.locator('#mfMethod').inputValue() !== 'flat') await fail('Measurement draft survives failure');
await eventually(() => page.locator('#mfSave').isEnabled(), 'Measurement retry is available');
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await table.innerText()).includes('22.5″'), 'The new measurement shows');
// The method is remembered: the next pit-to-pit starts with "flat".
await page.locator('.mcell', { hasText: '22.5″' }).click();
await dialog.waitFor();
if (await page.locator('#mfMethod').inputValue() !== 'flat') await fail('Editing keeps the method');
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
if (!(await page.locator('#afSave').isDisabled())) await fail('A target needs its method');
await page.locator('#afMethod').selectOption('high_point_shoulder');
await page.locator('#afTarget').blur();
// A typed plan survives Escape, tapping outside and leaving the screen when you choose to keep it.
page.once('dialog', d => d.dismiss());
await page.keyboard.press('Escape');
if (!(await dialog.isVisible()) || await page.locator('#afDesc').inputValue() !== 'Hem to 24″') await fail('Cancelling Escape keeps the alteration draft');
page.once('dialog', d => d.dismiss());
await page.evaluate(() => document.getElementById('dlg').click()); // a tap on the dimmed backdrop
if (!(await dialog.isVisible()) || await page.locator('#afDesc').inputValue() !== 'Hem to 24″') await fail('Cancelling a tap outside keeps the alteration draft');
const pieceHash = new URL(page.url()).hash;
page.once('dialog', d => d.dismiss());
await page.evaluate(() => { location.hash = '#looks'; });
await eventually(async () => new URL(page.url()).hash === pieceHash, 'Cancelling leaving the screen stays on the piece');
if (!(await dialog.isVisible()) || await page.locator('#afDesc').inputValue() !== 'Hem to 24″') await fail('Cancelling leaving the screen keeps the alteration draft');
// A failed save keeps the popup and what was typed; a second tap while saving does nothing.
await page.evaluate(() => {
  const A = window.__FORM_TEST_STATE__;
  const original = A.backend.apply;
  window.__applyCalls = 0;
  A.backend.apply = async () => {
    window.__applyCalls += 1;
    A.backend.apply = original;
    await new Promise(resolve => { window.__rejectSave = resolve; });
    throw new Error('Simulated write failure');
  };
});
await save();
await eventually(() => page.locator('#afSave').isDisabled(), 'Saving the alteration disables the button');
await page.locator('#afSave').click({ force: true }).catch(() => {});
await page.evaluate(() => window.__rejectSave());
await eventually(async () => /still here/.test(await page.locator('#toast').innerText()), 'A failed alteration save says the draft is kept');
if (!(await dialog.isVisible()) || await page.locator('#afDesc').inputValue() !== 'Hem to 24″') await fail('A failed save keeps the alteration draft');
if (await page.evaluate(() => window.__applyCalls) !== 1) await fail('A second tap while saving doesn’t save twice');
await eventually(async () => !(await page.locator('#afSave').isDisabled()), 'After a failed save you can try again');
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await page.locator('section', { hasText: 'Alterations' }).innerText()).includes('Proposed'), 'The alteration shows as Proposed');
if ((await page.locator('section', { hasText: 'Alterations' }).innerText()).split('Hem to 24″').length !== 2) await fail('Retrying after a failure saves the alteration once');

/* ---------- Editing a piece; text is always shown as text ---------- */
await page.locator('[data-action=edit-garment]').click();
await dialog.waitFor();
// Dirty drafts must survive a cancelled dismissal.
await page.locator('#gf-name').fill('Unsaved test name');
page.once('dialog', d => d.dismiss());
await page.keyboard.press('Escape');
if (!(await dialog.isVisible()) || await page.locator('#gf-name').inputValue() !== 'Unsaved test name') await fail('Cancelling Escape retains the garment draft');
page.once('dialog', d => d.dismiss());
await dialog.locator('[data-action=sheet-back]').click();
if (!(await dialog.isVisible()) || await page.locator('#gf-name').inputValue() !== 'Unsaved test name') await fail('Cancelling Back retains the garment draft');
page.once('dialog', d => d.accept());
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });
await page.locator('[data-action=edit-garment]').click();
await dialog.waitFor();
// Simulate a rejected backend write while the real repository and editor run.
await page.locator('#gf-name').fill('Retry test name');
await page.evaluate(() => {
  const A = window.__FORM_TEST_STATE__;
  const original = A.backend.apply;
  A.backend.apply = async () => {
    A.backend.apply = original;
    await new Promise(resolve => { window.__rejectSave = resolve; });
    throw new Error('Simulated write failure');
  };
});
await page.locator('#gf-name').blur();
await save();
await eventually(() => page.locator('#gfSave').isDisabled(), 'Pending save disables submission');
await page.keyboard.press('Escape');
if (!(await dialog.isVisible())) await fail('Pending save cannot be dismissed');
await page.evaluate(() => window.__rejectSave());
await eventually(async () => /didn’t save/.test(await page.locator('#gfWhy').innerText()), 'Failed save reports a persistent error');
if (await page.locator('#gf-name').inputValue() !== 'Retry test name') await fail('Failed save retains draft');
if (await page.locator('#gfSave').isDisabled()) await fail('Failed save allows retry');
await save();
await dialog.waitFor({ state: 'detached' });
await page.getByRole('heading', { name: 'Retry test name' }).waitFor();
await page.locator('[data-action=edit-garment]').click();
await page.locator('#gf-name').fill('Stale draft');
await page.evaluate(async () => {
  const A = window.__FORM_TEST_STATE__;
  const g = A.repo.data.garments.find(g => g.catalogue_id === 'TE-03');
  await A.backend.apply({ update: [{ table: 'garments', id: g.id, revision: g.revision, fields: { name: 'Concurrent edit' } }] });
  await A.repo.load();
});
await page.locator('#gf-name').blur();
await save();
await eventually(async () => /changed elsewhere/.test(await page.locator('#gfWhy').innerText()), 'Stale edit is refused');
if (await page.locator('#gf-name').inputValue() !== 'Stale draft') await fail('Conflict retains draft');
if (!(await page.locator('h1.detail-title').innerText()).includes('Concurrent edit')) await fail('Concurrent edit was not overwritten');
page.once('dialog', d => d.accept());
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });
await page.locator('[data-action=edit-garment]').click();
await dialog.waitFor();
await page.locator('#gf-name').fill('<img src=x onerror="window.__xss=1">Tee');
await page.locator('#gf-name').blur();
await save();
await eventually(async () => (await page.locator('h1.detail-title').innerText()).includes('<img'), 'The name shows as typed, as text');
if (await page.evaluate(() => window.__xss)) await fail('Typed HTML ran as code');

/* ---------- Import: dry run first, and running it twice adds nothing ---------- */
await page.goto(`${url}#studio`);
await importTable('catalogue');
await dialog.waitFor();
await page.locator('[data-action=import-example]').click();
const counts = async () => page.locator('[data-testid=dry-run]').innerText();
await eventually(async () => /2\s*new/.test(await counts()) && /1\s*changed/.test(await counts()) && /1\s*skipped/.test(await counts()), 'The dry run shows 2 new, 1 changed, 1 skipped');
await shot('import');
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()) !== 'Add 2 new and update 1') await fail('The import button says exactly what happens');
await save();
await dialog.waitFor({ state: 'detached' });
await importTable('catalogue');
await page.locator('[data-action=import-example]').click();
await eventually(async () => /0\s*new/.test(await counts()) && /0\s*changed/.test(await counts()), 'The same file again changes nothing');
if (!(await dialog.locator('.sheet-foot .btn.primary').isDisabled())) await fail('Nothing to import, so the button is off');
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });

/* ---------- A new piece gets the next free ID ---------- */
await page.locator('[data-action=add-garment]').click();
await dialog.waitFor();
await shot('add-menu');
await page.locator('[data-action=add-garment-form]').click();
await page.locator('#gfCat').selectOption('KN');
if (!(await page.locator('#gfNextId').innerText()).includes('KN-03')) await fail('After KN-01 and the imported KN-02, the next knit is KN-03');
await page.locator('#gf-name').fill('Test cardigan');
if ((await page.locator('#gfSave').innerText()) !== 'Add KN-03 Test cardigan') await fail('The add button names the new ID');
await page.locator('#gf-name').blur();
await save();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();
await page.locator('[data-action=remove-garment]').click();
await page.getByRole('heading', { name: 'Closet' }).waitFor();
await page.locator('#toast button', { hasText: 'Undo' }).click();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();
// The same thing again: it says you may already have it, in the form; the next press adds it on purpose.
await page.locator('[data-action=add-garment]').click();
await page.locator('[data-action=add-garment-form]').click();
await page.locator('#gfCat').selectOption('KN');
await page.locator('#gf-name').fill('Test cardigan');
await page.locator('#gf-name').blur();
await save();
await dialog.locator('[data-testid=gf-duplicate]').waitFor();
if (!/KN-03 Test cardigan/.test(await dialog.locator('[data-testid=gf-duplicate]').innerText())) await fail('The warning names the piece you may already have');
if (!/^Add KN-04 anyway/.test(await page.locator('#gfSave').innerText())) await fail(`The button says it adds a separate piece: ${await page.locator('#gfSave').innerText()}`);
await shot('add-duplicate-warning');
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => (await page.locator('header .label').first().innerText().catch(() => '')).includes('KN-04'), 'Added anyway, as KN-04');
await page.locator('[data-action=remove-garment]').click();
await page.getByRole('heading', { name: 'Closet' }).waitFor();

/* ---------- Photos: resized on the device, stored once, linked to several pieces ---------- */
const TROUSERS = 'tests/fixtures/made-up-trousers.jpg', TEE = 'tests/fixtures/made-up-tee.png';
// Photos take their day from the file's date: make the fixtures "taken now" so the run doesn't depend on the clock.
for (const f of [TROUSERS, TEE]) utimesSync(f, new Date(), new Date());
await page.goto(`${url}#g-TR-01`);
await page.getByRole('heading', { name: 'Wide pleated trousers' }).waitFor();
{
  // New data arriving while the picker is open redraws the page; the choice must survive it.
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-testid=add-photos] [data-action=pick-photos]').click()]);
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await page.getByRole('heading', { name: 'Wide pleated trousers' }).waitFor();
  await fc.setFiles([TROUSERS, TEE]);
}
await dialog.waitFor();
const newPhotos = dialog.locator('[data-testid=new-photo]');
await eventually(async () => (await newPhotos.count()) === 2, 'Both chosen photos are ready to describe', 15);
if (!(await newPhotos.first().innerText()).includes('1200×1600')) await fail('A 1500×2000 photo is resized to 1200×1600, whole');
await page.locator('#np-type-0').selectOption('flat_lay');
{
  // Which pieces a photo shows: the searchable picker, not a long list of IDs.
  await dialog.locator('[data-testid=np-choose]').nth(1).click();
  await page.locator('#pickerSearch').fill('fitted heavy');
  await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: 'TE-01' }).click();
  if (!(await dialog.locator('[data-testid=picker-chosen]').innerText()).includes('Fitted heavy tee')) await fail('The picker lists what’s chosen, by name');
  await dialog.locator('[data-action=picker-done]').click();
  await eventually(async () => (await dialog.locator('[data-testid=new-photo]').nth(1).locator('[data-testid=chosen-piece]').allInnerTexts()).some(t => t.includes('Fitted heavy tee') && t.includes('TE-01')), 'The photo shows its pieces by name, with the ID beside');
}
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()) !== 'Add 2 photos to TR-01') await fail(`The button says what will happen: ${await dialog.locator('.sheet-foot .btn.primary').innerText()}`);
await shot('add-photos');
await save();
await dialog.waitFor({ state: 'detached' });
const thumbs = page.locator('.thumb');
await eventually(async () => (await thumbs.count()) === 2, 'TR-01 shows its two new photos');
await eventually(async () => page.locator('.pic-hero img').evaluate(i => i.complete && i.naturalWidth === 1200), 'The main photo shows the stored 1200 px copy');
if (!(await thumbs.allInnerTexts()).some(t => t.includes('REF-0003'))) await fail('New photos continue the reference IDs');
// The big photo steps through the saved ones: arrows, swipe and the keyboard.
await eventually(async () => (await page.locator('[data-testid=hero-count]').innerText().catch(() => '')) === '1 / 2', 'The big photo says 1 of 2');
const heroAlt = () => page.locator('.pic-hero img').getAttribute('alt');
const firstAlt = await heroAlt();
await page.locator('.hero-arrow.next').click();
await eventually(async () => (await page.locator('[data-testid=hero-count]').innerText()) === '2 / 2' && (await heroAlt()) !== firstAlt, 'The next arrow shows the second photo');
await page.locator('.hero-arrow.next').click();
await eventually(async () => (await page.locator('[data-testid=hero-count]').innerText()) === '1 / 2', 'It wraps round to the first');
{
  const box = await page.locator('[data-testid=hero]').boundingBox();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 5 }); await page.mouse.up();
}
await eventually(async () => (await page.locator('[data-testid=hero-count]').innerText()) === '2 / 2', 'Swiping left shows the next photo');
if (await dialog.count()) await fail('A swipe doesn’t open the photo');
await page.keyboard.press('ArrowLeft');
await eventually(async () => (await page.locator('[data-testid=hero-count]').innerText()) === '1 / 2', 'The left arrow key goes back');
await page.locator('.pic-hero').click();
const lb = page.locator('#lightbox:not([hidden])');
await lb.waitFor();
if ((await lb.locator('[data-testid=lb-count]').innerText()) !== '1 / 2') await fail('Tapping the photo opens it full screen at that photo');
await eventually(async () => lb.locator('.lb-img').evaluate(i => i.complete && i.naturalWidth === 1200).catch(() => false), 'The full-screen photo shows');
await lb.locator('[data-lb=next]').click();
await eventually(async () => (await lb.locator('[data-testid=lb-count]').innerText()) === '2 / 2', 'Arrows move through the photos full screen');
await shot('lightbox');
{
  // It opens whole: the photo fits inside the screen, not cropped or zoomed.
  const inside = async () => lb.evaluate(el => { const s = el.querySelector('[data-lb-stage]').getBoundingClientRect(), i = el.querySelector('.lb-img').getBoundingClientRect(); return i.width > 50 && i.left >= s.left - 1 && i.right <= s.right + 1 && i.top >= s.top - 1 && i.bottom <= s.bottom + 1; });
  await eventually(inside, 'The photo opens whole, fitted to the screen');
  const width = () => lb.locator('.lb-img').evaluate(i => i.getBoundingClientRect().width);
  const w0 = await width();
  await lb.locator('[data-testid=lb-in]').click();
  await eventually(async () => (await width()) > w0 * 1.4, '+ zooms in');
  if (!(await lb.locator('[data-testid=lb-fit]').innerText()).includes('%')) await fail('Zoomed in, the Fit button shows how far');
  const left = () => lb.locator('.lb-img').evaluate(i => i.getBoundingClientRect().left);
  const l0 = await left();
  const st = await lb.locator('[data-lb-stage]').boundingBox();
  await page.mouse.move(st.x + st.width / 2, st.y + st.height / 2); await page.mouse.down();
  await page.mouse.move(st.x + st.width / 2 + 60, st.y + st.height / 2 + 10, { steps: 6 }); await page.mouse.up();
  await eventually(async () => Math.abs((await left()) - l0) > 20, 'Dragging moves around a zoomed photo');
  if ((await lb.locator('[data-testid=lb-count]').innerText()) !== '2 / 2') await fail('Dragging a zoomed photo doesn’t flip to another');
  await lb.locator('[data-testid=lb-fit]').click();
  await eventually(inside, 'Fit shows the whole photo again');
  await lb.locator('[data-lb-stage]').dblclick({ position: { x: st.width / 3, y: st.height / 3 } });
  await eventually(async () => (await lb.locator('.lb-stage.zoomed').count()) === 1, 'Double-tap zooms in');
  await lb.locator('[data-lb-stage]').dblclick();
  await eventually(inside, 'Double-tap again goes back to the whole photo');
  await page.mouse.move(st.x + st.width / 2, st.y + st.height / 2);
  await page.mouse.wheel(0, -400);
  await eventually(async () => (await lb.locator('.lb-stage.zoomed').count()) === 1, 'The scroll wheel zooms');
  await page.keyboard.press('0');
  await eventually(inside, '0 goes back to the whole photo');
  await lb.locator('[data-lb-stage]').click({ position: { x: 20, y: 20 } });
  await eventually(async () => lb.evaluate(el => el.classList.contains('lb-bare')), 'One tap hides the bars to see the photo alone');
  await lb.locator('[data-lb-stage]').click({ position: { x: 20, y: 20 } });
  await eventually(async () => lb.evaluate(el => !el.classList.contains('lb-bare')), 'Another tap brings them back');
}
await page.keyboard.press('Escape');
await lb.waitFor({ state: 'detached' }).catch(() => {});
if (await page.locator('#lightbox:not([hidden])').count()) await fail('Escape closes the full-screen view');
await page.locator('.thumb').nth(1).click();
await lb.waitFor();
await lb.locator('[data-lb=details]').click();
await dialog.waitFor();
await page.keyboard.press('Escape');
await noSideways('Item with photos');
await shot('item-photos');

/* ---------- Photos of me to add: mark a piece, find it, add one outfit photo, the mark clears ---------- */
await page.goto(`${url}#g-JK-01`);
await page.locator('[data-testid=photo-mark]').click();
await page.locator('[data-testid=photo-marked]').waitFor();
if (!(await page.locator('[data-testid=photo-marked]').innerText()).includes('Photo of me to add')) await fail('The piece says it has a photo of me to add');
await page.goto(`${url}#closet`);
await page.locator('[data-testid=needs-to-add]').waitFor();
if (!/1 piece with a photo of me to add/.test(await page.locator('[data-testid=needs-to-add]').innerText())) await fail('Needs you counts the pieces with a photo of me to add');
await page.locator('[data-testid=needs-to-add] button').click();
await eventually(async () => /Photos of me to add/.test(await page.locator('[data-testid=filters-on]').innerText().catch(() => '')), 'Show opens the Photos of me to add list');
await eventually(async () => (await page.locator('[data-testid=card] .card-id').allInnerTexts()).join() === 'JK-01', 'Only the marked piece is listed');
await filters();
if (!(await page.locator('[data-testid=photo-filter] option[value=not_on_me]').count())) await fail('The photo filter can show pieces with no photo of me yet');
if ((await page.locator('[data-testid=to-add-chip]').getAttribute('aria-pressed')) !== 'true') await fail('The Photos of me to add chip is on');
await filtersDone();
await page.locator('[data-testid=to-add-help]').waitFor();
await shot('photos-to-add');
{
  const dir = mkdtempSync(join(tmpdir(), 'form-outfit-'));
  const outfit = join(dir, 'outfit.png');
  writeFileSync(outfit, Buffer.concat([readFileSync(TEE), Buffer.from('made-up-outfit-photo')]));
  await choose(page.locator('[data-testid=to-add-help] [data-action=pick-photos]'), [outfit]);
}
await dialog.waitFor();
await eventually(async () => (await dialog.locator('[data-testid=new-photo]').count()) === 1, 'The outfit photo is ready to describe', 15);
if (await dialog.locator('#np-type-0').inputValue() !== 'outfit') await fail('From the list, it’s added as an outfit photo');
await dialog.locator('[data-testid=np-choose]').click();
await eventually(async () => (await dialog.locator('.picker [data-action=picker-quick][data-key=to_add]').getAttribute('aria-pressed')) === 'true', 'The picker starts on the pieces marked to add');
await eventually(async () => (await dialog.locator('[data-testid=picker-grid] .pick-cell').count()) === 1, 'Only the marked piece shows at first');
await shot('picker-to-add');
await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: 'JK-01' }).click();
await dialog.locator('[data-action=picker-done]').click();
await dialog.locator('[data-testid=chosen-piece]').waitFor();
await shot('add-outfit-photo');
await save();
await dialog.waitFor({ state: 'detached' });
await eventually(async () => !(await page.locator('[data-testid=needs-to-add]').count()), 'Adding the photo takes the piece off the list', 20);
await page.goto(`${url}#g-JK-01`);
await page.locator('[data-testid=photos] .thumb[data-group=outfit]').first().waitFor({ timeout: 20000 });
if (await page.locator('[data-testid=photo-marked]').count()) await fail('The piece no longer says it has a photo to add');
// The photo's own popup picks pieces the same way, and opens full screen.
await page.locator('[data-testid=photos] .thumb[data-group=outfit]').first().click();
await page.locator('#lightbox:not([hidden])').waitFor();
await page.locator('#lightbox [data-lb=details]').click();
await dialog.waitFor();
await dialog.locator('[data-testid=chosen-piece]').first().waitFor();
await dialog.locator('[data-testid=ph-view]').click();
await page.locator('#lightbox:not([hidden])').waitFor();
await page.keyboard.press('Escape');
await page.locator('#lightbox').waitFor({ state: 'hidden' });
// The view a photo shows of a piece can be changed in place.
await dialog.locator('[data-testid=ph-link-view]').first().selectOption('back');
await eventually(async () => /View set to Back/.test(await page.locator('#toast').innerText()), 'Changing a photo’s view says so');
await eventually(async () => await dialog.locator('[data-testid=ph-link-view]').first().inputValue() === 'back', 'The new view sticks');
await dialog.locator('[data-testid=ph-link-view]').first().evaluate(el => el.scrollIntoView({ block: 'center' }));
await shot('photo-view');
// A note on how it wore: about something, for the piece in it; it shows on the piece too.
await dialog.locator('[data-testid=wn-open]').click();
await dialog.locator('#wnAbout').selectOption('length');
await dialog.locator('#wnText').fill('Ends just below the hoodie');
await dialog.locator('[data-testid=wn-save]').click();
await eventually(async () => (await dialog.locator('[data-testid=wear-note]').count()) === 1, 'The note is added to the photo');
if (!/Length[\s\S]*Ends just below the hoodie[\s\S]*JK-01/.test(await dialog.locator('[data-testid=wear-notes]').innerText())) await fail('The note says what it’s about and which piece');
await eventually(async () => /Ends just below the hoodie/.test(await page.locator('main [data-testid=worn-notes]').innerText().catch(() => '')), 'The piece lists the note under How it’s worn');
await shot('wear-note');
// Approving locks it: can't be deleted or re-kinded until unapproved.
await dialog.locator('[data-testid=ph-approve-open]').click();
await dialog.locator('#phApLabel').fill('JK-01 worn V1');
await dialog.locator('[data-testid=ph-approve-save]').click();
await dialog.locator('[data-testid=ph-approved]').waitFor();
if (!(await dialog.locator('[data-testid=ph-delete]').isDisabled()) || !(await dialog.locator('#phType').isDisabled())) await fail('An approved reference can’t be deleted or re-kinded');
if (!/approved reference\. Unapprove it first/.test(await dialog.locator('[data-testid=ph-uses]').innerText())) await fail('It says why it can’t be deleted');
await shot('photo-approved');
await dialog.locator('[data-testid=ph-unapprove]').click();
await dialog.locator('[data-testid=ph-approve-open]').waitFor();
if (await dialog.locator('[data-testid=ph-delete]').isDisabled()) await fail('Unapproved, it can be deleted again');
// × takes it off one piece only; Delete says everything it would take it off.
if (!/used on 1 piece/.test(await dialog.locator('[data-testid=ph-uses]').innerText())) await fail('The photo says what deleting it takes it off');
await dialog.locator('[data-action=ph-unlink]').first().click();
await eventually(async () => /Removed JK-01 from this photo/.test(await page.locator('#toast').innerText()), 'Taking it off one piece says so');
if (!(await dialog.isVisible()) || /piece/.test(await dialog.locator('[data-testid=ph-uses]').innerText())) await fail('The photo stays, on no piece');
await page.locator('#toast button', { hasText: 'Undo' }).click();
await eventually(async () => /used on 1 piece/.test(await dialog.locator('[data-testid=ph-uses]').innerText()), 'Undo puts it back on the piece');
await shot('photo-delete');
// Tidy up so the studies below count the same photos as before.
await dialog.locator('[data-action=ph-delete]').click();
await dialog.waitFor({ state: 'detached' }).catch(() => {});
await eventually(async () => /Deleted REF-\d+ from 1 piece/.test(await page.locator('#toast').innerText()), 'Deleting says what it took the photo off');
// Several at once from Select.
await page.goto(`${url}#closet`);
await photoFilter('');
await page.locator('[data-testid=select-toggle]').click();
await page.locator('[data-testid=card]').nth(0).click();
await page.locator('[data-testid=card]').nth(1).click();
await page.locator('[data-testid=bulk-open]').click();
await dialog.locator('[data-testid=bulk-to-add]').selectOption('yes');
await eventually(async () => (await dialog.locator('[data-testid=bulk-save]').innerText()).trim() === 'Change 2 pieces', 'Marking two pieces at once');
await dialog.locator('[data-testid=bulk-save]').click();
await eventually(async () => /2 pieces with a photo of me to add/.test(await page.locator('[data-testid=needs-to-add]').innerText().catch(() => '')), 'Both are on the list');
await page.locator('#toast button', { hasText: 'Undo' }).click();
await eventually(async () => !(await page.locator('[data-testid=needs-to-add]').count()), 'Undo takes the marks back off');

// The second photo shows TE-01 too, stored once.
await page.goto(`${url}#g-TE-01`);
await page.getByRole('heading', { name: 'Fitted heavy tee' }).waitFor();
await eventually(async () => (await thumbs.count()) === 1, 'The shared photo shows on TE-01 as well');
await thumbs.first().click();
await page.locator('#lightbox:not([hidden]) [data-lb=details]').click();
await dialog.waitFor();
await dialog.locator('[data-testid=chosen-piece]', { hasText: 'TE-01' }).locator('[data-action=ph-unlink]').click();
await eventually(async () => (await dialog.locator('[data-testid=chosen-piece]', { hasText: 'TE-01' }).count()) === 0, 'Removing TE-01 from the photo');
await page.locator('#toast button', { hasText: 'Undo' }).click();
await eventually(async () => (await dialog.locator('[data-testid=chosen-piece]', { hasText: 'TE-01' }).count()) === 1, 'Undo puts the link back');
await page.keyboard.press('Escape');

// The same file again is linked, not stored twice; a placeholder reference gets its file.
await dialog.waitFor({ state: 'detached' });
await page.goto(`${url}#g-TR-02`);
await page.getByRole('heading', { name: 'Extra-wide gabardine trousers' }).waitFor();
await choose(page.locator('[data-testid=add-photos] [data-action=pick-photos]'), TROUSERS);
await dialog.waitFor();
await eventually(async () => (await dialogText()).includes('Already stored as REF-0003'), 'The same file is recognised', 15);
await save();
await eventually(async () => (await thumbs.count()) === 1 && (await thumbs.first().innerText()).includes('REF-0003'), 'TR-02 now shows REF-0003 without a second copy');
await choose(page.locator('.ref-row [data-action=pick-photos]'), TEE);
await dialog.waitFor();
await eventually(async () => (await dialog.locator('.sheet-foot .btn.primary').innerText()) === 'Add the file for REF-0002', 'Filling the placeholder REF-0002', 15);
await save();
await eventually(async () => (await thumbs.count()) === 2 && !(await page.locator('.ref-row').count()), 'REF-0002 now has its file');

// A file this browser can't open is explained, not stored.
await choose(page.locator('[data-testid=add-photos] [data-action=pick-photos]'), { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('not really a photo') });
await eventually(async () => (await dialogText()).includes('HEIC'), 'A HEIC the browser can’t open is explained');
await page.keyboard.press('Escape');

// Cards and progress use the photos; Settings counts the storage.
await page.goto(`${url}#closet`);
await eventually(async () => page.locator('[data-testid=card]', { hasText: 'TR-01' }).locator('img').evaluate(i => i.complete && i.naturalWidth > 0), 'The closet card shows the photo');
await page.goto(`${url}#settings`);
if (!/KB of 1 GB/.test(await page.locator('section', { hasText: 'Photo storage' }).innerText())) await fail('Settings shows how much photo storage is used');
await shot('settings');

/* ---------- Whole-wardrobe overview, and a reply brought back ---------- */
await page.goto(`${url}#studio`);
await page.getByRole('heading', { name: 'Studio' }).waitFor();
await shot('studio');
await page.locator('[data-action=open-overview]').click();
await dialog.waitFor();
const summary = () => page.locator('[data-testid=ov-summary]').innerText();
await eventually(async () => /pieces · 2 sheets = 2 attachments/.test(await summary()), 'Tops and bottoms with photos make two sheets');
await page.locator('#ov-arriving').check();
await eventually(async () => /1[6-9] pieces/.test(await summary()), 'Including arriving pieces adds them');
await page.locator('[data-action=ov-create]').click();
await eventually(async () => (await page.locator('[data-testid=ov-files] img').count()) === 2, 'Both overview sheets are made', 15);
await eventually(async () => page.locator('[data-testid=ov-files] img').first().evaluate(i => i.complete && i.naturalWidth >= 600 && i.naturalHeight >= 700), 'The sheet is a full-size image');
const brief = await page.locator('textarea.brief').inputValue();
for (const id of ['TR-01 · Wide pleated trousers', 'KN-01 · Textured short knit', 'Waist 39.5 cm / 15.6″ (measured by me']) if (!brief.includes(id)) await fail(`The brief includes “${id}”`);
const code = /· (ST-\d{8}-\d{2})/.exec(brief)[1];
await shot('overview-ready');
// ChatGPT's (made-up) reply, pasted back.
const answer = `Here's what I see.\n\n\`\`\`json\n${JSON.stringify({ schema_version: 1, handoff_id: code.replace('ST', 'HO'), author: 'chatgpt', study_id: code,
  observations: [{ text: 'The wide black trousers anchor most looks.', evidence_type: 'hypothesis', garment_ids: ['TR-01'] }],
  outfit_drafts: [{ client_id: 'draft-1', name: 'Quiet tonal', why: 'One dark anchor, light top.', items: [{ id: 'TE-02', role: 'base' }, { id: 'TR-01' }, { id: 'FW-01' }, { new: 'black leather loafer', role: 'footwear' }] }],
  limitations: ['Small photos'] })}\n\`\`\``;
await dialog.locator('[data-action=open-import-reply]').click();
await page.locator('#replyText').fill(answer);
await page.locator('[data-action=reply-check]').click();
await eventually(async () => (await page.locator('[data-testid=reply-preview]').count()) === 1, 'The reply is checked and previewed');
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()) !== 'Import 1 finding, 1 outfit idea') await fail('The import button says what it adds');
await save();
await page.getByRole('heading', { name: 'Whole-wardrobe overview' }).waitFor();
await eventually(async () => (await page.locator('.finding', { hasText: 'anchor most looks' }).count()) === 1, 'The finding shows on the study');
if (!(await page.locator('.finding', { hasText: 'anchor most looks' }).innerText()).includes('To review')) await fail('Findings start as to review');
await page.locator('.finding', { hasText: 'anchor most looks' }).locator('[data-v=endorsed]').click();
await eventually(async () => (await page.locator('.finding', { hasText: 'anchor most looks' }).innerText()).includes('You agreed'), 'Agreeing marks it');
if (!(await page.locator('.finding', { hasText: 'Quiet tonal' }).innerText()).includes('NEW: black leather loafer')) await fail('The outfit idea shows the piece you don’t own, labelled');
await shot('study');
await page.locator('main [data-action=open-import-reply]').click();
await page.locator('#replyText').fill(answer);
await page.locator('[data-action=reply-check]').click();
await eventually(async () => (await dialogText()).includes('already imported'), 'The same reply twice adds nothing');
await page.keyboard.press('Escape');

/* ---------- A focused study from the outfit idea, with a render back ---------- */
await page.locator('.finding', { hasText: 'Quiet tonal' }).locator('[data-action=study-from-outfit]').click();
await dialog.waitFor();
await eventually(async () => (await dialog.locator('.look-strip .strip-pic').count()) === 4, 'The idea’s three pieces and the one not owned are in the study');
if (!(await dialogText()).includes('NEW black leather loafer')) await fail('The piece not owned comes along, labelled');
if (await dialog.locator('[data-action=fs-q][data-v=missing]').getAttribute('aria-pressed') !== 'true') await fail('A NEW piece starts on “What’s missing?”');
if (!/What would complete this look/.test(await page.locator('#fsQuestion').inputValue())) await fail('The question is filled in from the template');
await dialog.locator('[data-action=fs-q][data-v=ab]').click();
if (!(await dialog.locator('[data-action=fs-create][data-to=chatgpt]').isDisabled())) await fail('Changing one thing needs the thing to change');
await page.locator('#fsVariable').fill('Tee tucked vs untucked');
await page.locator('#fsVariable').blur();
await eventually(async () => !(await dialog.locator('[data-action=fs-create][data-to=chatgpt]').isDisabled()), 'Then it can be sent');
await dialog.locator('[data-action=fs-q][data-v=missing]').click();
const readyText = await dialog.locator('[data-testid=fs-ready]').innerText();
if (!/FW-01 has no photo/.test(readyText)) await fail(`The checklist flags a piece with no photo: ${readyText}`);
// Fix it right here: add a photo of FW-01 without leaving the study.
await choose(dialog.locator('[data-testid=fs-ready] .ready-row', { hasText: 'FW-01 has no photo' }).locator('[data-action=pick-photos]'), TEE);
await eventually(async () => (await dialogText()).includes('Add photo to FW-01'), 'The photo form opens for FW-01', 15);
await save();
await eventually(async () => !/FW-01 has no photo/.test(await dialog.locator('[data-testid=fs-ready]').innerText().catch(() => 'FW-01 has no photo')), 'Back in the study, FW-01 has its photo', 20);
await dialog.locator('details summary').click();
await eventually(async () => /3 photos → one by one = 3 attachments/.test(await page.locator('[data-testid=fs-summary]').innerText()), 'Three photos go one by one');
await dialog.locator('[data-action=fs-send][data-v=sheets]').click();
await eventually(async () => /3 photos → sheets of up to 6 = 1 attachment/.test(await page.locator('[data-testid=fs-summary]').innerText()), 'Or on one sheet');
await dialog.locator('[data-action=fs-send][data-v=auto]').click();
await shot('focused-setup');
await dialog.locator('[data-action=fs-create][data-to=chatgpt]').click();
await eventually(async () => (await page.locator('[data-testid=ov-files] img').count()) === 3, 'The three photos are ready to attach', 15);
const fbrief = await page.locator('textarea.brief').inputValue();
const fcode = /Focused study · (ST-\d{8}-\d{2})/.exec(fbrief)[1];
for (const want of ['FW-01 · Leather derby', 'NEW: black leather loafer', 'CONCEPT RENDER', 'Image 1 (01_', 'What would complete this look']) if (!fbrief.includes(want)) await fail(`The focused brief includes “${want}”`);
const focusedReply = JSON.stringify({ schema_version: 1, handoff_id: fcode.replace('ST', 'HO'), author: 'chatgpt', study_id: fcode,
  observations: [{ text: 'Variant A balances the wide leg.', evidence_type: 'concept_visualisation', garment_ids: ['TR-01'] }],
  outfit_drafts: [{ client_id: 'v-a', name: 'Quiet tonal A', items: [{ id: 'TE-02' }, { id: 'TR-01' }] }],
  variants: [{ client_id: 'v-a', label: 'A', limitations: 'Hem placement approximate' }, { client_id: 'v-b', label: 'B' }],
  proposals: [{ target: 'TE-02', operation: 'set_alteration_target', value: { dimension: 'length', length_mm: 610, method: 'high_point_shoulder' }, evidence: 'Looked balanced' }],
  pending_assets: [{ filename: 'made-up-tee.png', type: 'render', variant: 'v-a' }] });
await dialog.locator('[data-action=open-import-reply]').click();
await page.locator('#replyText').fill(focusedReply);
await page.locator('[data-action=reply-check]').click();
await page.locator('[data-testid=reply-renders]').waitFor();
await choose(dialog.locator('[data-action=pick-renders]'), TEE);
await eventually(async () => (await dialog.locator('[data-testid=reply-renders] img').count()) === 1, 'The render is attached to variant A', 15);
if (await dialog.locator('#rv-0').inputValue() !== 'v-a') await fail('A render named in the reply goes to its variant');
// A render whose name the reply doesn't mention isn't guessed: it waits with the study.
await choose(dialog.locator('[data-action=pick-renders]'), TROUSERS);
await eventually(async () => (await dialog.locator('[data-testid=reply-renders] img').count()) === 2, 'A second render is attached', 15);
if (await dialog.locator('#rv-1').inputValue() !== '') await fail('An unnamed render isn’t given to a variant by guess');
await save();
await page.locator('[data-testid=variant]').first().waitFor();
await eventually(async () => (await page.locator('[data-testid=variant]').first().locator('.thumb').count()) === 1, 'The render shows on variant A', 15);
await page.locator('[data-testid=loose-renders]').waitFor({ timeout: 15000 });
await page.locator('[data-testid=loose-renders] select').selectOption({ label: 'Variant B' });
await eventually(async () => !(await page.locator('[data-testid=loose-renders]').count()) && (await page.locator('[data-testid=variant]').nth(1).locator('.thumb').count()) === 1, 'Choosing its variant moves it there', 15);
// Shortlist, ranks with ties, and side by side.
await page.locator('[data-testid=variant]').nth(1).locator('[data-testid=variant-shortlist]').click();
await eventually(async () => (await page.locator('[data-testid=variant]').nth(1).locator('[data-testid=variant-shortlist]').getAttribute('aria-pressed')) === 'true', 'Shortlisting marks it');
await page.locator('[data-testid=variant]').nth(0).locator('select[data-change=variant-rank]').selectOption('1');
await page.locator('[data-testid=variant]').nth(1).locator('select[data-change=variant-rank]').selectOption('1');
// Attempts: the reply is attempt 1, with both renders; rejecting one keeps it there.
await page.locator('[data-testid=attempts]').waitFor();
if (await page.locator('[data-testid=attempt]').count() !== 1) await fail('The reply shows as one attempt');
await eventually(async () => (await page.locator('[data-testid=attempt] .attempt-render').count()) === 2, 'The attempt keeps both renders');
await page.locator('[data-testid=render-reject]').first().click();
await eventually(async () => (await page.locator('[data-testid=attempt] .attempt-render.rejected').count()) === 1, 'A rejected render stays in its attempt, marked');
await shot('study-attempts');
await page.locator('[data-testid=render-reject]').first().click();
await eventually(async () => (await page.locator('[data-testid=attempt] .attempt-render.rejected').count()) === 0, 'Keep it brings it back');
await page.locator('[data-testid=variant-compare]').click();
await dialog.locator('[data-testid=compare-grid]').waitFor();
const cols = await dialog.locator('[data-testid=compare-col]').allInnerTexts();
if (cols.length !== 2 || !/Variant B[\s\S]*Tied 1st/.test(cols[0]) || !/Variant A[\s\S]*Tied 1st/.test(cols[1])) await fail(`Compare puts the shortlisted first and shows ties, got ${JSON.stringify(cols)}`);
await shot('variant-compare');
await dialog.locator('[data-action=compare-only][data-v="1"]').click();
await eventually(async () => (await dialog.locator('[data-testid=compare-col]').count()) === 1, 'Shortlist only');
await dialog.locator('.compare-pic').first().click();
await page.locator('#lightbox:not([hidden])').waitFor();
await page.keyboard.press('Escape');
await page.locator('#lightbox').waitFor({ state: 'hidden' });
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });
await page.locator('[data-testid=variant] select[data-k=aesthetic]').first().selectOption('8');
await eventually(async () => page.evaluate(() => true), '');
if (await page.locator('[data-testid=variant] select[data-k=physical_fit]').first().inputValue() !== '') await fail('Real fit stays unrated until tried on');
if (!(await page.locator('.finding', { hasText: 'Set a target' }).innerText()).includes('I did this')) await fail('The suggested change waits as a to-do');
if (!(await page.locator('.finding', { hasText: 'Set a target' }).innerText()).includes('Set a target: body length 61 cm / 24″, from the high point of the shoulder')) await fail('The suggestion reads in plain words');
await noSideways('Focused study');
await shot('focused-study');

/* ---------- Today's outfit = the wear log ---------- */
await page.goto(`${url}#closet`);
await page.locator('nav [data-action=add-garment]').click();
await dialog.waitFor();
await choose(dialog.locator('[data-action=outfit-photo]'), TEE);
await eventually(async () => (await dialogText()).includes('Today’s outfit'), 'The outfit form opens after picking a photo', 15);
// The shared picker: search with an everyday word, filter by kind, tick thumbnails.
await dialog.locator('[data-action=outfit-pick]').click();
await page.locator('#pickerSearch').fill('pants');
await eventually(async () => (await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: 'TR-01' }).count()) === 1, '“pants” finds the trousers');
if (await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: 'TE-02' }).count()) await fail('“pants” doesn’t find tees');
await page.locator('#pickerSearch').blur();
await dialog.locator('.pick-cell', { hasText: 'TR-01' }).click();
await page.locator('#pickerSearch').fill('');
await page.locator('#pickerSearch').blur();
await dialog.locator('[data-action=picker-group][data-key=tops]').click();
await dialog.locator('.pick-cell', { hasText: 'TE-02' }).click();
await shot('picker');
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()).trim() !== 'Use 2 pieces') await fail('The picker says how many it will use');
await save();
await eventually(async () => (await dialog.locator('[data-testid=outfit-chosen] .chip').count()) === 2, 'Two pieces chosen');
await shot('outfit-form');
if (!/Log 2 pieces as worn today/.test(await dialog.locator('.sheet-foot .btn.primary').innerText())) await fail(`The button says what will happen: ${await dialog.locator('.sheet-foot .btn.primary').innerText()}`);
await save();
await eventually(async () => (await page.locator('#toast button', { hasText: 'Save as a look' }).count()) === 1, 'Clothes that aren’t a look yet: it offers to save them as one');
await eventually(async () => /Logged <?b?>?1/.test(await page.locator('[data-testid=wear-banner]').innerHTML()) || (await page.locator('[data-testid=wear-banner]').innerText()).includes('Logged 1 of the last 30 days'), 'The Closet shows one logged day', 15);
// A photo saved without pieces waits to be tagged.
await page.locator('nav [data-action=add-garment]').click();
await choose(dialog.locator('[data-action=outfit-photo]'), TROUSERS);
await eventually(async () => (await dialogText()).includes('Save the photo, tag later'), 'An untagged photo can wait', 15);
await eventually(async () => (await dialog.locator('.same-as').count()) === 1, 'Yesterday’s set is offered as “same as”');
await save();
await page.locator('[data-testid=needs-tag] [data-action=open-to-tag]').waitFor({ timeout: 15000 });
await page.locator('[data-action=open-to-tag]').click();
await dialog.locator('[data-action=tag-event]').first().click();
await dialog.locator('.same-as').first().click().catch(() => {});
await dialog.locator('[data-action=outfit-toggle]').first().click();
await eventually(async () => /Save \d+ piece/.test(await dialog.locator('.sheet-foot .btn.primary').innerText()), 'Tagging names how many pieces');
await save();
await eventually(async () => (await page.locator('[data-action=open-to-tag]').count()) === 0, 'Nothing left to tag');
// Worn today with no photo.
await page.locator('nav [data-action=add-garment]').click();
await dialog.locator('[data-action=worn-today]').click();
if (!(await dialog.locator('.sheet-foot .btn.primary').isDisabled())) await fail('No photo and no piece can’t be saved');
await dialog.locator('[data-action=outfit-toggle]').first().click();
await save();
await page.goto(`${url}#g-TE-02`);
await eventually(async () => /Worn 1 day · last/.test(await page.locator('[data-testid=wear-line]').innerText()), 'The tee shows one day worn (three outfits, one day)');
await shot('item-worn');

/* ---------- The lookbook ---------- */
await page.locator('nav a[href="#looks"]').click();
await page.locator('[data-testid=look-card]').first().waitFor();
await shot('looks');
// Ideas from studies have their own shelf; the one that repeated the studied look's pieces stayed with it.
if (await page.locator('[data-action=looks-shelf][data-key=ideas]').getAttribute('aria-pressed') !== 'true') await fail('With no looks of your own yet, the Lookbook opens on Study ideas');
if (!(await page.locator('[data-testid=look-card]').first().innerText()).includes('from ST-')) await fail('A study idea says which study it came from');
await page.locator('[data-testid=look-card]').first().click();
await page.locator('[data-testid=idea-banner] [data-action=look-adopt]').click();
await eventually(async () => !(await page.locator('[data-testid=idea-banner]').count()), 'I’ll try this takes it out of ideas');
await page.locator('nav a[href="#looks"]').click();
await eventually(async () => (await page.locator('[data-action=looks-status][data-key=to_try]').count()) === 1, 'It is now in My looks, marked To try');
await page.goto(`${url}#g-TR-01`);
await eventually(async () => /Quiet tonal/.test(await page.locator('[data-testid=looks-with]').innerText().catch(() => '')), 'A piece lists the looks it is in');
await page.locator('[data-testid=looks-with] a').first().click();
await page.locator('[data-testid=look-pieces]').waitFor();
await page.locator('nav a[href="#looks"]').click();
await page.locator('[data-action=looks-shelf][data-key=mine]').click().catch(() => {});
await page.locator('[data-action=new-look]').click();
await dialog.waitFor();
await page.locator('#lookName').fill('Test look');
// Each layer is a slot; its button opens the picker already on that kind.
await dialog.locator('.slot[data-role=base] [data-action=look-slot]').click();
if (await dialog.locator('[data-action=picker-group][data-key=tops]').getAttribute('aria-pressed') !== 'true') await fail('The base slot opens the picker on tops');
await dialog.locator('.pick-cell', { hasText: 'TE-01' }).click();
await save();
await dialog.locator('.slot[data-role=trousers] [data-action=look-slot]').click();
await dialog.locator('.pick-cell', { hasText: 'TR-01' }).click();
await save();
if (!(await dialog.locator('.slot[data-role=footwear]').innerText()).includes('none yet')) await fail('An empty shoe slot says so');
await dialog.locator('.slot[data-role=accessory] [data-action=look-slot]').click();
await page.locator('#pickerNew').fill('grey scarf');
await dialog.locator('[data-action=picker-add-new]').click();
await eventually(async () => (await dialog.locator('[data-testid=look-form-piece]').count()) === 3, 'Three pieces in the new look');
await dialog.locator('#sty-0').fill('tucked');
await shot('look-builder');
if (!/^Add LOOK-\d{3}$/.test((await dialog.locator('[data-action=look-save]').innerText()).trim())) await fail('The button names the new look');
await page.locator('#sty-0').blur();
await dialog.locator('[data-action=look-save]').click();
await page.locator('[data-testid=look-pieces]').waitFor();
await eventually(async () => (await page.locator('[data-testid=look-pieces] li').count()) === 3, 'The look shows its three pieces');
if (!(await page.locator('[data-testid=look-pieces]').innerText()).includes('tucked')) await fail('How a piece is worn shows');
if (!(await page.locator('main, #app').first().innerText()).includes('Can’t wear it as is yet: 1 not owned')) await fail('A piece not owned blocks “wearing this today”');
await shot('look-detail');
await page.locator('[data-action=edit-look]').click();
await dialog.locator('[data-testid=look-form-piece]', { hasText: 'NEW: grey scarf' }).locator('[data-action=look-remove]').click();
await dialog.locator('[data-action=look-save]').click();
await page.locator('[data-action=look-worn]').click();
await eventually(async () => (await page.locator('[data-testid=look-wears]').innerText()).startsWith('1 time'), 'Wearing the look logs a day');
if (!(await page.locator('[data-action=look-worn]').isDisabled())) await fail('It can’t be logged twice the same day');
await page.locator('#lsc-aesthetic').selectOption('7');
await noSideways('Look');
{
  // A photo of the look: it starts out showing the look's pieces, and shows on top of the page.
  const lookId = (await page.locator('header .label').first().innerText()).split(' · ')[0];
  const dir = mkdtempSync(join(tmpdir(), 'form-look-'));
  const pic = join(dir, 'look.png');
  writeFileSync(pic, Buffer.concat([readFileSync(TEE), Buffer.from('made-up-look-photo')]));
  await choose(page.locator('[data-testid=look-add-photo]'), [pic]);
  await dialog.waitFor();
  await eventually(async () => (await dialog.locator('[data-testid=chosen-piece]').count()) === 2, 'The photo starts out showing the look’s two pieces', 15);
  if ((await dialog.locator('.sheet-foot .btn.primary').innerText()).trim() !== `Add photo to ${lookId}`) await fail('The button says it goes to this look');
  await save();
  await dialog.waitFor({ state: 'detached' });
  await page.locator('[data-testid=look-stage] .ls-img').waitFor({ timeout: 20000 });
  // Tag a piece: tap where it is, choose it from the look's own pieces.
  await page.locator('[data-testid=look-tag-start]').click();
  await page.locator('[data-testid=tagging-bar]').waitFor();
  const hit = await page.locator('[data-testid=ls-hit]').boundingBox();
  await page.mouse.click(hit.x + hit.width * 0.5, hit.y + hit.height * 0.3);
  await dialog.waitFor();
  await eventually(async () => (await dialog.locator('[data-action=picker-quick][data-key=pinned]').getAttribute('aria-pressed')) === 'true', 'The picker starts on the pieces in this look');
  await dialog.locator('.pick-cell', { hasText: 'TE-01' }).click();
  await page.locator('[data-testid=tag-dot]').waitFor();
  const dot = await page.locator('[data-testid=tag-dot]').boundingBox();
  if (Math.abs(dot.x + dot.width / 2 - (hit.x + hit.width * 0.5)) > 8 || Math.abs(dot.y + dot.height / 2 - (hit.y + hit.height * 0.3)) > 8) await fail('The tag sits where it was tapped');
  await page.locator('[data-testid=tagging-bar] [data-action=look-tag-done]').click();
  await shot('look-tagged');
  await page.locator('[data-testid=tag-dot]').click();
  await dialog.locator('[data-testid=piece-panel]').waitFor();
  if (!/Fitted heavy tee/.test(await dialog.locator('[data-testid=piece-panel]').innerText())) await fail('Tapping a tag opens that piece beside the look');
  await shot('look-piece-panel');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' }).catch(() => {});
  // A piece in the list opens the same panel; opening the piece, ← comes back to this look.
  await page.locator('[data-testid=look-pieces] [data-action=look-piece]').first().click();
  await dialog.locator('[data-testid=piece-panel]').waitFor();
  await dialog.locator('[data-testid=pp-open]').click();
  await page.locator('[data-testid=jump-bar]').waitFor();
  if ((await page.locator('[data-testid=nav-back]').getAttribute('aria-label')) !== `Back to ${lookId}`) await fail(`← names the look it came from: ${await page.locator('[data-testid=nav-back]').getAttribute('aria-label')}`);
  await page.locator('[data-testid=jump-bar] [data-to=measurements]').click();
  await eventually(async () => (await page.evaluate(() => scrollY)) > 200, 'The jump row scrolls to Measurements');
  await shot('piece-jump');
  await page.locator('[data-testid=nav-back]').click();
  await eventually(async () => (await page.locator('header .label').first().innerText().catch(() => '')).startsWith(lookId), '← goes back to the look, not the Closet');
  // Swap pieces: everything stays unless swapped; the result is a new linked look, the original untouched.
  const lookPieceCount = await page.locator('main .look-piece').count();
  await page.locator('[data-testid=look-swap]').click();
  await dialog.waitFor();
  if (await dialog.locator('[data-testid=swap-row]').count() !== lookPieceCount) await fail('Swap lists every piece of the look');
  if (!(await dialog.locator('[data-testid=swap-save]').isDisabled())) await fail('Nothing swapped, nothing to save');
  await dialog.locator('[data-action=swap-open][aria-label="Swap TE-01"]').click();
  await dialog.locator('[data-testid=swap-cands]').waitFor();
  if (!/^TE-/.test((await dialog.locator('[data-testid=swap-cands] .swap-cand').first().innerText()).trim())) await fail('Swap offers the same kind first');
  if (await dialog.locator('[data-testid=swap-cands] .swap-cand', { hasText: 'TR-01' }).count()) await fail('A piece already in the look isn’t offered');
  await shot('look-swap');
  await dialog.locator('[data-testid=swap-cands] .swap-cand', { hasText: 'TE-02' }).click();
  if (!/TE-01 → TE-02/.test(await dialog.locator('[data-testid=swap-summary]').innerText())) await fail('The swap says what changes');
  page.once('dialog', d => d.dismiss());
  await page.keyboard.press('Escape');
  if (!(await dialog.locator('[data-testid=swap-summary]').isVisible())) await fail('Cancelling Escape keeps the swap');
  await dialog.locator('[data-action=swap-undo]').click();
  if (await dialog.locator('[data-testid=swap-summary]').count()) await fail('Put back undoes the swap');
  // TE-02 with TR-01 is already a look: it says so and saves nothing new.
  await dialog.locator('[data-action=swap-open][aria-label="Swap TE-01"]').click();
  await dialog.locator('[data-testid=swap-cands] .swap-cand', { hasText: 'TE-02' }).click();
  await dialog.locator('[data-testid=swap-same]').waitFor();
  if (!(await dialog.locator('[data-testid=swap-save]').isDisabled())) await fail('A swap that makes an existing look can’t be saved again');
  await dialog.locator('[data-action=swap-undo]').click();
  await dialog.locator('[data-action=swap-open][aria-label="Swap TE-01"]').click();
  await dialog.locator('[data-testid=swap-cands] .swap-cand', { hasText: 'TE-03' }).click();
  await shot('look-swap-ready');
  await dialog.locator('[data-testid=swap-save]').click();
  await eventually(async () => {
    const hash = new URL(page.url()).hash;
    return /^#look-LOOK-\d{3,5}$/.test(hash) && hash !== `#look-${lookId}` && (await page.locator('header .label').first().innerText()).split(' · ')[0] === hash.slice(6);
  }, 'Saving a swap opens the new look');
  await page.locator('[data-testid=look-variations]').waitFor();
  if (!new RegExp(`A variation of ${lookId}`).test(await page.locator('[data-testid=look-variations]').innerText())) await fail('The swapped look is linked to the original');
  if (await page.locator('[data-testid=look-wears]').count()) await fail('A swap logs no wear');
  if (!(await page.locator('[data-testid=look-pieces]').innerText()).includes('TE-03') || !(await page.locator('[data-testid=look-pieces]').innerText()).includes('TR-01')) await fail('The new look has the swapped and the kept pieces');
  await page.goto(`${url}#look-${lookId}`);
  await page.locator('[data-testid=look-pieces]').waitFor();
  if (!(await page.locator('[data-testid=look-pieces]').innerText()).includes('TE-01') || (await page.locator('[data-testid=look-pieces]').innerText()).includes('TE-03')) await fail('The original look is unchanged');
  // A variation: same pieces to start (it says so), swap the trousers, saved linked to this look.
  await page.locator('[data-testid=look-variation]').click();
  await dialog.waitFor();
  if (!(await dialog.locator('[data-testid=look-same]').count())) await fail('Same clothes and shoes: the form says which look it already is');
  await dialog.locator('[data-testid=look-form-piece]', { hasText: 'TR-01' }).locator('[data-action=look-remove]').click();
  await dialog.locator('.slot[data-role=trousers] [data-action=look-slot]').click();
  await dialog.locator('.pick-cell', { hasText: 'TR-02' }).click();
  await save();
  await dialog.locator('[data-testid=look-close]').waitFor();
  await dialog.locator('[data-action=look-save]').click();
  // The optimistic write also adds a child-variation section to the original page.
  // Wait for the new look's route AND rendered identity, not that shared section.
  await eventually(async () => {
    const hash = new URL(page.url()).hash;
    if (!/^#look-LOOK-\d{3,5}$/.test(hash) || hash === `#look-${lookId}`) return false;
    return (await page.locator('header .label').first().innerText()).split(' · ')[0] === hash.slice(6);
  }, 'Saving a variation opens the newly created look');
  await page.locator('[data-testid=look-variations]').waitFor();
  if (!new RegExp(`A variation of ${lookId}`).test(await page.locator('[data-testid=look-variations]').innerText())) await fail('The new look says it is a variation');
  if (!/different bottoms/.test(await page.locator('[data-testid=look-variations]').innerText())) await fail('It says what differs');
  // The lookbook finds looks by their pieces.
  await page.locator('nav a[href="#looks"]').click();
  await page.locator('[data-testid=looks-pieces]').click();
  await page.locator('#pickerSearch').fill('TR-02');
  await dialog.locator('.pick-cell', { hasText: 'TR-02' }).click();
  await dialog.locator('[data-action=picker-done]').click();
  await eventually(async () => (await page.locator('[data-testid=look-card]').count()) === 1 && /variation/.test(await page.locator('[data-testid=look-card]').innerText()), 'Looks with TR-02: only the variation');
  await shot('looks-filtered');
  await page.locator('[data-testid=looks-pieces-chosen] [data-action=looks-piece-off]').click();
  await page.locator('[data-testid=looks-sort]').selectOption('recent');
  await eventually(async () => (await page.locator('[data-testid=look-card]').first().innerText()).includes(lookId), 'Worn most recently puts the worn look first');
  // Wearing the same clothes with a different extra counts for that look.
  await page.locator('nav [data-action=add-garment]').click();
  await dialog.locator('[data-action=worn-today]').click();
  await dialog.locator('[data-action=outfit-pick]').click();
  for (const id of ['TE-01', 'TR-01', 'HW-01']) {
    await page.locator('#pickerSearch').fill(id);
    await dialog.locator('[data-testid=picker-grid] .pick-cell', { hasText: id }).click();
  }
  await page.locator('#pickerSearch').blur();
  await save();
  await eventually(async () => (await dialog.locator('[data-testid=outfit-chosen] .chip').count()) === 3, 'Three pieces chosen, one a hat');
  await save();
  await eventually(async () => new RegExp(`Logged as ${lookId}`).test(await page.locator('#toast').innerText().catch(() => '')), 'Same clothes and shoes, different hat: logged as the same look');
  await page.goto(`${url}#look-${lookId}`);
  await page.locator('[data-testid=look-pieces]').waitFor();
  if (!/Also worn with it:.*Ribbed beanie/i.test(await page.locator('main, #app').first().innerText())) await fail('The look lists the extra worn with it that day');
}
// Study it with Claude: same look, an analysis brief with no picture rules.
await page.locator('[data-action=study-from-outfit]').click();
await dialog.locator('[data-testid=fs-ready]').waitFor();
if (!/No shoes in the look/.test(await dialog.locator('[data-testid=fs-ready]').innerText())) await fail('The checklist notices there are no shoes');
await shot('study-setup');
await dialog.locator('[data-action=fs-create][data-to=claude]').click();
await page.locator('textarea.brief').waitFor({ state: 'attached' });
const cbrief = await page.locator('textarea.brief').inputValue();
if (!/Don't make images/.test(cbrief) || /Rules for renders/.test(cbrief)) await fail('The Claude brief asks for analysis, not renders');
if (!(await dialogText()).includes('new Claude chat')) await fail('The steps name Claude');
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' }).catch(() => {});
await eventually(async () => /No reply yet/.test(await page.locator('[data-testid=look-studies]').innerText().catch(() => '')), 'The look lists its study, still waiting for a reply');
await page.goto(`${url}#studio`);
await eventually(async () => (await page.locator('[data-testid=waiting] [data-action=open-import-reply]').count()) >= 1, 'Studio puts the waiting study first, with Paste the reply');

/* ---------- The data survives a reload ---------- */
await page.goto(`${url}#g-KN-03`);
await page.reload();
await page.getByRole('heading', { name: 'Test cardigan' }).waitFor();
await page.goto(`${url}#g-TR-01`);
await eventually(async () => page.locator('.pic-hero img').evaluate(i => i.complete && i.naturalWidth === 1200), 'Photos survive a reload');
await page.goto(`${url}#closet`);
await page.locator('.progress').waitFor();
await shot('closet-after');

/* ---------- Vibes, where it's from, and the Has a photo filter ---------- */
await page.goto(`${url}#closet`);
await filters();
await page.locator('[data-testid=photo-filter]').selectOption('any');
await eventually(async () => { const ids = await page.locator('[data-testid=card] .card-id').allInnerTexts(); return ids.length > 0 && !ids.includes('CT-02'); }, 'Any photo shows only pieces with photos');
const photoChoices = await page.locator('[data-testid=photo-filter] option').allInnerTexts();
for (const kind of ['On me', 'In an outfit', 'Shop product photos', 'On a model', 'My product shots', 'No photo yet', 'Photos to review']) if (!photoChoices.some(o => o.startsWith(kind))) await fail(`The photo filter offers ${kind}`);
await page.locator('[data-testid=photo-filter]').selectOption('');
await filtersDone();
await page.goto(`${url}#g-TE-01`);
await page.locator('[data-action=edit-garment]').click();
await page.locator('#gf-tags').fill('Rockstar, fitted');
await page.locator('#gf-bought_from').fill('Made-up Shop');
await page.locator('#gf-product_code').fill('XY-42');
await page.locator('#gf-product_code').blur();
await save();
await eventually(async () => (await page.locator('[data-testid=item-tags]').innerText()).includes('rockstar'), 'The vibes show on the piece, tidied');
if (!(await page.locator('.facts').innerText()).includes('XY-42')) await fail('The product code shows under where it’s from');
await shot('item-vibes');
await page.locator('[data-testid=item-tags] [data-tag=rockstar]').click();
await eventually(async () => (await page.locator('[data-testid=card] .card-id').allInnerTexts()).join() === 'TE-01', 'Tapping a vibe shows the closet filtered to it');
await page.locator('#closetSearch').fill('xy-42');
await eventually(async () => (await page.locator('[data-testid=card]').count()) === 1, 'Search finds the product code');
await page.locator('#closetSearch').fill('');
await page.locator('[data-testid=filters-on] [data-key=tag]').click();

/* ---------- Product photos: a batch named by ID, and fetching from a link ---------- */
{
  const dir = mkdtempSync(join(tmpdir(), 'form-named-'));
  const named = [join(dir, 'TE-03_product_front.png'), join(dir, 'KN-02 on me.png'), join(dir, 'mystery.png')];
  // Same picture, different bytes (a tail after the image end), so none is taken for a copy of a stored photo.
  named.forEach((f, i) => writeFileSync(f, Buffer.concat([readFileSync(TEE), Buffer.from(`made-up-${i}`)])));
  await page.goto(`${url}#closet`);
  await page.locator('nav [data-action=add-garment]').click();
  await choose(dialog.locator('[data-action=pick-photos][data-byname="1"]'), named);
  await eventually(async () => (await dialog.locator('[data-testid=from-name]').count()) === 3, 'Each file says what its name matched', 20);
  const said = (await dialog.locator('[data-testid=from-name]').allInnerTexts()).join(' | ');
  if (!/From the name: TE-03 · Front/.test(said) || !/From the name: KN-02 · On me/.test(said) || !/No ID in the name/.test(said)) await fail(`Names are read: ${said}`);
  if (await dialog.locator('#np-type-0').inputValue() !== 'product') await fail('“product” in the name makes it a product photo');
  await shot('named-batch');
  // The file with no ID gets a piece chosen by hand.
  await dialog.locator('[data-testid=np-choose]').nth(2).click();
  await page.locator('#pickerSearch').fill('SH-01');
  await dialog.locator('[data-testid=picker-grid] .pick-cell').first().click();
  await dialog.locator('[data-action=picker-done]').click();
  await dialog.locator('[data-testid=new-photo]').nth(2).locator('[data-testid=chosen-piece]').waitFor();
  await save();
  await page.goto(`${url}#g-TE-03`);
  await page.locator('[data-testid=photos] .thumb[data-group=shop]').first().waitFor({ timeout: 20000 });
  if (await page.locator('[data-testid=photos] .thumb[data-group=on_me], [data-testid=photos] .thumb[data-group=my_product]').count()) await fail('A shop product photo isn’t listed with my own photos');
  await page.goto(`${url}#closet`);
  await photoFilter('shop');
  await eventually(async () => (await page.locator('[data-testid=card] .card-id').allInnerTexts()).includes('TE-03'), 'The Shop product photos filter finds TE-03');
  await photoFilter('');
  // A link from a Shopify shop: the app fetches it itself.
  await page.route('https://cdn.shopify.com/**', route => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.concat([readFileSync(TEE), Buffer.from('made-up-shop')]) }));
  await page.goto(`${url}#studio`);
  await importTable('references');
  await page.locator('#importFile').setInputFiles({ name: 'links.csv', mimeType: 'text/csv', buffer: Buffer.from('Reference ID,Garment IDs,Type,Path or URL,View\nREF-0090,DN-01,Product photo,https://cdn.shopify.com/s/files/made-up/jeans.png,Front\nREF-0091,DN-01,Product photo,https://example.com/not-shopify.jpg,Back\n') });
  await dialog.locator('[data-testid=dry-run]').waitFor();
  await save();
  await page.goto(`${url}#g-DN-01`);
  await eventually(async () => /Photos to review\s*1/.test(await page.locator('[data-testid=review-section]').innerText().catch(() => '')), 'The piece has a Photos to review section near its photos');
  await page.locator('[data-testid=review-strip] img').first().waitFor({ timeout: 20000 });
  if ((await page.locator('[data-testid=review-all]').innerText()).trim() !== 'Review it') await fail('The section offers to review the one it can');
  if (!/1 more link to save by hand/.test(await page.locator('[data-testid=links-by-hand]').innerText())) await fail('The link it can’t fetch is pointed to below');
  await shot('piece-review-strip');
  if ((await page.locator('[data-testid=photo-links] .ref-row').count()) !== 2) await fail('Photo links lists both links below the facts');
  if (!(await page.locator('[data-testid=photo-links]').innerText()).includes('Open the shop’s image')) await fail('A shop image link reads as words, not an address');
  await page.goto(`${url}#closet`);
  await eventually(async () => /1 photo to review/.test(await page.locator('[data-testid=needs-review]').innerText().catch(() => '')), 'Needs you says a photo is waiting, with Review');
  await shot('closet-links-waiting');
await page.locator('[data-action=closet-waiting]').click();
  await eventually(async () => (await page.locator('[data-testid=card] .card-id').allInnerTexts()).includes('DN-01'), 'Which pieces? filters to the ones with links waiting');
  await photoFilter('');
  await page.goto(`${url}#studio`);
  await eventually(async () => /1 photo link waiting/.test(await page.locator('[data-testid=fetch-count]').innerText()), 'Settings counts the link it can fetch');
  if (!(await page.locator('main, #app').first().innerText()).includes('1 other link')) await fail('Settings says one link has to be saved by hand');
  await page.locator('[data-action=fetch-all-photos]').click();
  // A grid of previews under the piece's name; the big view says what kind, where from, and opens the link.
  await dialog.locator('[data-testid=fr-tile] img').waitFor({ timeout: 20000 });
  if (!/DN-01 Straight selvedge jeans/.test(await dialogText())) await fail('The grid says which piece');
  if (!/Tap photos to pick them/.test(await dialog.locator('.sheet-foot').innerText())) await fail('Nothing is picked to start with');
  await dialog.locator('.fr-zoom').first().click();
  await dialog.locator('[data-testid=fr-big] img').waitFor();
  const big = await dialog.locator('[data-testid=fr-big]').innerText();
  if (!/Shop product photo/.test(big) || !/from cdn\.shopify\.com/.test(big) || !/Open link/.test(big)) await fail(`The big view says what kind, where from, and opens the link: ${big}`);
  await dialog.locator('[data-testid=fr-big-pick]').click();
  await dialog.locator('[data-action=fr-grid]').click();
  await eventually(async () => /1 picked/.test(await dialog.locator('[data-testid=fr-bar]').innerText().catch(() => '')), 'Picked in the big view, it shows as picked in the grid');
  await shot('fetch-review');
  await dialog.locator('[data-testid=fr-ask-model]').click();
  await dialog.locator('[data-testid=fr-model-ask]').waitFor();
  await dialog.locator('[data-testid=fr-save-model]').click();
  await eventually(async () => /Saved 1 as on a model/.test(await page.locator('#toast').innerText()) && /All done here/.test(await dialogText()), 'Saved as on a model, and the grid says it’s done', 20);
  await page.keyboard.press('Escape');
  await page.goto(`${url}#g-DN-01`);
  await eventually(async () => (await page.locator('[data-testid=photos] .thumb[data-group=model]').count()) === 1, 'Marked as worn by a model in the review, it’s on DN-01 under On a model', 20);
  const manualRow = page.locator('.ref-row', { hasText: 'REF-0091' });
  if (!(await manualRow.count()) || (await manualRow.locator('[data-action=fetch-photo]').count()) || !(await manualRow.innerText()).includes('Open on example.com')) await fail('The other link waits with Open on example.com, and no fetch button');
  await shot('product-photos');
  // Paste links on the piece itself: only real links count, then the review opens for just those.
  await page.locator('[data-testid=link-add-open]').click();
  await dialog.locator('[data-testid=link-text]').fill('https://cdn.shopify.com/s/files/made-up/jeans-back.png\nnot a link\nhttps://cdn.shopify.com/s/files/made-up/jeans.png');
  await dialog.locator('[data-testid=link-text]').blur();
  await eventually(async () => (await dialog.locator('[data-testid=link-save]').innerText()).trim() === 'Add 1 link and preview', 'A line that isn’t a link, and a link already on the piece, aren’t added');
  if (!/1 line isn’t a web link\. 1 already on this piece/.test(await dialogText())) await fail('It says which lines were left out');
  await shot('link-add');
  await dialog.locator('[data-testid=link-save]').click();
  await dialog.locator('[data-testid=fr-tile] img').waitFor({ timeout: 20000 });
  if ((await dialog.locator('[data-testid=fr-tile]').count()) !== 1) await fail('The review shows just the pasted link');
  await page.keyboard.press('Escape');
  await eventually(async () => /Photos to review\s*1/.test(await page.locator('[data-testid=review-section]').innerText().catch(() => '')), 'A photo left untouched stays waiting on the piece');
  // The same image pasted on another piece, at another size: linked, not added twice.
  await page.goto(`${url}#g-TR-02`);
  await page.locator('[data-testid=link-add-open]').click();
  await dialog.locator('[data-testid=link-text]').fill('https://cdn.shopify.com/s/files/made-up/jeans-back_1024x1024.png?v=2');
  await dialog.locator('[data-testid=link-text]').blur();
  await eventually(async () => (await dialog.locator('[data-testid=link-save]').innerText()).trim() === 'Link 1 photo already in the app', 'The same image is recognised at another size');
  if (!/already in the app for another piece/.test(await dialogText())) await fail('It says why it isn’t added again');
  page.once('dialog', d => d.accept()); // pasted links not saved: it asks first
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.goto(`${url}#g-DN-01`);
  await page.goto(`${url}#closet`);
  await filters();
  await eventually(async () => /Photos to review/.test(await page.locator('[data-testid=review-chip]').innerText().catch(() => '')), 'The Closet has a Photos to review chip');
  await page.locator('[data-testid=review-chip]').click();
  await filtersDone();
  await eventually(async () => (await page.locator('[data-testid=card] .card-id').allInnerTexts()).includes('DN-01'), 'The chip shows the pieces with photos to review');
  await page.locator('[data-testid=filters-on] [data-key=photo]').click();
  await page.locator('[data-action=add-garment]').click();
  await dialog.locator('[data-testid=add-menu-review]').click();
  await dialog.locator('[data-testid=fr-tile] img').first().waitFor({ timeout: 20000 });
  const before = await dialog.locator('[data-testid=fr-tile]').count();
  await dialog.locator('[data-testid=fr-tile] .fr-tile-pic').first().click();
  await dialog.locator('[data-testid=fr-not]').click();
  await eventually(async () => (await dialog.locator('[data-testid=fr-tile]').count()) === before - 1, '“Not these” takes the picked link out of the grid');
  await dialog.locator('#toast [data-action=undo]').click();
  await eventually(async () => (await dialog.locator('[data-testid=fr-tile]').count()) === before, 'Undo puts it back');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
}

/* ---------- Evidence for studies, model photos, and the Claude section ---------- */
await page.goto(`${url}#g-DN-01`);
await page.locator('[data-testid=evidence]').waitFor();
if (!/Product photos: 0 of 2–3/.test(await page.locator('[data-testid=evidence]').innerText())) await fail('The evidence panel says what is missing');
await page.locator('[data-testid=photos] .thumb[data-group=model]').first().click();
await page.locator('#lightbox:not([hidden]) [data-lb=details]').click();
await dialog.locator('#phModelH').waitFor();
await dialog.locator('#phModelH').fill('186'); await dialog.locator('#phModelH').blur();
await dialog.locator('#phSize').fill('IT48'); await dialog.locator('#phSize').blur();
await dialog.locator('#phMatch').selectOption('other_size');
await page.keyboard.press('Escape');
await eventually(async () => /186 cm, size IT48/.test(await page.locator('[data-testid=photos] .thumb[data-group=model]').first().innerText().catch(() => '')), 'The model photo shows who wore what', 15);
await shot('evidence');
await page.goto(`${url}#settings`);
if (!(await page.locator('[data-testid=activity]').innerText()).includes('Nothing yet')) await fail('The Claude section lists changes (none yet)');

/* ---------- Importing measurements: one reading per row, with how it was measured ---------- */
await page.goto(`${url}#studio`);
await importTable('measurements');
await dialog.locator('[data-action=import-example]').click();
await dialog.locator('[data-testid=dry-run]').waitFor();
if (!/3\s*new/.test(await dialog.locator('[data-testid=dry-run]').innerText())) await fail('The example measurements show 3 new, one of them cinched in the dry run');
await save();
await page.goto(`${url}#g-TE-01`);
await eventually(async () => (await page.locator('.mtable').innerText()).includes('52 cm') || (await page.locator('.mtable').innerText()).includes('20.5″'), 'The imported listed pit to pit shows on TE-01');
await page.goto(`${url}#studio`);
await importTable('measurements');
await dialog.locator('[data-action=import-example]').click();
await dialog.locator('[data-testid=dry-run]').waitFor();
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()).trim() !== 'Nothing new to import') await fail('The same measurements twice add nothing');
await page.keyboard.press('Escape');

/* ---------- Work through a list: one piece at a time, skip, carry on later ---------- */
await page.goto(`${url}#closet`);
await page.locator('[data-testid=intake-open]').click();
await dialog.locator('[data-action=intake-group][data-key=bottoms]').click();
if (!/^Start: \d+ bottoms to measure$/.test(await dialog.locator('.sheet-foot .btn.primary').innerText())) await fail('Picking a kind narrows the list, and the button says so');
await dialog.locator('[data-action=intake-group][data-key=""]').click();
const startLabel = await dialog.locator('.sheet-foot .btn.primary').innerText();
if (!/^Start: ([3-9]|\d\d+) pieces to measure$/.test(startLabel)) await fail(`The start button says what the list is: ${startLabel}`);
await shot('intake-setup');
await save();
const firstId = (await dialog.locator('[data-testid=intake-piece] .tag').innerText()).trim();
if (!(await dialog.locator('[data-testid=m-row]').first().locator('.pill', { hasText: 'Needed' }).count()) || !(await dialog.locator('[data-testid=m-row]').first().locator('p.tiny').innerText()).trim()) await fail('Needed measurements come first, with where to measure');
if (await dialog.locator('.sheet-foot .btn.primary').isEnabled()) await fail('Nothing typed: the button waits');
await dialog.locator('[data-action=im-unit][data-v=cm]').click();
const firstBox = dialog.locator('[data-testid=m-row] input.m-value').first();
const firstDim = (await firstBox.getAttribute('id')).replace('im-', '');
await firstBox.fill('41.5');
await firstBox.blur();
if ((await dialog.locator('.sheet-foot .btn.primary').innerText()).trim() !== 'Save 1 and next') await fail('The button says how many it will save');
await noSideways('Work through a list');
await shot('intake-measure');
await save();
await eventually(async () => (await dialog.locator('[data-testid=intake-piece] .tag').innerText()).trim() !== firstId, 'Saving moves to the next piece');
if (!/· 2 of/.test(await dialog.locator('.sheet-head h2').innerText())) await fail('The header counts where you are');
await dialog.locator('[data-action=intake-skip][data-reason=later]').click();
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await page.reload();
await page.locator('[data-testid=intake-open]').click();
await eventually(async () => /2 of \d+ done/.test(await dialog.locator('[data-testid=intake-carry]').innerText().catch(() => '')), 'After a reload, it offers to carry on where you were');
await dialog.locator('[data-action=intake-resume]').click();
if (!/· 3 of/.test(await dialog.locator('.sheet-head h2').innerText())) await fail('Carrying on starts at the next piece');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');
await page.goto(`${url}#g-${firstId}`);
await eventually(async () => (await page.locator('section', { hasText: 'Measurements' }).first().innerText()).includes('41.5'), `The ${firstDim} measurement is on the piece`);
// Fill in facts: only the empty ones are asked.
await page.goto(`${url}#closet`);
await page.locator('[data-testid=intake-open]').click();
await dialog.locator('[data-action=intake-task][data-key=facts]').click();
await save();
const factBoxes = dialog.locator('input[data-input=if-fact]');
if (!(await factBoxes.count())) await fail('Fill in facts asks for the missing ones');
await factBoxes.first().fill('Made-up Maker');
await factBoxes.first().blur();
await shot('intake-facts');
await save();
await eventually(async () => /· 2 of|List done/.test(await dialog.locator('.sheet-head h2').innerText()), 'Saving facts moves on');
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

/* ---------- Short name and official product name ---------- */
await page.goto(`${url}#g-TR-02`);
await page.locator('[data-action=edit-garment]').click();
await dialog.locator('#gf-product_name').fill('MADE-UP EXTRA WIDE GABARDINE TROUSERS');
await dialog.locator('#gf-product_name').blur();
await save();
await eventually(async () => (await page.locator('[data-testid=product-name]').innerText().catch(() => '')).includes('MADE-UP EXTRA WIDE'), 'The official name shows under the short name');
await page.goto(`${url}#closet`);
await page.locator('#closetSearch').fill('gabardine trousers');
await eventually(async () => (await page.locator('[data-testid=card]').count()) >= 1, 'Search finds a piece by its official name');
await page.locator('#closetSearch').fill('');

/* ---------- Doesn't apply sticks; Worn how; asking ChatGPT for missing facts ---------- */
await page.goto(`${url}#closet`);
await page.locator('[data-testid=intake-open]').click();
await dialog.locator('[data-action=intake-task][data-key=photo]').click();
await save();
const naId = (await dialog.locator('[data-testid=intake-piece] .tag').innerText()).trim();
await dialog.locator('[data-action=intake-skip][data-reason=na]').click();
await eventually(async () => (await dialog.locator('[data-testid=intake-piece] .tag').innerText().catch(() => naId)).trim() !== naId, 'Doesn’t apply moves on');
await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
await page.locator('[data-testid=intake-open]').click();
await dialog.locator('[data-action=intake-task][data-key=photo]').click();
if ((await dialog.locator('[data-testid=intake-list]').innerText()).includes(naId)) await fail('A piece marked Doesn’t apply stays out of new lists');
await page.keyboard.press('Escape');
await page.goto(`${url}#g-${naId}`);
await page.locator('[data-testid=not-needed]').scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
await shot('not-needed');
await page.locator('[data-testid=not-needed] [data-action=put-back]').click();
await eventually(async () => !(await page.locator('[data-testid=not-needed]').count()), 'Put back brings it back into the lists');

// A cinched waist sits beside the main reading, not in its place.
await page.goto(`${url}#g-TR-01`);
await page.locator('[data-action=add-measure]').last().click();
await dialog.locator('#mfDim').selectOption('waist');
await dialog.locator('#mfValue').fill('36');
await dialog.locator('#mfMethod').selectOption('flat');
await dialog.locator('#mfConfig').selectOption('cinched');
await dialog.locator('#mfValue').blur();
if (!/cinched waist/.test(await dialog.locator('#mfSave').innerText())) await fail('The button says it is a cinched reading');
await shot('measure-worn-how');
await dialog.locator('#mfSave').click();
await eventually(async () => /Cinched or tightened: mine/.test(await page.locator('.mrow.mother').first().innerText().catch(() => '')), 'The cinched reading shows under the waist row');
await page.locator('.mrow.mother').first().scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
await shot('piece-cinched');

// Ask ChatGPT: copy the message, paste the reply, check each part.
await page.goto(`${url}#closet`);
await page.locator('[data-testid=intake-open]').click();
await dialog.locator('[data-action=intake-task][data-key=facts]').click();
await dialog.locator('[data-action=research-open]').click();
const askBrief = await dialog.locator('textarea.brief').inputValue();
// Pick a listed piece that has a brand but lacks what it's made of, so one fact is filled and one is kept.
const askMatch = /- ([A-Z]{2}-\d{2}) · [^\n]*Brand: [^\n]*\n {2}Missing: [^\n]*made of/.exec(askBrief);
if (!askMatch) await fail(`The message lists the pieces and what they lack:\n${askBrief.slice(0, 600)}`);
const askId = askMatch[1];
await shot('ask-chatgpt');
const fence = '```';
const reply = `Here is what I found.\n${fence}csv\nID,Brand,Size,Colour,Materials,Product code,Product link\n${askId},Other Co,,,Made-up 80% wool,,\n${fence}\n${fence}csv\nID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note\n${askId},Width,64,cm,laid flat,Listed,Made-up chart,,\n${fence}\nSources: a made-up page`;
await dialog.locator('#researchReply').fill(reply);
await dialog.locator('[data-action=research-read]').click();
if ((await dialog.locator('[data-testid=research-blocks] [data-action=research-check]').count()) !== 2) await fail('The reply splits into facts and measurements');
await dialog.locator('[data-action=research-check]').first().click();
await dialog.locator('[data-testid=dry-run]').waitFor();
const checkText = await dialogText();
if (!/Made of: Made-up 80% wool/.test(checkText)) await fail('The check shows the suggested value');
if (!/^Fill in 1 fact on 1 piece$/.test((await dialog.locator('.sheet-foot .btn.primary').innerText()).trim())) await fail('The button says what it fills in');
if (/No status/.test(checkText)) await fail('Suggestions don’t talk about status');
if (!/Kept your brand/.test(checkText)) await fail('A brand you already have is kept, and the difference shown');
await shot('check-suggestions');
await save();
await eventually(async () => (await dialog.locator('[data-testid=research-blocks] .pill.good').count()) === 1, 'Back on the reply, that part is marked saved');
await dialog.locator('[data-action=research-check]').first().click();
await dialog.locator('[data-testid=dry-run]').waitFor();
await save();
await eventually(async () => (await dialog.locator('[data-testid=research-blocks] .pill.good').count()) === 2, 'Both parts saved');
await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
await page.goto(`${url}#g-${askId}`);
await eventually(async () => /Made-up 80% wool/.test(await page.locator('main').innerText()) && !/Other Co/.test(await page.locator('main').innerText()), 'The piece has the new fact and keeps its brand');

/* ---------- Sort, brand, change several at once ---------- */
await page.goto(`${url}#closet`);
await page.locator('[data-action=closet-tab][data-key=owned]').click();
await filters();
await page.locator('[data-testid=brand-filter]').selectOption('linea works');
await eventually(async () => { const t = await page.locator('[data-testid=card] .card-text').allInnerTexts(); return t.length > 1 && t.every(x => /Linea Works/.test(x)); }, 'The brand filter shows only that brand');
await page.locator('[data-testid=sort]').selectOption('price');
await filtersDone();
await eventually(async () => (await page.locator('[data-testid=card] .card-id').first().innerText()) === 'CG-01', 'Sorted by price, the dearest Linea piece comes first');
await noSideways('Closet with brand and sort');
await filters();
await page.locator('[data-testid=sort]').selectOption('id');
await page.locator('[data-testid=brand-filter]').selectOption('');
await filtersDone();
await page.locator('[data-testid=select-toggle]').click();
await page.locator('[data-testid=card]', { hasText: 'TE-02' }).click();
await page.locator('[data-testid=card]', { hasText: 'TE-03' }).click();
await eventually(async () => /2 selected/.test(await page.locator('[data-testid=select-bar]').innerText()), 'Two pieces picked');
if (!/#closet/.test(page.url())) await fail('Picking a card doesn’t open it');
await shot('closet-select');
await page.locator('[data-testid=bulk-open]').click();
await dialog.locator('[data-testid=bulk-add-tag]').fill('smoke vibe');
await dialog.locator('[data-testid=bulk-add-tag]').blur();
await eventually(async () => (await dialog.locator('[data-testid=bulk-save]').innerText()).trim() === 'Change 2 pieces', 'The button says how many pieces change');
await shot('bulk-change');
await save();
await page.locator('#toast [data-action=undo]').waitFor();
await filters();
await eventually(async () => (await page.locator('[data-action=closet-tag][data-key="smoke vibe"] .count').innerText().catch(() => '')) === '2', 'Both pieces have the new vibe');
await filtersDone();
await page.locator('#toast [data-action=undo]').click();
await filters();
await eventually(async () => !(await page.locator('[data-action=closet-tag][data-key="smoke vibe"]').count()), 'Undo takes the vibe off both');
await filtersDone();
if (await page.locator('[data-testid=select-bar]').count()) await fail('Picking ends after the change');

/* ---------- A size chart in one go ---------- */
await page.goto(`${url}#g-TL-01`);
await page.locator('[data-testid=size-chart]').click();
await eventually(async () => /1 of 1/.test(await dialog.locator('.sheet-head h2').innerText().catch(() => '')), 'Add from a size chart opens one form for this piece');
if ((await dialog.locator('[data-action=im-evidence][aria-pressed=true]').innerText()).trim() !== 'Listed') await fail('It starts as listed numbers');
if (!(await dialog.locator('#imSource').count()) || (await dialog.locator('[data-testid=m-row]').count()) < 4) await fail('It asks where from, and shows every measurement for the kind');
await shot('size-chart');
await page.keyboard.press('Escape');

/* ---------- It's here ---------- */
await page.goto(`${url}#g-KN-01`);
await page.locator('[data-testid=arrived-prompt] [data-action=mark-arrived]').click();
await dialog.locator('[data-testid=arrived-sheet]').waitFor();
await eventually(async () => /Owned/.test(await page.locator('main .pill').first().innerText()), 'The piece is Owned now');
await shot('arrived');
await dialog.locator('[data-action=arrived-task][data-task=measure]').click();
await eventually(async () => /Measure.*1 of 1/i.test(await dialog.locator('.sheet-head h2').innerText()), 'Measure it starts a one-piece list');
await dialog.locator('[data-action=sheet-back]').first().click();
await dialog.locator('[data-testid=arrived-sheet]').waitFor();
await dialog.locator('.sheet-foot [data-action=sheet-back]').click();

/* ---------- Two entries, one piece ---------- */
await page.goto(`${url}#g-TE-03`);
await page.locator('[data-action=edit-garment]').click();
await dialog.locator('#gf-notes').fill('Bought at a fair. Might be the same as TE-02.');
await dialog.locator('#gf-notes').blur();
await save();
await page.keyboard.press('Escape');
await page.locator('[data-testid=same-prompt]').waitFor();
await page.locator('[data-testid=same-prompt] [data-action=merge-open]').click();
await eventually(async () => /TE-03 is retired\. Moving to TE-02/.test(await dialogText()), 'The older ID stays by default, and it says what moves');
await shot('merge');
if (!/^Merge TE-03 into TE-02$/.test((await dialog.locator('[data-testid=merge-save]').innerText()).trim())) await fail('The button says which merges into which');
await dialog.locator('[data-testid=merge-save]').click();
await eventually(async () => /#g-TE-02$/.test(page.url()) && /Merged TE-03 into TE-02/.test(await page.locator('#toast').innerText()), 'The kept piece opens, with Undo');
await eventually(async () => /From TE-03: Bought at a fair/.test(await page.locator('main').innerText()), 'The merged piece’s notes come along');
await page.locator('#toast [data-action=undo]').click();
await page.goto(`${url}#g-TE-03`);
await eventually(async () => (await page.locator('[data-testid=same-prompt]').count()) === 1 && !(await page.locator('[data-testid=merged-notice]').count()), 'Undo brings TE-03 back as its own piece');
await page.goto(`${url}#g-TE-02`);
await eventually(async () => !/From TE-03/.test(await page.locator('main').innerText()), 'Undo takes the copied notes off TE-02');
await page.goto(`${url}#g-TE-03`);
await page.locator('[data-testid=same-prompt] [data-action=not-same]').click();
await eventually(async () => !(await page.locator('[data-testid=same-prompt]').count()), '“Not the same” stops asking');

/* ---------- The wishlist ---------- */
await page.goto(`${url}#g-BG-02`);
await page.locator('[data-testid=wish-panel]').waitFor();
await page.locator('[data-action=edit-garment]').first().click();
await dialog.locator('#gf-product_url').fill('https://www.shop.example/made-up-tote');
await dialog.locator('#gf-product_url').blur();
await save();
await page.keyboard.press('Escape');
await eventually(async () => (await page.locator('[data-testid=product-link]').innerText().catch(() => '')) === 'Product page on shop.example', 'The product page is a link under the name');
if (!/Add from the size chart/.test(await page.locator('[data-testid=wish-panel]').innerText())) await fail('With no measurements, Will it fit? asks for the size chart');
await shot('wishlist-piece');
await page.locator('[data-testid=wish-try]').click();
await eventually(async () => (await dialog.locator('#lookName').inputValue().catch(() => '')) === 'Trying Black leather tote' && /Wishlist/.test(await dialog.locator('[data-testid=look-slots]').innerText()), 'Try it in a look starts a look with it, marked Wishlist');
await page.keyboard.press('Escape');
await page.locator('[data-testid=bought-open]').click();
await dialog.locator('#boPrice').fill('240');
await dialog.locator('#boPrice').blur();
await dialog.locator('.cost-edit summary').click();
await dialog.locator('#boShip').fill('20');
await dialog.locator('#boShip').blur();
await eventually(async () => (await dialog.locator('[data-testid=bought-total]').innerText().catch(() => '')) === 'Total $260', 'Bought it adds shipping to the total');
await shot('bought');
await dialog.locator('[data-testid=bought-save]').click();
await eventually(async () => /BG-02 is on its way/.test(await page.locator('#toast').innerText()) && (await page.locator('[data-testid=arrived-prompt]').count()) === 1, 'Bought it: on its way, and It’s here takes over');
if ((await page.locator('[data-testid=cost] summary').innerText()).replace(/\s+/g, ' ').trim() !== 'Total cost $260') await fail('The piece shows the total cost');
await page.locator('[data-testid=cost] summary').click();
if (!/Price\s+\$240[\s\S]*Shipping\s+\$20/.test(await page.locator('[data-testid=cost]').innerText())) await fail('Opening it shows the price and shipping');
await page.locator('#toast [data-action=undo]').click();
await page.locator('[data-testid=wish-panel]').waitFor();

/* ---------- Bring things in: one door, with the sender's own IDs sorted out ---------- */
{
  // A made-up handoff whose sender numbered pieces its own way: its TE-01 is really your TE-02.
  const zip = makeZip([
    { name: 'pack/pieces.csv', data: 'ID,Name,Brand,Product name,Size,Colour,Materials,Product code,Product link,Price,Status,Notes\nTE-01,Boxy cotton tee,Linea Works,,,,100% made-up cotton,,,,,\nTE-90,Striped long tee,Made-up Co,,M,Navy stripe,,,,40,Owned,From a made-up shop\n' },
    { name: 'pack/measurements.csv', data: 'ID,Measurement,Value,Unit,Method,Listed or mine,From,Date,Note\nTE-90,length,71,cm,other,Listed,Made-up shop,,Chart doesn’t say how\n' },
    { name: 'pack/photos.csv', data: 'Pieces,Kind,View,File or link,Model height cm,Size shown,Notes\nTE-90,On me,front,tee.png,,,\n' },
    { name: 'pack/photos/tee.png', data: new Uint8Array(Buffer.concat([readFileSync(TEE), Buffer.from('made-up-bring-in')])) },
    { name: 'pack/notes.md', data: 'Read me.\n```csv\nID,Problem,Suggested fix,How sure\nTE-01,Made-up problem,Made-up fix,low\n```\n' },
  ]);
  await page.goto(`${url}#closet`);
  await page.locator('[data-action=add-garment]').click();
  await dialog.locator('[data-testid=add-menu-bring-in]').click();
  await dialog.locator('#biFile').setInputFiles({ name: 'handoff.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await dialog.locator('[data-testid=bi-check]').waitFor({ timeout: 15000 });
  const rows = dialog.locator('[data-testid=bi-row]');
  if ((await rows.count()) !== 2) await fail('Both pieces in the handoff are listed');
  if (!/Different ID: your TE-02/.test(await rows.nth(0).innerText())) await fail(`Its TE-01 is recognised as your TE-02: ${await rows.nth(0).innerText()}`);
  if (!/New: TE-\d+/.test(await rows.nth(1).innerText())) await fail('The striped tee is a new piece, with the ID it will get');
  if (!/Findings to read · 1/.test(await dialogText())) await fail('Findings are listed to read');
  if (!/TE-90|On me/.test(await dialog.locator('[data-testid=bi-file]').innerText())) await fail('The photo shows where it will go');
  const saveLabel = (await dialog.locator('[data-testid=bi-save]').innerText()).trim();
  if (saveLabel !== 'Bring in: add 1 piece, fill in 1 piece, 1 measurement, 1 photo') await fail(`The button says what it will do: ${saveLabel}`);
  await shot('bring-in-check');
  await dialog.locator('[data-testid=bi-save]').click();
  await dialog.locator('[data-testid=bi-done]').waitFor({ timeout: 20000 });
  const added = (await dialog.locator('[data-testid=bi-done] a').first().innerText()).trim();
  if (!/^TE-\d+$/.test(added) || added === 'TE-90') await fail(`The new piece gets a real ID, not the sender’s: ${added}`);
  await shot('bring-in-done');
  await dialog.locator('[data-testid=bi-done] a').first().click();
  await page.getByRole('heading', { name: 'Striped long tee' }).waitFor();
  await eventually(async () => (await page.locator('[data-testid=photos] .thumb[data-group=on_me]').count()) === 1, 'The photo is on the new piece, as On me', 20);
  if (!/71 cm|27.95″|28″/.test(await page.locator('main').innerText())) await fail('The listed length is on the new piece');
  await page.goto(`${url}#g-TE-02`);
  await eventually(async () => /100% made-up cotton/.test(await page.locator('main').innerText()), 'Your TE-02 got the materials it was missing');
  // Pasting works through the same door.
  await page.goto(`${url}#studio`);
  await page.locator('[data-testid=settings-bring-in]').click();
  await dialog.locator('[data-testid=bi-paste]').fill('Here you go:\n```csv\nID,Brand,Product name,Size,Colour,Materials,Product code,Product link\nHW-01,,MADE-UP BEANIE,,,,,\n```');
  await dialog.locator('[data-testid=bi-paste]').blur();
  await dialog.locator('#biRead').click();
  await eventually(async () => (await dialog.locator('[data-testid=bi-save]').innerText().catch(() => '')).trim() === 'Bring in: fill in 1 piece', 'A pasted reply is read the same way');
  page.once('dialog', d => d.accept()); // read but not brought in: it asks before throwing it away
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
}

/* ---------- Audit with ChatGPT ---------- */
await page.goto(`${url}#studio`);
await page.locator('[data-testid=audit-open]').click();
await dialog.locator('[data-testid=audit-setup]').waitFor();
await dialog.locator('[data-action=audit-group][data-key=bottoms]').click();
await eventually(async () => /^Make the message for \d+ pieces?$/.test((await dialog.locator('[data-testid=audit-make]').innerText()).trim()), 'Picking a kind says how many pieces');
await dialog.locator('[data-testid=audit-brand]').selectOption('northfold');
await eventually(async () => (await dialog.locator('[data-testid=audit-make]').innerText()).trim() === 'Make the message for 1 piece', 'Kind and brand together narrow it to one');
await shot('audit-setup');
await dialog.locator('[data-action=audit-group][data-key=""]').click();
await dialog.locator('[data-testid=audit-make]').click();
await eventually(async () => /Audit with ChatGPT/.test(await dialog.locator('.sheet-head h2').innerText()) && (await dialog.locator('textarea.brief').count()) === 1, 'The audit message opens');
const auditMsg = await dialog.locator('textarea.brief').inputValue();
if (!/ID,Problem,Suggested fix,How sure/.test(auditMsg) || !/\nTR-01,Wide pleated trousers,/.test(auditMsg) || !/better ones/.test(auditMsg)) await fail('The message asks for findings and better photos, with every piece in the table');
if (!(await dialog.locator('[data-action=research-file]').count())) await fail('The table can be saved as a file too');
if (!/one Markdown file named form-audit-bottoms-northfold-\d{4}-\d{2}-\d{2}\.md|one Markdown file named form-audit-\d{4}-\d{2}-\d{2}\.md/.test(auditMsg)) await fail('The audit asks for its answer as a .md file to download');
if (!(await dialog.locator('[data-testid=research-file-in]').count())) await fail('The file ChatGPT makes can be opened straight from here');
await dialog.locator('#researchReply').fill('Findings:\n```csv\nID,Problem,Suggested fix,How sure\nTE-02,Length looks like a different size,Check the chart,medium\nTR-01,Might be the same as TR-02,Compare them,low\n```\n```csv\nID,Brand,Product name,Size,Colour,Materials,Product code,Product link\nHW-01,,MADE-UP RIBBED BEANIE,,,,,\n```');
await dialog.locator('[data-action=research-read]').click();
await eventually(async () => /What it found · 2/.test(await dialog.locator('[data-testid=findings]').innerText().catch(() => '')), 'The findings are listed to read');
if ((await dialog.locator('[data-testid=research-blocks] [data-action=research-check]').count()) !== 1) await fail('Only the facts table is offered to import');
await shot('audit');
page.once('dialog', d => d.accept()); // a reply not yet brought in: it asks first
await page.keyboard.press('Escape');
await dialog.waitFor({ state: 'detached' });

/* ---------- On a computer: the tabs are a sidebar ---------- */
await page.setViewportSize({ width: 1280, height: 800 });
await page.goto(`${url}#closet`);
await page.getByRole('heading', { name: 'Closet' }).waitFor();
{
  const nav = await page.locator('nav.tabs').boundingBox(), first = await page.locator('[data-testid=card]').first().boundingBox();
  if (!(nav.x === 0 && nav.width < 260 && nav.height > 600)) await fail(`On a wide screen the tabs are a sidebar on the left: ${JSON.stringify(nav)}`);
  if (first.x < nav.width) await fail('The pieces sit beside the sidebar, not under it');
  if (first.y > 700) await fail('The first pieces show without scrolling');
  await shot('closet-desktop');
}
await page.setViewportSize({ width: 390, height: 844 });
// Opened directly, a piece's ← goes to the Closet.
await page.goto(`${url}#g-TE-01`);
await page.reload();
await page.locator('[data-testid=jump-bar]').waitFor();
if ((await page.locator('[data-testid=nav-back]').getAttribute('aria-label')) !== 'Back to the closet') await fail('Opened directly, ← goes to the Closet');
{
  await page.goto(`${url}#closet`);
  await page.getByRole('heading', { name: 'Closet' }).waitFor();
  const first = await page.locator('[data-testid=card]').first().boundingBox();
  if (first.y > 844) await fail(`On a phone, the first pieces show without scrolling: ${Math.round(first.y)}`);
}

/* ---------- Back up, then restore on a fresh device ---------- */
await page.goto(`${url}#settings`);
await page.locator('[data-action=backup-zip]').click();
// It runs in the background: the rest of the app stays usable, and a popup says when it's ready.
await page.goto(`${url}#closet`);
await page.getByRole('heading', { name: 'Closet' }).waitFor();
await dialog.locator('[data-testid=backup-done]').waitFor({ timeout: 30000 });
if (!/Your backup is ready/.test(await dialogText())) await fail('The popup says the backup is ready');
await shot('backup-ready');
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), dialog.locator('[data-testid=backup-save]').click()]);
await dialog.waitFor({ state: 'detached' }).catch(() => {});
const zipPath = '/tmp/form-smoke-backup.zip';
await dl.saveAs(zipPath);
const fresh = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
fresh.on('pageerror', e => errors.push(`fresh: ${e.message}`));
await fresh.goto(`${url}#settings`);
const freshDialog = fresh.locator('dialog[open]');
const [rfc] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.locator('[data-action=restore-pick]').click()]);
await rfc.setFiles(zipPath);
await fresh.locator('[data-testid=restore-summary]').waitFor({ timeout: 20000 });
const restoreText = (await freshDialog.textContent()).replace(/\s+/g, ' ');
const piecesRow = await fresh.locator('[data-testid=restore-summary] tr', { hasText: 'Pieces' }).first().locator('td').allInnerTexts();
if (!(Number(piecesRow[1]) >= 1)) await fail(`New pieces would be added: ${piecesRow.join(' | ')}`);
if (!/match their checksum/.test(restoreText) || /don’t and come back/.test(restoreText)) await fail('Every photo matches its checksum');
if (!/Add \d+ entries and \d+ photos/.test(await freshDialog.locator('.sheet-foot .btn.primary').innerText())) await fail('The button says what will be added');
await fresh.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/restore-dry-run-light.png` : '/tmp/restore.png', fullPage: false });
await freshDialog.locator('.sheet-foot .btn.primary').click();
await fresh.locator('dialog[open]').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
await fresh.goto(`${url}#g-KN-03`);
await fresh.getByRole('heading', { name: 'Test cardigan' }).waitFor({ timeout: 20000 });
await fresh.goto(`${url}#g-TR-01`);
await eventually(async () => fresh.locator('.pic-hero img').evaluate(i => i.complete && i.naturalWidth === 1200).catch(() => false), 'Restored photos show', 20);
await fresh.goto(`${url}#settings`);
const [rfc2] = await Promise.all([fresh.waitForEvent('filechooser'), fresh.locator('[data-action=restore-pick]').click()]);
await rfc2.setFiles(zipPath);
await fresh.locator('[data-testid=restore-summary]').waitFor({ timeout: 20000 });
if ((await freshDialog.locator('.sheet-foot .btn.primary').innerText()).trim() !== 'Nothing to add') await fail('Restoring twice adds nothing');

/* ---------- Identical new files in one batch ---------- */
await page.goto(`${url}#g-TR-02`);
await page.getByRole('heading', { name: 'Extra-wide gabardine trousers' }).waitFor();
const beforeBatch = await thumbs.count();
const duplicateBytes = Buffer.concat([readFileSync(TEE), Buffer.from('batch-duplicate-regression')]);
await choose(page.locator('[data-testid=add-photos] [data-action=pick-photos]'), [
  { name: 'batch-a.png', mimeType: 'image/png', buffer: duplicateBytes },
  { name: 'batch-b.png', mimeType: 'image/png', buffer: duplicateBytes },
]);
await dialog.waitFor();
await eventually(async () => await dialog.locator('.sheet-foot .btn.primary').isEnabled(), 'Both files are prepared', 20);
// Several photos: kind and date can be set for all at once.
await dialog.locator('[data-testid=np-all]').waitFor();
await shot('photos-for-all');
await dialog.locator('#np-all-date').fill('2026-01-02');
await dialog.locator('#np-all-date').dispatchEvent('change');
await eventually(async () => (await dialog.locator('input[id^=np-date-]').evaluateAll(els => els.map(e => e.value))).every(v => v === '2026-01-02'), 'One date sets every photo');
await save();
await eventually(async () => /2 photos added/.test(await page.locator('#toast').innerText()), 'Batch finishes', 20);
if (await thumbs.count() !== beforeBatch + 1) await fail('Identical new files in one batch produce one photo');
/* ---------- Drag and drop: every upload takes dropped files ---------- */
const dropOn = (selector, files) => page.evaluate(({ selector, files }) => {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), c => c.charCodeAt(0))], f.name, { type: f.mime }));
  const el = document.querySelector(selector);
  for (const t of ['dragenter', 'dragover']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
  const marked = document.querySelectorAll('.drop-ready').length;
  el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  return marked;
}, { selector, files });
{
  // On a piece: dropping a photo on Add photos is the same as choosing it.
  const beforeDrop = await thumbs.count();
  const dropped = Buffer.concat([readFileSync(TEE), Buffer.from('dropped-photo')]).toString('base64');
  const marked = await dropOn('[data-testid=add-photos] [data-action=pick-photos]', [{ name: 'dropped.png', mime: 'image/png', b64: dropped }, { name: 'notes.txt', mime: 'text/plain', b64: Buffer.from('not a photo').toString('base64') }]);
  if (!marked) await fail('Dragging files over the app marks where they can be dropped');
  await dialog.waitFor();
  await eventually(async () => /left out: not a photo/.test(await page.locator('#toast').innerText()), 'A dropped file that isn’t a photo is left out, and it says so');
  await eventually(async () => await dialog.locator('.sheet-foot .btn.primary').isEnabled(), 'The dropped photo is prepared', 20);
  await save();
  await eventually(async () => await thumbs.count() === beforeDrop + 1, 'The dropped photo is added to the piece', 20);
  // Anywhere else with nothing to take it: Bring things in opens and reads the dropped file.
  await page.goto(`${url}#looks`);
  await page.locator('main h1').first().waitFor();
  const table = 'ID,Name\nTE-01,Boxy cotton tee\n';
  await dropOn('main', [{ name: 'pieces.csv', mime: 'text/csv', b64: Buffer.from(table).toString('base64') }]);
  await dialog.locator('[data-testid=bi-check]').waitFor({ timeout: 15000 });
  await shot('drop-bring-in');
  page.once('dialog', d => d.accept()); // read but not brought in: it asks first
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
}
/* ---------- Arrange photos: choose the main photo and the order ---------- */
{
  await page.goto(`${url}#g-TR-02`);
  await page.locator('[data-testid=arrange-photos]').click();
  await dialog.locator('[data-testid=arrange-list]').waitFor();
  const refs = async () => (await dialog.locator('[data-testid=arrange-row] b').allInnerTexts()).filter(t => /^REF-/.test(t));
  const before = await refs();
  if (before.length < 2) await fail('A piece with several photos lists them to arrange');
  if (!(await dialog.locator('[data-testid=arrange-save]').isDisabled())) await fail('Nothing to save until something moves');
  await dialog.locator('[data-testid=arrange-row]').nth(1).locator('[data-action=arrange-first]').click();
  if ((await refs())[0] !== before[1]) await fail('Make main photo moves it to the top');
  await dialog.locator('[data-action=arrange-move][data-i="0"][data-d="1"]').click();
  await dialog.locator('[data-action=arrange-move][data-i="1"][data-d="-1"]').click();
  await shot('arrange-photos');
  page.once('dialog', d => d.dismiss());
  await page.keyboard.press('Escape');
  if (!(await dialog.isVisible())) await fail('An unsaved order asks before it’s thrown away');
  await dialog.locator('[data-testid=arrange-save]').click();
  await eventually(async () => new RegExp(`${before[1]} is the main photo now`).test(await page.locator('#toast').innerText()), 'Saving says which is the main photo');
  await page.locator('[data-testid=arrange-photos]').click();
  await dialog.locator('[data-testid=arrange-list]').waitFor();
  if ((await refs())[0] !== before[1]) await fail('The new main photo stays first');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  // Drag to reorder right on the piece: drop the last photo first and it becomes the main one.
  const grid = page.locator('main [data-sortable=piece-photos]');
  const tiles = grid.locator('[data-sort-id]');
  const lastId = await tiles.last().getAttribute('data-sort-id');
  const from = await tiles.last().boundingBox(), to = await tiles.first().boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 - 10, from.y + from.height / 2, { steps: 3 });
  await page.mouse.move(to.x + 8, to.y + to.height / 2, { steps: 12 });
  await page.mouse.up();
  await eventually(async () => /Order saved/.test(await page.locator('#toast').innerText()), 'Dropping a photo saves the order');
  await eventually(async () => (await grid.locator('[data-sort-id]').first().getAttribute('data-sort-id')) === lastId && (await grid.locator('[data-sort-id]').first().locator('[data-testid=main-badge]').count()) === 1, 'The dropped photo is first and marked Main');
  if (await page.locator('#lightbox:not([hidden])').count()) await fail('Ending a drag doesn’t open the photo');
  await shot('photos-drag');
  // On a phone: press and hold, then drag. A quick swipe without the hold scrolls instead.
  {
    const cdp = await page.context().newCDPSession(page);
    const order = () => grid.locator('[data-sort-id]').evaluateAll(els => els.map(e => e.dataset.sortId));
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const before = await order();
    const c = await grid.locator('[data-sort-id]').nth(1).boundingBox();
    await touch('touchStart', c.x + 20, c.y + 20);
    for (let i = 1; i <= 5; i++) await touch('touchMove', c.x + 20, c.y + 20 - i * 25);
    await touch('touchEnd');
    await page.waitForTimeout(500);
    if ((await order()).join() !== before.join()) await fail('A quick swipe over the photos doesn’t reorder them');
    await grid.evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(800); // let the swipe's scroll settle before measuring
    const a = await grid.locator('[data-sort-id]').last().boundingBox(), b = await grid.locator('[data-sort-id]').first().boundingBox();
    await touch('touchStart', a.x + a.width / 2, a.y + a.height / 2);
    await page.waitForTimeout(450);
    for (let i = 1; i <= 12; i++) await touch('touchMove', a.x + a.width / 2 + (b.x + 10 - a.x - a.width / 2) * i / 12, a.y + a.height / 2 + (b.y + b.height / 2 - a.y - a.height / 2) * i / 12);
    await touch('touchEnd');
    await eventually(async () => (await order())[0] === before[before.length - 1], 'Press, hold and drag puts the photo first');
    await cdp.detach();
  }
  // From the photo viewer: "Make main photo" on a photo that isn't the main one.
  await page.locator('main [data-testid=photos] [data-action=thumb-view]').last().click();
  await page.locator('#lightbox:not([hidden])').waitFor();
  await page.locator('[data-testid=lb-extra]').click();
  await eventually(async () => /main photo now/.test(await page.locator('#toast').innerText()), 'Making a photo the main one says so');
  await eventually(async () => !(await page.locator('[data-testid=lb-extra]').count()), 'Once it’s the main photo the button goes');
  await shot('lightbox-make-main');
  await page.keyboard.press('Escape');
  await page.locator('#lightbox').waitFor({ state: 'hidden' });
  await page.goto(`${url}#closet`);
  await page.locator('main h1').first().waitFor();
}
// Tapping the tab you're on goes to the top.
await page.goto(`${url}#closet`);
await page.locator('main h1').first().waitFor();
await page.evaluate(() => window.scrollTo(0, 900));
await page.locator('nav.tabs a.tab[href="#closet"]').click();
await eventually(async () => (await page.evaluate(() => window.scrollY)) < 5, 'Tapping Closet again goes to the top');
/* ---------- Desktop layouts, both themes ---------- */
const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
desktop.on('pageerror', e => errors.push('desktop: ' + e.message));
await desktop.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
for (const [route, heading, name] of [['closet', 'Closet', 'closet'], ['g-TR-01', 'Wide pleated trousers', 'item'], ['looks', 'Looks', 'looks'], ['studio', 'Studio', 'studio'], ['settings', 'Settings', 'settings']]) {
  await desktop.goto(`${url}#${route}`);
  await desktop.locator('main h1').first().waitFor();
  await eventually(async () => desktop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Desktop ' + name + ' does not overflow');
  if (shots) for (const scheme of ['light', 'dark']) {
    await desktop.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await desktop.screenshot({ path: `${shots}/desktop-${name}-${scheme}.png`, fullPage: true });
  }
}
await desktop.close();
await browser.close();
if (errors.length) await fail(`Page errors:\n${errors.join('\n')}`);
console.log('Smoke test passed');
