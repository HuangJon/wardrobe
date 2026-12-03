/** Signing in with an emailed link. Only the owner's account exists; nobody can sign up from here. */
import { A, actions, inputs } from './state.js';
import { esc } from './dom.js';
import { APP_NAME } from '../config/app.js';

export function signInView() {
  const s = A.signIn || {};
  return `<section class="panel pad stack signin">
    <h1>${esc(APP_NAME)}</h1>
    ${s.sent ? `<p>Check <b>${esc(s.email)}</b> for a sign-in link, then open it on this device.</p><button type="button" class="link" data-action="signin-again">Use a different email</button>`
      : `<p class="muted">Your wardrobe, measurements and studies. Private to you.</p>
      ${(() => { try { return sessionStorage.getItem('form:oauth'); } catch { return null; } })() ? '<p class="small">Sign in to approve the assistant that asked to use your wardrobe.</p>' : ''}
      <label class="f"><span>Email</span><input id="signinEmail" type="email" autocomplete="email" inputmode="email" enterkeyhint="send" value="${esc(s.email || '')}" data-input="signin-email"></label>
      ${s.error ? `<p class="small nudge" role="alert">${esc(s.error)}</p>` : ''}
      <button type="button" class="btn primary" data-action="signin-send">Email me a sign-in link</button>`}
  </section>`;
}

inputs['signin-email'] = el => { A.signIn = { ...(A.signIn || {}), email: el.value.trim() }; };
actions['signin-send'] = async () => {
  const email = A.signIn?.email || '';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { A.signIn = { email, error: 'That doesn’t look like an email address.' }; A.redraw(); return; }
  try {
    await A.repo.auth.sendLink(email);
    A.signIn = { email, sent: true };
  } catch {
    // The same message whether or not the account exists, so the page doesn't reveal who has one.
    A.signIn = { email, sent: true };
  }
  A.redraw();
};
actions['signin-again'] = () => { A.signIn = {}; A.redraw(); };
