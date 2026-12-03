# FORM

A private wardrobe catalogue: every piece with a permanent ID, its measurements (always with how
they were taken), photos, planned changes, and later outfits and visual studies.

Plain HTML, CSS and JavaScript, hosted free on GitHub Pages. Data lives in Supabase (free plan, no
card), locked to its owner by the database's own rules. This repository holds code only: never real
wardrobe data, photos, exports or keys.

## Status

Phase **1A: Catalogue in**: Closet, item detail, measurements with method, listed vs measured,
in/cm, comparison between pieces, planned changes, adding and editing pieces, and a dry-run CSV
import of the catalogue and reference index.

Phase **1B: Photos** (first part): photos resized on the device to JPEG (1600 px + 400 px, whole
frame, location removed), stored once in a private bucket and linked to several pieces, permanent
REF IDs, duplicate detection, filling imported reference placeholders, body reference photos, a
storage meter (warn 750 MB, pause at 900 MB), and a full backup .zip with checksums. Still to come
in 1B: restore from a backup (dry run), and archiving older photos.

## Commands

```
npm test              # unit tests
npm run test:smoke    # walks the preview in a phone-size browser (SHOTS=dir for screenshots)
npm run test:db       # database rules as owner, stranger and signed-out (tools/local-postgres.sh first)
npm run preview       # builds preview.html: the whole app in one file, with made-up pieces
```

## One-time setup (the owner does these)

1. **Supabase:** sign in with GitHub at supabase.com. Create projects `wardrobe` and
   `wardrobe-staging` in a US region. No card is asked for; never add one.
2. In each project: **Authentication → Sign In / Providers → Email**: keep email on, turn
   **Allow new users to sign up** off. **Authentication → Users → Add user**: add your own email.
   **Authentication → URL Configuration**: set the Site URL to the GitHub Pages address.
3. **SQL editor:** run each file in `supabase/migrations/` in order, once in each project (CI applies
   later migrations once its keys are set).
4. **Project Settings → API Keys:** copy the Project URL and the **publishable** key
   (`sb_publishable_…`) into `js/config/supabase.js`. Never copy a secret key (`sb_secret_…`) anywhere.
5. **GitHub:** Settings → Pages → deploy from branch `main`, folder `/`.
6. Optional, for CI migrations: repository secrets `SUPABASE_ACCESS_TOKEN`,
   `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `SUPABASE_STAGING_REF`,
   `SUPABASE_STAGING_DB_PASSWORD`.


## Claude connector (optional)

`supabase/functions/mcp` is an MCP server that lets Claude read and change the wardrobe as the
signed-in owner, under the same database rules; `supabase/functions/photo-fetch` fetches product
photos from shop links for the app. Tools live in `supabase/functions/_shared/form/connector.js`
(tested in `tests/db/connector.test.js`); `tools/sync-functions.mjs` copies the app's rules next to
them. Setup, once:

1. Run `supabase/migrations/0006_materials_and_activity.sql` (SQL Editor, with RLS).
2. Supabase dashboard: switch to asymmetric JWT signing keys; Authentication → OAuth Server: enable,
   allow dynamic client registration, authorization path `/oauth/consent`; URL Configuration: Site
   URL `https://<you>.github.io/wardrobe`.
3. GitHub secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_PROJECT_REF`. A push to `main` deploys both
   functions. Migrations are applied by hand unless the repository variable `AUTO_MIGRATE` is `true`.
4. Claude → Settings → Connectors → Add custom connector → `https://<ref>.supabase.co/functions/v1/mcp`.
