/**
 * The live project's address and publishable key (sb_publishable_…, which replaced the "anon"
 * key). Both are meant to be public: every table and photo is locked to its owner by the
 * database's own rules, so the key alone opens nothing. Never put a secret key (sb_secret_… or
 * the old service_role key) here or anywhere in this repository. Empty means "not set up yet".
 */
export const SUPABASE_URL = 'https://axatsgihfefqljndedyk.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_smMWZ10b3ysJZvJ7nekCOQ_bEBdbIDE';
/** Pinned so a library update never changes the app without a release. */
export const SUPABASE_JS_VERSION = '2.120.0';
