/**
 * "Allow Claude to use your wardrobe?" When Claude (or another assistant) is added as a connector,
 * Supabase Auth sends the person here, signed in, to approve or refuse it.
 */
import { A, actions } from './state.js';
import { esc } from './dom.js';

const KEY = 'form:oauth';
/** Keeps an approval request from the address, so it survives signing in. */
export function pendingConsent() {
  const id = new URLSearchParams(location.search).get('authorization_id');
  try { if (id) sessionStorage.setItem(KEY, id); } catch { /* kept in memory below */ }
  if (id) history.replaceState(null, '', location.pathname + location.hash);
  try { return id || sessionStorage.getItem(KEY); } catch { return id; }
}
const clearConsent = () => { try { sessionStorage.removeItem(KEY); } catch { /* nothing kept */ } };

export async function startConsent(id) {
  A.consent = { id, stage: 'loading' };
  try {
    const d = await A.repo.oauth.details(id);
    if (!d.authorization_id && d.redirect_url) { clearConsent(); location.replace(d.redirect_url); return; }
    A.consent = { id, stage: 'ask', client: d.client?.client_name || d.client?.name || 'An assistant', uri: d.client?.client_uri || '', scope: d.scope || '' };
  } catch { A.consent = { id, stage: 'error' }; clearConsent(); }
  A.redraw();
}

export function consentView() {
  const c = A.consent;
  if (c.stage === 'loading') return '<section class="panel pad"><p class="muted">Checking the request…</p></section>';
  if (c.stage === 'error') return '<section class="panel pad stack"><h1>That request has expired</h1><p class="muted">Start connecting again from Claude.</p><button type="button" class="btn" data-action="consent-close">Back to your wardrobe</button></section>';
  if (c.stage === 'done') return '<section class="panel pad"><p class="muted">Going back…</p></section>';
  return `<section class="panel pad stack consent" data-testid="consent">
    <h1>Allow ${esc(c.client)} to use your wardrobe?</h1>
    ${c.uri ? `<p class="tiny muted">${esc(c.uri)}</p>` : ''}
    <div class="stack tight"><b class="small">It will be able to</b>
      <ul class="small"><li>See your pieces, measurements, photos, looks and how often you wear things</li>
      <li>Add and change pieces, measurements, vibes and product details</li>
      <li>Add photo links and save looks</li></ul></div>
    <div class="stack tight"><b class="small">It won’t be able to</b>
      <ul class="small"><li>Delete anything</li><li>See anyone else’s wardrobe</li></ul></div>
    <p class="tiny muted">Every change it makes is listed in Settings → Changes from Claude, where you can undo it. You can disconnect it in Claude’s connector settings at any time.</p>
    <div class="row gap8"><button type="button" class="btn grow" data-action="consent-deny">Don’t allow</button><button type="button" class="btn primary grow" data-action="consent-allow">Allow</button></div>
  </section>`;
}
async function answer(allow) {
  const c = A.consent;
  c.stage = 'done'; A.redraw();
  try {
    const d = allow ? await A.repo.oauth.approve(c.id) : await A.repo.oauth.deny(c.id);
    clearConsent();
    location.replace(d.redirect_url);
  } catch { A.consent = { id: c.id, stage: 'error' }; clearConsent(); A.redraw(); }
}
actions['consent-allow'] = () => answer(true);
actions['consent-deny'] = () => answer(false);
actions['consent-close'] = () => { A.consent = null; A.redraw(); };
