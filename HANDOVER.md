# openPantry — handover

_Last updated 2026-12-29 · branch `main` · release v1.1.5 (F-Droid-ready)_

A local-first pantry and shopping-list app: Expo SDK 58 / React Native 0.88,
Expo Router, TypeScript, Zustand, `expo-sqlite`. Syncing to a self-hosted
PocketBase server is optional and off by default. No account, no hosted service.

Read `AGENTS.md` before touching components/styling and `CLAUDE.md` or
`docs/ARCHITECTURE.md` before touching storage, sync or the data model.

## State at handover

- **Version:** `1.1.5` in `app.json` (`expo.version`), versionCode 25. Root `package.json` stays
  `1.0.0` by design — do not "fix" it; `scripts/release.sh` bumps `app.json` and
  `android/app/build.gradle`.
- **Verification (2026-12-29):**
  - `npm run typecheck` — passes.
  - `npm test` — 32/32 tests pass (5 files).
  - `scripts/preflight.sh` — passes (types, tests, 6.0M Metro bundle, 31 screen
    files wired, docs links).
- **Recent work (v1.1.1 → v1.1.4):** shopping-list hand-off sheet (copy/open
  user-chosen grocery app), local Android app-picker module fixed so
  autolinking includes it, haptics follow the causal-moment table, item form
  distilled to chip rows (count UI removed). Details in `CHANGELOG.md`.
- **Working tree:** release 1.1.5 changes are uncommitted (F-Droid prep + one-household self-host alignment); `.env`, `.mcp.json` and `.commandcode/` are gitignored.

## Quick start

Requirements: **Node 22 or 24 LTS** (SDK 58 rejects Node 23), JDK 17, Android
SDK (Android Studio), a connected device/emulator; Docker only for the optional
backend.

```bash
npm install
npm run android              # expo run:android — dev client, not Expo Go
npm run ios                  # expo run:ios (never verified on Apple hardware)
npm run typecheck && npm test
scripts/preflight.sh         # full release gate — run before any tag
```

Makefile shortcuts: `make install | android | typecheck | test | backend-up |
backend-down | backend-logs`.

Native modules (`expo-sqlite`, `expo-haptics`, `expo-image-picker`, and the local
modules under `modules/`: `openpantry-apps` and the ZXing barcode scanner
`openpantry-scanner`) need a native rebuild after dependency changes; JS-only
changes reload over Metro (`--clear` if styles look wrong).

## Where things live

```
app/*.tsx                  Expo Router screens; render state, dispatch store actions
store/useOpenPantryStore.ts  Zustand store; every mutation lives here
lib/db/                    client.ts (queries, snapshot save/load), schema.ts (DDL)
lib/sync.ts                the one network seam: pushHouse / pullHouse / pairing
lib/pocketbase.ts          PocketBase client: auth, push/pull, redeem hook, realtime
lib/serverConfig.ts        server URL/token stored in SQLite `meta` (no env vars)
constants/theme.ts         only design-token source; useColors()/useC() from lib/appearance.ts
constants/config.ts        feature flags: FEATURES.restockSuggestions, FEATURES.household
backend/pocketbase/        optional self-hosted backend: compose + pb_migrations + hooks + web
docs/                      ARCHITECTURE, API, SELF_HOSTING, MOBILE, APP_STORES, FAQ,
                           DATA_IMPORTS, LAUNCH, MIGRATION_POCKETBASE (historical),
                           REPLICATION_PLAN (historical)
```

Write path: a store action mutates memory → subscription at the bottom of
`useOpenPantryStore.ts` debounces 300 ms → `localSaveHouse(houseId, snapshot)`
(full snapshot in one transaction: delete all rows for the house, reinsert).
When a server is configured, changes are pushed to it via `lib/sync.ts`.

Routes: `app/_layout.tsx` owns the splash gate, nav theme, sync-error banner and
overlay host; `(tabs)/index` pantry, `(tabs)/shopping` list, `(tabs)/profile`
settings; plus `onboarding`, `house-setup`, `join`, `item-form`, `scan`, `server`.

Local schema (`lib/db/schema.ts`, `SCHEMA_VERSION = 1`): `profile`, `house`,
`inventory`, `shopping_list`, `consumption_logs`, `house_options`, `meta`.
House-scoped tables are indexed on `house_id`; ids are client-generated UUIDs so
offline rows keep identity when synced. `house.members_json` is JSON, not a table.

## Hard rules (full list in `AGENTS.md`)

- `components/ui/*` are thin wrappers forwarding `className` to native
  primitives. Never self-register with `cssInterop` (double interop breaks
  inline styles on Android).
- Never pass a function-valued `style` to a NativeWind-interop'd component — the
  prop is spread, so a function becomes `{}` and wipes the style.
- Use `components/ui/tappable.tsx` (`Tappable`) for press feedback/ripple/haptics;
  don't add per-screen press handling. Tabs stay exo-router JS `Tabs` with
  `screenOptions`/`tabBarIcon` only (never override `tabBarButton`).
