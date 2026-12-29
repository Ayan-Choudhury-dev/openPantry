# Self-Host One-Household Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make openPantry local-first with one optional PocketBase backend that self-bootstraps a single household server and serves a read-only web dashboard.

**Architecture:** PocketBase migrations own the schema and rules; hooks handle first-run setup and pairing-code redemption; the web page becomes setup + household dashboard with read-only pantry/shopping lists. The app drops Supabase/PostgREST, stores only PocketBase config, and simplifies onboarding to local-only.

**Tech Stack:** Expo SDK 58 / React Native / TypeScript, PocketBase 0.23.x JSVM hooks + migrations, vanilla HTML/JS web page, Node 22 test scripts.

**Spec:** `docs/superpowers/specs/2026-12-29-self-host-one-household-design.md`

## Global Constraints

- One household per PocketBase server; every authenticated account is a member.
- Phone works fully offline with no account/server.
- PocketBase is the only backend in the app; no `@supabase/supabase-js` imports/deps.
- `pairing_codes` list/view/update/delete are superuser-only; redemption goes through `POST /api/openpantry/redeem`.
- Web page is read-only for pantry/shopping data; no edit controls.
- F-Droid flavor must stay buildable: no Google Play Services, ML Kit, Firebase, or Install Referrer.
- Do not commit or tag unless the user asks.

## Review Focus

- Setup hook called when server is already initialized — must reject, not overwrite or create a second household.
- Invalid/expired/already-used pairing code — redeem returns null/generic error and never leaks codes.
- Old PostgREST config on phone — app stays local-only, never crashes, local pantry untouched.
- Empty or missing web data — page shows empty states instead of broken counts/lists.
- Unauthenticated web/API access — pantry/shopping/user lists are not readable without sign-in.

---

### Task 1: PocketBase migrations, auto-mounted schema, smoke harness

**Files:**
- Create: `backend/pocketbase/pb_migrations/1767000000000_openpantry_init.js`
- Create: `scripts/backend-smoke.mjs`
- Modify: `backend/pocketbase/docker-compose.yml`
- Modify: `backend/pocketbase/.env.example`
- Delete: `backend/pocketbase/collections.json`, `scripts/pocketbase-bootstrap.mjs`
- Modify: `scripts/preflight.sh` (remove any stale bootstrap reference if present)

**Interfaces:**
- Produces: collections `houses`, `inventory`, `shopping_list`, `consumption_logs`, `house_options`, `pairing_codes`, plus `users.invite_code`/`users.invite_expires`.
- Produces: rules: all data/users collections `@request.auth.id != ""`; `pairing_codes` list/view/update/delete `null`, create `@request.auth.id != ""`.
- Produces: compose mount `./pb_migrations:/pb_migrations:ro`; `.env.example` only `PORT=8090`.

- [ ] **Step 1: Write migration** creating every collection/field/index exactly matching current `collections.json`, plus users invite fields; include down migration removing created collections/fields.
- [ ] **Step 2: Update compose/env** — add migrations volume; remove `PB_ADMIN_*` from `.env.example`; delete `collections.json` and `scripts/pocketbase-bootstrap.mjs`.
- [ ] **Step 3: Write `scripts/backend-smoke.mjs`** — accepts `PB_BIN`; temp dir copies migrations/hooks/web; spawns `serve` on free port; `/api/health`; asserts `/api/openpantry/status` initially initialized=false; assert unauthenticated `GET /api/collections/inventory/records` and `pairing_codes/records` are rejected; run setup hook; assert initialized=true and second setup rejected; authenticate; assert one `houses` record; create pairing code via authenticated API; redeem unauthenticated; assert second redeem fails; assert `GET /` returns openPantry HTML.
- [ ] **Step 4: Run smoke** — download PocketBase 0.23.12 darwin_arm64 binary to `/tmp`, run `PB_BIN=... node scripts/backend-smoke.mjs` (setup/redeem steps will fail until Task 2).
- [ ] **Step 5: Commit** — only if user requested; otherwise leave working tree.

### Task 2: Setup/redeem/status hooks + web first-run/sign-in flow

**Files:**
- Modify: `backend/pocketbase/hooks/main.pb.js` (or split to `openpantry.pb.js`; one hook file for all routes)
- Modify: `backend/pocketbase/web/index.html` (boot, setup section, legacy claim/sign-in, sign out)
- Test: `scripts/backend-smoke.mjs`

