/**
 * The real database (Supabase: Postgres with owner-only rules). Every change set goes through one
 * database function, apply_writes, so it lands whole or not at all and a stale revision is refused.
 * Responses are never stored on the device (see the caching rules in the spec).
 */
import { TABLES, pick } from './tables.js';

export async function loadSupabaseSdk(version) {
  const url = `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@${version}/+esm`;
  return import(/* @vite-ignore */ url);
}

const PAGE = 1000;

export function createSupabaseBackend({ url, anonKey }, sdk) {
  const client = sdk.createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    // Wardrobe data is never kept by the browser's cache.
    global: { fetch: (input, init = {}) => fetch(input, { ...init, cache: 'no-store' }) },
  });
  const fail = error => { throw Object.assign(new Error(error.message), { code: error.code === 'P0001' && /conflict/i.test(error.message) ? 'conflict' : error.code }); };
  const asUser = s => (s?.user ? { id: s.user.id, email: s.user.email } : null);
  let session = null;

  return {
    kind: 'supabase',
    client,
    async start() { const { data } = await client.auth.getSession(); session = data.session; return asUser(session); },
    auth: {
      current: () => asUser(session),
      onChange: cb => client.auth.onAuthStateChange((_event, s) => { session = s; cb(asUser(s)); }).data.subscription.unsubscribe,
      /** Only an existing account can get a link: sign-ups are off in the project and refused here too. */
      sendLink: async email => {
        const { error } = await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
        if (error) fail(error);
      },
      signOut: async () => { await client.auth.signOut(); session = null; },
    },
    uid: () => session?.user?.id || null,
    /** Approving an assistant (Claude) that asks to use the wardrobe through the connector. */
    oauth: {
      details: async id => { const { data, error } = await client.auth.oauth.getAuthorizationDetails(id); if (error) fail(error); return data; },
      approve: async id => { const { data, error } = await client.auth.oauth.approveAuthorization(id); if (error) fail(error); return data; },
      deny: async id => { const { data, error } = await client.auth.oauth.denyAuthorization(id); if (error) fail(error); return data; },
    },
    /** A photo from a shop's link, fetched by the photo-fetch function (shops don't let pages do it). */
    async fetchPhoto(link) {
      const res = await fetch(`${url}/functions/v1/photo-fetch`, {
        method: 'POST', cache: 'no-store',
        headers: { authorization: `Bearer ${session?.access_token || ''}`, apikey: anonKey, 'content-type': 'application/json' },
        body: JSON.stringify({ url: link }),
      });
      if (!res.ok) { let reason = 'The photo couldn’t be fetched.'; try { reason = (await res.json()).error || reason; } catch { /* not json */ } throw Object.assign(new Error('fetch'), { reason }); }
      return res.blob();
    },
    /** Adds a file to the private bucket. A file already there from an earlier try counts as done. */
    async uploadImage(key, blob) {
      const { error } = await client.storage.from('photos').upload(key, blob, { contentType: 'image/jpeg', cacheControl: '60', upsert: false });
      if (error && !/exists|duplicate/i.test(error.message || '')) fail(error);
    },
    /** Fetches a file with the signed-in session; the browser isn't allowed to keep a copy. */
    async getImage(key) {
      const { data, error } = await client.storage.from('photos').download(key);
      if (error) fail(error);
      return data;
    },
    async select(table) {
      if (!TABLES[table]) throw new Error(`Unknown table ${table}`);
      const out = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client.from(table).select('*').order('created_at').range(from, from + PAGE - 1);
        if (error) fail(error);
        out.push(...data);
        if (data.length < PAGE) return out;
      }
    },
    async apply(writes) {
      const clean = {
        insert: Object.fromEntries(Object.entries(writes.insert || {}).map(([t, rows]) => [t, rows.map(r => pick(t, r))])),
        update: (writes.update || []).map(u => ({ table: u.table, id: u.id, revision: u.revision, fields: pick(u.table, u.fields) })),
      };
      const { error } = await client.rpc('apply_writes', { writes: clean });
      if (error) fail(error);
    },
    /** Other devices' changes arrive when the app comes back to the screen (main.js reloads then). */
    onChange: () => () => {},
  };
}
