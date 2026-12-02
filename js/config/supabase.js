/**
 * The live project's public address and public ("anon") key. Both are meant to be public: every
 * table is locked to its owner by the database's own rules, so the key alone opens nothing.
 * Never put the service_role key here or anywhere in this repository.
 * Fill these in from Supabase → Project Settings → API. Empty means "not set up yet".
 */
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';
/** Pinned so a library update never changes the app without a release. */
export const SUPABASE_JS_VERSION = '2.120.0';
