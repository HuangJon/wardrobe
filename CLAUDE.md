# FORM (wardrobe app): project context

Every session starts here. The full plan is **Wardrobe App Spec v1.1** in my Fashion project
(Claude); it wins over anything below that disagrees. Priorities, in order: **1) catalogue the
wardrobe; 2) from it, reliably give visual studies the right information.** Built on the patterns of
**Where's my money** (github.com/HuangJon/budget-planner).

---

## 1. How I like to work

- **Preview first.** Build a working preview and show it before pushing anything. One preview
  page is kept up to date and republished after each change.
- **Two branches.** Push to `test` freely; that publishes to a staging site with fake data. Push
  to `main` (live) **only when I say "push" / "push it"**.
- **Run every test before each commit.** Fix what breaks; don't skip or weaken a test to get
  through.
- **Short, plain answers.** No jargon in what I read or in the app. Say what changed and what I'll
  see, not how it was built.
- **When I say "step back", rethink the whole flow**, propose it briefly (a small sketch helps), and
  wait for a yes before building something big. Small, clear fixes: just do them.
- **After building, test it end to end and look at it** (screenshots at phone width, light and
  dark) before telling me it's done. Say what you checked and what's still a limit.
- **Never put personal data in code, tests or example data**: no real names, merchants, brands I
  own, sizes, emails or account ids. Use generic made-up examples. (In the budget app we had to
  scrub and rewrite history once. Don't repeat that.)
- Commits: one per finished change, with a message that says what it does for the user.

## 2. Stack

- **Plain HTML, CSS and JavaScript modules.** No framework, no build step for the real site;
  `esbuild` only bundles the single-file preview (`tools/build-preview.mjs`).
- **GitHub Pages** hosts the site, from a **public** repo (Pages is free only for public repos; no
  data is ever in the repo). Bump `CACHE` in `sw.js` with `APP_VERSION` on every live release.
- **Supabase Free**: Postgres with row level security, email-link Auth, private Storage (phase 1B).
  **$0, no card on file, ever.** A second project, `wardrobe-staging`, gets the `test` branch's
  migrations, with fake data only. Free projects pause after a week unused; daily use keeps it awake.
- **PWA**: manifest, icons and a service worker that caches **the app shell only**, never wardrobe
  data or photos.
- Node 22; Playwright for browser tests (`CHROME_PATH` can point at an installed Chrome).

### Photos (phase 1B)
- Working copies in Supabase Storage, private bucket, owner-only. Resize in the browser to **JPEG**
  (~q0.8, 1600 px long edge + 400 px thumbnail), whole frame, no crop. **Not WebP**: iPhone Safari
  can't encode it and silently makes PNG.
- File picker: `accept="image/*"`, never `image/heic` (a Safari bug turns JPEGs into HEIC). iPhone
  Safari converts HEIC to JPEG and drops the date taken, so take the capture date from the file.
- Originals stay on the phone or iCloud. The monthly full export (records + images + checksums) is
  saved to Google Drive: the free plan keeps no backups of its own.
- Display images as blob → object URL in memory; revoke on sign-out. Never cache them.

## 3. Code layout and patterns

```
index.html            one page; CSP meta with a sha256 hash for the one inline script
css/                  tokens.css (colours as variables, light + dark), base, screens, theme, app
js/main.js            start-up, routing (#hash), subscriptions, the click/change/input dispatch
js/config/            app.js (name, version, limits), supabase.js (public URL + anon key)
js/core/              pure logic, no DOM, fully unit-tested
js/data/              tables.js, repository.js over two backends: backend-supabase.js and backend-local.js
js/ui/                one module per screen or popup
tools/build-preview.mjs   bundles everything into preview.html using the local backend
tests/unit  tests/e2e  tests/db  supabase/migrations
```

- **core/ is pure.** Money in **integer cents**. Dates as `'YYYY-MM-DD'` strings and months as
  `'YYYY-MM'`, never `Date` objects in data. For the wardrobe: **measurements as integer
  millimetres** (like cents), shown in inches or cm by a per-person setting. Never store floats.
- **One repository, two backends.** The local backend (localStorage, same API, emits changes
  after a short delay) runs the preview and the browser tests with no network. Supabase runs the
  real site. Writes are change sets with revisions (see below); other devices' changes appear when
  the app comes back on screen.
- **UI by delegation, no framework:**
  - Screens are functions returning HTML strings.
  - Buttons carry `data-action="name"`, selects `data-change`, text boxes `data-input`. Handlers are
    registered in `actions[...]`, `changes[...]` and `inputs[...]`, and one listener in `main.js`
    dispatches them.
  - Shared state lives in one object `A` (in `ui/state.js`). `render()` redraws the page.
  - **Escape everything** with `esc()` when building HTML. There is a test that imports
    `<img onerror>` text and checks it never runs.
- **Popups ("sheets")** are `<dialog>` with a stack: `openChild()` opens one on top, Back steps out
  one level, and the last Back closes it. `registerSheet(kind, draw)` lets a popup redraw itself
  when data changes (the `LIVE` list). A handler that changes popup state must **redraw**. We had
  a bug where picking from a list did nothing visible because it didn't.
- **Writes are optimistic.** `send(promise)` reports failures; the screen updates right away.
- **Undo, not "Are you sure?"** Every destructive action shows a toast with Undo (delete, move,
  clear). Soft-delete (`deleted: true`) so Undo and "bring back" are easy.
- **Remember small choices per device** in localStorage (last filter, last account picked),
  wrapped in try/catch with an in-memory fallback.
**This repo:** `js/data/tables.js` lists every table and writable field; `backend-local.js` (preview,
tests) and `backend-supabase.js` both send change sets `{ insert: {table: [rows]}, update: [{table,
id, revision, fields}] }`. On Supabase they go through one SQL function, `apply_writes`: all or
nothing, stale revision → `conflict`. The whole catalogue is loaded into memory (it's small) and
reloaded when the app comes back on screen.
- **Derive, don't store**: totals, "missing this month" and groupings are computed from the data.
  Store only facts.

## 4. Security (Supabase)

- Every table: `owner_id` set by the database (trigger), RLS policies owner-only for select /
  insert / update, **no delete grant** (rows are marked `deleted`). Links between tables use
  composite foreign keys `(owner_id, id)`, so nothing can point at another owner's row.
- Triggers keep `revision`, `owner_id`, `created_at`, catalogue IDs and link targets from changing.
- Check constraints on every field (lengths, enums, ranges): the database refuses what the app
  should never send.
- **Tests** (`tests/db/rls.test.js`, plain Postgres + `tests/db/auth-stub.sql`) run as the owner, a
  stranger and a signed-out visitor. Every new table, field or action gets an allowed **and** a
  refused test.
- Only the public anon key is in the repo (`js/config/supabase.js`); **never the service_role key**.
  Sign-ups are off in the project; `signInWithOtp` uses `shouldCreateUser: false`.
- CSP meta with the inline script's sha256 (unit-tested). `esc()` everything. Signing out reloads
  the page so nothing private stays in memory.

## 5. Tests and CI

- `npm test`: unit tests for `core/`, the service worker list, CSP hash, and that the migration has
  every column the app writes, with RLS on.
- `npm run test:db`: database rules (start Postgres with `tools/local-postgres.sh`; CI uses a
  service container).
- `npm run test:smoke`: Playwright walks the preview build at 390 px like a person would: filters,
  measurements (method required), units, comparison, changes, editing, XSS, import twice, new ID,
  Undo. `SHOTS=dir` writes light and dark screenshots.
- CI (`test.yml`): all three on every push; then applies migrations to staging (`test`) or live
  (`main`) when the Supabase secrets are set.
- Things that bit us in tests: on a phone the popup footer hides while typing, so blur the box
  before pressing the footer button. Rebuild the preview before screenshots. Use specific locators.

## 6. UX lessons (apply them from day one)

- **The button says exactly what will happen**: "Add 3 and mark 42 as Ally", not "Save". A disabled
  button explains why nearby.
- **One obvious next step per screen**; secondary things fold away ("Show 12 older", collapsible
  sections).
- **Long lists become a grid of time × category** instead of a pile. For imports, a grid of months
  by accounts with ✓ for in and + for missing turned 48 files a year into one small table. The
  wardrobe equivalent: a grid of categories × seasons, or a calendar of what was worn.
- **Badges for "where it came from"** (a small pill on each row). Tapping a badge filters to it.
  A badge inside a row must be its own button laid over the row, not nested inside the row's
  button (invalid HTML, and it breaks keyboard use).
- **Draw icons as inline SVG**, not text characters like ✓ or ○, which sit off-centre in some
  fonts. Counts go beside an icon in a small pill.
- **Never lose the user's place**: Back steps out one level at a time; opening a related thing
  stacks a popup instead of jumping pages.
- **Explain why the app chose something**: "Picked Chase card because files named with 1234 came
  from it before." The user can always change it.
- **Plain words.** I found "tag" confusing when the screen said "account". Pick one word, use it
  everywhere, and show it (a visible badge) where people expect to see it.
- **Light and dark mode** from shared colour tokens. Check both at 390px wide, with a 16px gutter
  and no sideways scrolling.
- Phone first: 44px tap targets, sticky footer button, `inputmode` on number fields, `enterkeyhint`.
- A short first-run tour, and helpful empty states ("Nothing here yet. Add your first item").
- Small percentages on tiny bases look absurd ("up 9663%"): only compare when there's enough data.

## 7. The wardrobe app: a starting point

**Things in it**
- **Item**:
  - name, category (tops, bottoms, outerwear, shoes, bags, accessories…), brand, colour(s),
    material, season(s), size label;
  - status (have / wishlist / sold / donated), purchase date, price in cents, where bought, notes;
  - photos (front, back, detail, label), tags.
- **Measurements** per item, in mm, by garment type:
  - tops/outerwear: pit to pit, shoulder, sleeve, back length;
  - bottoms: waist, rise, inseam, thigh, leg opening;
  - shoes: insole length, width.

  Keep a **body measurements** profile too. The payoff is comparing a new item's measurements to
  ones that already fit well ("2 cm longer in the sleeve than your best-fitting jacket").
- **Brand size notes**: "In Brand X I'm a M; their M runs 2 cm longer".
- **Outfits / lookbook**: a set of items, an optional photo of it worn, occasion, season, rating.
- **Wear log**: date + outfit or items, which gives **cost per wear** and "not worn in 6 months".

**Screens**
1. Closet: a photo grid with filters (category, colour, season, status). Tap an item for its detail.
2. Item detail: photos, facts, measurements (with the unit switch), outfits it's in, wear count and
   cost per wear.
3. Lookbook: outfits as photo cards. Building one means tapping items from the closet.
4. Add item: camera first (take or pick a photo, then fill in the details), with brand and size
   remembered from the last item.
5. Insights: spending by month and category, most and least worn, cost per wear. Optionally import
   clothes purchases from the budget app's CSV export.

**Build order** (spec v1.1, each through preview → `test` → my "push"):
0. Phase 0 tests: real iPhone JPEG sizes and HEIC handling; what ChatGPT and Claude can read and
   return on my plans; free limits re-checked; one study done by hand and timed.
1A. **Catalogue in** (done in the first build): import, Closet, Item, measurements with method.
1B. Catalogue complete: photo capture, one photo linked to many pieces, completeness, backup export
   (built), then restore dry run and archiving older photos.
1C. Daily outfit photo = wear log (tag garments; "to tag" list; logging coverage).
2B-lite. Prepare visual study + handoff import (proposals as a manual to-do list).
2A. Lookbook. 2C. Proposal inbox. 3. Style profile + insights. 4. Spending. 5. Optional MCP.