**Interfaces:**
- `GET /api/openpantry/status` → `{ initialized: boolean }`.
- `POST /api/openpantry/setup` body `{ houseName, name, email, password }` → 200 `{ email, house_id }`; 400 invalid input; 409 already initialized. Creates first user + first house atomically, password min 8, requires non-empty houseName/email.
- `POST /api/openpantry/redeem` body `{ code }` → 200 `{ house_id }` or 400 `{ message }`; no auth; checks 6-char uppercase code, expiry, deletes only on success.
- Existing `POST /api/openpantry/claim` unchanged.

- [ ] **Step 1: Implement hooks** using JSVM API verified against local PocketBase 0.23.12 binary; setup uses transaction, `$app.countRecords("users")`, `$security.randomString` for house `uid`; status public; redeem public.
- [ ] **Step 2: Update web boot** — on load: invite param → claim; valid auth → render; else fetch status → setup vs signin. Add setup card with household name, your name, email, password; POST setup then `authWithPassword` then render; show server error inline.
- [ ] **Step 3: Update sign-out** — clear auth + unsubscribe live subscriptions + show sign-in (re-fetch status not needed).
- [ ] **Step 4: Run smoke** — setup/redeem/status/rules all pass; claim still works with invite fields.
- [ ] **Step 5: Commit** — if requested; otherwise leave.

### Task 3: Web read-only pantry + shopping list + live updates

**Files:**
- Modify: `backend/pocketbase/web/index.html`
- Test: extend `scripts/backend-smoke.mjs`

**Interfaces:**
- Pantry section after Household: search input (`id=pantry-search`), read-only rows name/qty/category/location; empty states `"No items yet. Upload a pantry from a phone."` and no-match message.
- Shopping section: read-only rows grouped To buy / Purchased, empty state `"Shopping list is empty."`.
- After successful auth, subscribe to `inventory` and `shopping_list` with `pb.collection(...).subscribe('*', refresh)`; refresh data without hiding page/skeleton; unsubscribe before sign-out.

- [ ] **Step 1: Add render data fetch** for `shopping_list`; add `renderLists` / search filtering.
- [ ] **Step 2: Add HTML sections** and styles (reuse existing `.row`, `.meta`, `.tag`, inputs).
- [ ] **Step 3: Add realtime subscriptions** with cleanup on sign-out; guard duplicate subscribe on re-render.
- [ ] **Step 4: Smoke test** — authenticated create inventory/shopping records via API, fetch `/` can't run JS, but assert HTML contains section ids; run page JS smoke via smoke script? At minimum fetch HTML and assert ids/copy; verify PocketBase realtime endpoint reachable.
- [ ] **Step 5: Commit** — if requested; otherwise leave.

### Task 4: App server config + sync — PocketBase only

**Files:**
- Delete: `lib/supabase.ts`
- Modify: `lib/serverConfig.ts`
- Modify: `lib/sync.ts`
- Modify: `lib/pocketbase.ts`
- Modify: `package.json` / `package-lock.json` (remove `@supabase/supabase-js`)
- Modify: `NOTICE.md`
- Test: `lib/serverConfig.test.ts`

**Interfaces:**
- `ServerConfig { url: string; token: string }`; `normalizeAddress(raw)`; `getServerConfig`, `saveServerConfig`, `saveServerToken`, `clearServerConfig`, `hasLegacyServerConfig`.
- Store rows: `server_url`, `server_token`, `server_backend='pocketbase'`. Legacy = `server_url` present with backend missing/`postgrest`.
- `sync.ts` exports unchanged: `pushHouse`, `pullHouse`, `firstServerHouseId`, `createPairingCode`, `redeemPairingCode`.
- `pocketbase.ts` exports `pbRedeemPairingCode` using `POST /api/openpantry/redeem` via stored base URL; no direct collection read/delete.
- `parseServerConfigRows(rows): ServerConfig | null`, `isLegacyConfigRows(rows): boolean` exported for tests.

