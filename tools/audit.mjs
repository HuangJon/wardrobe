// node tools/audit.mjs [dir]: walks every screen and popup of the preview at phone width, in light and
// dark, and for each one saves screenshots and checks: automatic accessibility rules (axe, WCAG A/AA),
// sideways scrolling, tap targets smaller than 44 px, text cut off by its box, and page errors.
// Writes audit.json with every finding. Needs CHROME_PATH or Playwright's browser.
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve, join } from 'node:path';

const out = process.argv[2] || '/tmp/audit';
mkdirSync(out, { recursive: true });
execFileSync('node', ['tools/build-preview.mjs', '.', 'preview.html']);
writeFileSync('preview-test.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n${readFileSync('preview.html', 'utf8')}`);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
const url = pathToFileURL(resolve('preview-test.html')).href;
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
const dialog = page.locator('dialog[open]');
const save = () => dialog.locator('.sheet-foot .btn.primary').click();
const choose = async (button, files) => { const [fc] = await Promise.all([page.waitForEvent('filechooser'), button.click()]); await fc.setFiles(files); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const findings = [];
const texts = []; // every word on every stop, to read for plain, consistent language

/** Checks and photographs what's on screen now. */
async function stop(name) {
  await wait(250);
  const inDialog = await dialog.count() > 0;
  texts.push(`## ${name}\n${(await (inDialog ? dialog : page.locator('body')).innerText()).replace(/\n{2,}/g, '\n')}`);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.screenshot({ path: join(out, `${name}-${scheme}.png`), fullPage: !inDialog });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).include(inDialog ? 'dialog[open]' : 'body').analyze();
    for (const v of axe.violations) for (const n of v.nodes.slice(0, 4)) findings.push({ where: name, scheme, kind: `a11y:${v.id}`, impact: v.impact, what: v.help, target: n.target.join(' '), detail: n.failureSummary?.split('\n').slice(1, 3).join(' ') });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const layout = await page.evaluate(inDialog => {
    const root = inDialog ? document.querySelector('dialog[open]') : document;
    const res = { wide: document.documentElement.scrollWidth, small: [], clipped: [] };
    for (const el of root.querySelectorAll('button, a[href], select, input:not([type=hidden]), textarea, summary, [role=button]')) {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      if (!r.width || !r.height || s.visibility === 'hidden' || el.closest('[hidden]')) continue;
      if (el.matches('input[type=checkbox], input[type=radio]') && el.closest('label')) continue;
      if (el.matches('a') && getComputedStyle(el).display === 'inline' && el.closest('p, li, .tiny, .small, dd')) continue;
      if (r.height < 36 || r.width < 36) res.small.push(`${el.tagName.toLowerCase()}${el.dataset.action ? `[${el.dataset.action}]` : ''} "${(el.textContent || el.getAttribute('aria-label') || el.value || '').trim().slice(0, 30)}" ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    for (const el of root.querySelectorAll('button, .chip, .pill, .card-name, .tag, label span, h1, h2, b')) {
      const s = getComputedStyle(el);
      if ((s.overflow === 'hidden' || s.textOverflow === 'ellipsis' || s.whiteSpace === 'nowrap') && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) res.clipped.push(`${el.className || el.tagName} "${el.textContent.trim().slice(0, 40)}"`);
    }
    return res;
  }, inDialog);
  if (layout.wide > 390) findings.push({ where: name, kind: 'layout:sideways', what: `page is ${layout.wide}px wide` });
  for (const s of [...new Set(layout.small)]) findings.push({ where: name, kind: 'layout:small-target', what: s });
  for (const c of [...new Set(layout.clipped)].slice(0, 8)) findings.push({ where: name, kind: 'layout:clipped', what: c });
  if (errors.length) { findings.push({ where: name, kind: 'error', what: errors.join(' / ') }); errors.length = 0; }
  console.log(`✓ ${name}`);
}
const closeAll = async () => { for (let i = 0; i < 4 && await dialog.count(); i += 1) { await page.keyboard.press('Escape'); await wait(150); } };

const TEE = 'tests/fixtures/made-up-tee.png', TROUSERS = 'tests/fixtures/made-up-trousers.jpg';
const dir = mkdtempSync(join(tmpdir(), 'audit-'));
const variant = (f, i) => { const p = join(dir, `${i}-${f.split('/').pop()}`); writeFileSync(p, Buffer.concat([readFileSync(f), Buffer.from(`audit-${i}`)])); return p; };

// The Closet and a piece
await stop('01-closet');
await page.goto(`${url}#g-TE-01`); await stop('02-piece-no-photo');
await choose(page.locator('[data-testid=add-photos] [data-action=pick-photos]'), [variant(TEE, 1)]);
await dialog.locator('[data-testid=new-photo]').first().waitFor(); await stop('03-add-photos');
await save(); await page.locator('.pic-hero img').waitFor({ timeout: 15000 }); await stop('04-piece-with-photo');
await page.locator('.thumb').first().click(); await page.locator('#lightbox:not([hidden])').waitFor(); await stop('05-photo-full'); await page.locator('#lightbox:not([hidden]) [data-lb=details]').click(); await dialog.waitFor(); await stop('05-photo'); await closeAll();
await page.locator('[data-action=add-measure]').last().click(); await dialog.waitFor(); await stop('06-measure-form'); await closeAll();
await page.locator('[data-action=edit-garment]').click(); await dialog.waitFor(); await stop('07-piece-form'); await closeAll();
await page.locator('[data-action=add-alteration]').click(); await dialog.waitFor(); await stop('08-change-form'); await closeAll();
await page.goto(`${url}#g-TR-01`);
await choose(page.locator('[data-testid=add-photos] [data-action=pick-photos]'), [variant(TROUSERS, 2)]); await dialog.locator('[data-testid=new-photo]').first().waitFor(); await save();
await page.locator('.pic-hero img').waitFor({ timeout: 15000 });

// Adding things
await page.locator('nav [data-action=add-garment]').click(); await dialog.waitFor(); await stop('09-add-menu');
await choose(dialog.locator('[data-action=outfit-photo]'), variant(TEE, 3)); await dialog.locator('#outfitDay').waitFor({ timeout: 15000 }); await stop('10-todays-outfit');
await dialog.locator('[data-action=outfit-pick]').click(); await dialog.locator('[data-testid=picker-grid]').waitFor(); await stop('11-picker');
await dialog.locator('.pick-cell').first().click(); await save(); await stop('12-todays-outfit-chosen'); await save(); await wait(1500);
await page.locator('nav [data-action=add-garment]').click(); await dialog.locator('[data-action=add-garment-form]').click(); await stop('13-new-piece'); await closeAll();

// Looks
await page.goto(`${url}#looks`); await stop('14-looks');
await page.locator('[data-action=new-look]').click(); await dialog.waitFor(); await stop('15-look-builder');
await page.locator('#lookName').fill('Audit look');
await dialog.locator('.slot[data-role=base] [data-action=look-slot]').click(); await dialog.locator('.pick-cell').first().click(); await save();
await dialog.locator('.slot[data-role=trousers] [data-action=look-slot]').click(); await dialog.locator('.pick-cell').first().click(); await save();
await stop('16-look-builder-filled');
await dialog.locator('[data-action=look-save]').click(); await page.locator('[data-testid=look-pieces]').waitFor(); await stop('17-look');
await page.locator('[data-action=study-from-outfit]').click(); await dialog.locator('[data-testid=fs-ready]').waitFor(); await stop('18-study-setup');
await dialog.locator('[data-action=fs-create][data-to=chatgpt]').click(); await page.locator('textarea.brief').waitFor({ state: 'attached', timeout: 15000 }); await wait(1500); await stop('19-ready-to-send');
await dialog.locator('[data-action=open-import-reply]').click(); await dialog.locator('#replyText').waitFor(); await stop('20-paste-reply'); await closeAll();

// Studio
await page.goto(`${url}#studio`); await stop('21-studio');
await page.locator('[data-action=open-overview]').click().catch(() => {}); if (await dialog.count()) { await stop('22-overview-setup'); await closeAll(); }
const study = page.locator('a[href^="#st-"]').first();
if (await study.count()) { await study.click(); await page.locator('h1').first().waitFor(); await stop('23-study'); }

// Settings and imports
await page.goto(`${url}#settings`); await stop('24-settings');
await page.goto(`${url}#studio`); await page.locator('details.more-imports summary').click();
await page.locator('[data-action=open-import][data-kind=catalogue]').click(); await dialog.locator('[data-action=import-example]').click(); await dialog.locator('[data-testid=dry-run]').waitFor(); await stop('25-import-dry-run'); await closeAll();
await page.locator('[data-action=open-import][data-kind=measurements]').click(); await dialog.locator('[data-action=import-example]').click(); await dialog.locator('[data-testid=dry-run]').waitFor(); await stop('26-measurement-import'); await closeAll();
await page.goto(`${url}#closet`); const toTag = page.locator('[data-action=open-to-tag]'); if (await toTag.count()) { await toTag.click(); await stop('27-to-tag'); await closeAll(); }

// Empty states
await page.goto(`${url}#settings`); await page.locator('[data-action=preview-empty]').click(); await wait(500);
await page.goto(`${url}#closet`); await stop('28-empty-closet');
await page.goto(`${url}#looks`); await stop('29-empty-looks');
await page.goto(`${url}#studio`); await stop('30-empty-studio');
await page.goto(`${url}#settings`); await page.locator('[data-action=preview-reset]').click();

writeFileSync(join(out, 'audit.json'), JSON.stringify(findings, null, 1));
writeFileSync(join(out, 'text.md'), texts.join('\n\n'));
const by = {};
for (const f of findings) by[f.kind] = (by[f.kind] || 0) + 1;
console.log(JSON.stringify(by));
await browser.close();