- Native-driver `Animated.event` scroll handlers must sit on an animated list
  (`Animated.ScrollView` / `createAnimatedComponent`).
- `tailwind.config.js` stays minimal; standard Tailwind palette only.
- Every change on a device is checked on Android AND iOS (ripple/keyboard/edge-to-edge differ).

## Backend and sync

- **PocketBase is the only backend** (`backend/pocketbase/`, one container, SQLite,
  one household per server, admin panel `/_/`, household web page at `/`).
  Schema auto-applies from `backend/pocketbase/pb_migrations/`; no manual
  collection import. `hooks/main.pb.js` implements setup/status/redeem/claim.
  The web page shows first-run setup, read-only Pantry/Shopping lists, members,
  invite links and joining-code QR.
- **Realtime** is wired: `pbSubscribe` (`lib/pocketbase.ts`, called from
  `app/_layout.tsx`) reloads the house when the household's rows change; the app
  also refreshes on foreground return.
- **No legacy fallback:** `lib/supabase.ts` and `@supabase/supabase-js` were
  removed. A stored PostgREST config is ignored (local data untouched) and
  Settings → Add member shows a reconnect notice. Server config lives in SQLite
  `meta` (`lib/serverConfig.ts`: `server_url`, `server_backend='pocketbase'`,
  `server_token`).
- **Limits to know:** conflicts are last-write-wins per row; deletions are not
  propagated; a joining code (`pairing_codes`, 6 chars, 10 min, burned on use)
  doesn't carry the server address; a failed push only sets `syncError`; no
  multi-device consistency guarantee.
- **Flags:** `FEATURES.restockSuggestions` and `FEATURES.household` are off for
  solo v1; the code paths exist. Google OAuth and `expo-auth-session` were
  removed for F-Droid (Install Referrer / Play Services are non-free).

## Release and stores

- `scripts/release.sh <version>` bumps `app.json` + `android/app/build.gradle`,
  builds per-ABI APKs (`arm64-v8a`, `armeabi-v7a`), and creates the GitHub release
  (dry by default; `CONFIRM=1` to publish). Gated by `scripts/preflight.sh`.
- CI (`.github/workflows/ci.yml`) runs typecheck + test on PRs.
- **Release APK is signed with the development keystore** — generate a real
  release keystore before publishing to Play.
- F-Droid metadata (`metadata/io.github.ayanchoudhurydev.openpantry.yml`) has a
  full `Builds` recipe for the `fdroid` flavor (unsigned universal APK, no
  self-updater, no Play Services/ML Kit/Firebase, ZXing scanner), ready to
  submit to fdroiddata once the release is tagged.
- App update check: `lib/updates.ts` asks GitHub releases API for the latest tag.

## Known gotchas

- `docs/MIGRATION_POCKETBASE.md` and `docs/REPLICATION_PLAN.md` are historical
  plans, not current state.
- Icon/asset name history: older docs and the Android package lineage say
  "Glean" in places; the product renamed to openPantry at v1.1.0 (package id
  changed, so 1.0.x installs must uninstall).
- `CLAUDE.md` is the deeper architecture guide; this file is the launchpad.

## Next steps (priority order, from `ROADMAP.md`)

1. Commit and tag the F-Droid-ready release (`v1.1.5`), then open the fdroiddata MR
   with `metadata/io.github.ayanchoudhurydev.openpantry.yml`.
2. Confirm PocketBase realtime on a real device (only leftover PocketBase item).
3. Generate a proper release keystore.
4. Conflict resolution: per-row `updated_at` comparison instead of last-write-wins.
5. Smaller APK work: resource shrinking is still off (R8 is on); trim unused native code.
6. Full web app (needs `expo-sqlite` web support + shims for native-only modules).

## Shared memory (funes / Hugging Face) and handover

`funes` is the shared-memory CLI (Hugging Face Hub-backed) used by the agent
tooling here: it indexes past AI agent sessions locally and can publish them to a
remote memory on the HF Hub that other agents recall from.

State at handover:
- Local memory: `~/.funes/memory`, ~2285 chunks, 15 sessions; Claude Code
  integration installed (`funes add claude`, hooks auto-index turns).
- **Not yet bound to a remote memory and no HF token on this machine**, so the
  shared copy has not been published yet. To publish:
  ```bash
  export HF_TOKEN=...              # token with access to the dataset repo
  funes scrub                      # redact secrets from the local memory first
  funes compact
  funes bind <org>/<repo>          # binds host + pushes local memory
  # or: funes push --compact -y <org>/<repo>
  funes status && funes recall "openPantry handover"
  ```
- To give another agent automatic indexing/recall: `funes add <agent>` supports
  `claude`, `codex`, `pi`, `hermes`, `agy`.

## Secrets

- `.env` and `.mcp.json` are untracked and gitignored — never commit them.
- `.env.example` documents that no env vars are required (the shelved Google
  OAuth vars were removed).
- Keep tokens (Supabase, Figma, HF, server passwords) out of docs, commits and
  pushed memories.
