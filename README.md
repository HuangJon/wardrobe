# FORM

A private wardrobe catalogue: every piece with a permanent ID, its measurements (always with how
they were taken), photos, planned changes, and later outfits and visual studies.

Plain HTML, CSS and JavaScript, hosted free on GitHub Pages. Data lives in Supabase (free plan, no
card), locked to its owner by the database's own rules. This repository holds code only: never real
wardrobe data, photos, exports or keys.

## Status

Phase **1A: Catalogue in**. Closet, item detail, measurements with method, listed vs measured,
in/cm, comparison between pieces, planned changes, adding and editing pieces, and a dry-run CSV
import of the catalogue and reference index. Photo upload is phase 1B.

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
3. **SQL editor:** run `supabase/migrations/0001_catalogue.sql` once in each project (CI applies
   later migrations once its keys are set).
4. **Project Settings → API:** copy the Project URL and the `anon` public key into
   `js/config/supabase.js`. Never copy the `service_role` key anywhere.
5. **GitHub:** Settings → Pages → deploy from branch `main`, folder `/`.
6. Optional, for CI migrations: repository secrets `SUPABASE_ACCESS_TOKEN`,
   `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`, `SUPABASE_STAGING_REF`,
   `SUPABASE_STAGING_DB_PASSWORD`.