- [ ] **Step 1: Write failing tests** for `parseServerConfigRows` (pocketbase config valid; postgrest/legacy returns null + legacy true; missing url null) and `normalizeAddress` (adds http, strips slash, preserves https).
- [ ] **Step 2: Run test and see fail.**
- [ ] **Step 3: Implement config funcs**, remove `BackendKind`/`DEFAULT_SERVER_KEY`/anon key handling; keep clearing legacy keys.
- [ ] **Step 4: Rewrite sync.ts** to PocketBase-only; update `pocketbase.ts` redeem hook + store base URL; delete `supabase.ts`; `npm uninstall @supabase/supabase-js`; update NOTICE.
- [ ] **Step 5: Run `npx vitest run lib/serverConfig.test.ts`** for this task's unit tests; full `npm run typecheck` runs in Task 5 after UI files stop referencing removed APIs. Implement Task 4 and Task 5 back-to-back before committing.
- [ ] **Step 6: Commit** — if requested; otherwise leave.

### Task 5: App screens — local-only onboarding, PocketBase-only Add member

**Files:**
- Modify: `app/onboarding.tsx`
- Modify: `app/server.tsx`
- Modify: `app/_layout.tsx`
- Modify: `lib/db/schema.ts` / `store/useOpenPantryStore.ts` comments (Supabase mentions)
- Test: existing `scripts/check-screen-wiring.mjs`, typecheck, bundle export

**Interfaces:**
- Onboarding no longer imports serverConfig/supabase; no `serverMode`/`serverUrl` state; finish only creates local pantry.
- Server screen: `mode` choose/join/connect/setup; `pbLogin`, `address`, `pairCode`, `minted`, `legacyConfig`; no key/advanced/remote/finish states; placeholder `192.168.1.20:8090`.
- After PocketBase sign-in: if pair code → redeem → adopt; else if server has house → adopt if different; else upload local house via `pushHouse`; set config/serverConfigured; show connected.
- `_layout` restores only PocketBase config; no `initSupabase`.

- [ ] **Step 1: Update onboarding** remove server-mode UI/state/imports; keep local step order and checks.
- [ ] **Step 2: Rewrite server screen** PocketBase-only flow + legacy notice (`hasLegacyServerConfig`), remove dead states/blocks; update copy to new Docker web setup.
- [ ] **Step 3: Update layout** remove Supabase branch/import; adjust comments.
- [ ] **Step 4: Update stale comments** in schema/store; run `npm run typecheck`, `npm test`, `node scripts/check-screen-wiring.mjs`, `npx expo export --platform android --output-dir /tmp/op-export-check` (clean up temp output).
- [ ] **Step 5: Commit** — if requested; otherwise leave.

### Task 6: Fork-configurable update repo

**Files:**
- Modify: `lib/updates.ts`
- Modify: `.env.example`
- Test: `npm run typecheck`, existing preflight

**Interfaces:**
- `const REPO = (process.env.EXPO_PUBLIC_UPDATE_REPO ?? 'Ayan-Choudhury-dev/openPantry').trim();`
- `updatesSupported()` returns false when F-Droid build OR `REPO === ''`.
- `checkForUpdate` returns null when `!REPO`.

- [ ] **Step 1: Implement env-configurable repo** and update `.env.example` comment.
- [ ] **Step 2: Verify** typecheck + updatesSupported paths used in profile/layout unchanged.
- [ ] **Step 3: Commit** — if requested; otherwise leave.

### Task 7: Docs, preflight, full verification

**Files:**
- Modify: `docs/SELF_HOSTING.md`, `docs/API.md`, `docs/ARCHITECTURE.md`, `docs/FAQ.md`, `README.md`, `docs/LAUNCH.md`, `docs/APP_STORES.md`
- Modify: `scripts/preflight.sh` (new smoke/metadata checks only if they pass without Docker)
- Test: `scripts/backend-smoke.mjs`, `scripts/preflight.sh`, Gradle F-Droid build

**Interfaces:**
- Docs describe one command flow, first-run web setup, read-only dashboard, PocketBase-only app, legacy PostgREST notice.

- [ ] **Step 1: Rewrite docs** to exact flow (port 8090, setup form, invite/join code, read-only lists, recovery `/_/`).
- [ ] **Step 2: Update preflight** if adding checks; keep fast tests only.
- [ ] **Step 3: Run full verification:**
  - `npm run typecheck`
  - `npm test`
  - `PB_BIN=/tmp/pocketbase node scripts/backend-smoke.mjs`
  - `bash scripts/preflight.sh`
  - `cd android && ./gradlew :app:assembleFdroidRelease -PopenpantryFdroid=true -PreactNativeArchitectures=arm64-v8a,armeabi-v7a` (expected unsigned APK, no Google deps)
- [ ] **Step 4: Review working tree diff**, report exact results; commit only if user asks.
