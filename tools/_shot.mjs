import { chromium } from 'playwright';
const [,, hash, out, w = '390', h = '844', click = ''] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.route(/fonts\./, r => r.abort());
await p.goto('file:///home/claude/src/wardrobe/preview.html' + hash); await p.waitForTimeout(900);
if (click) { await p.locator(click).first().click(); await p.waitForTimeout(500); }
await p.screenshot({ path: out });
const c = await p.locator('[data-testid=card]').first().boundingBox().catch(() => null);
console.log('first card top', c && Math.round(c.y), errs.join(' | '));
await b.close();
