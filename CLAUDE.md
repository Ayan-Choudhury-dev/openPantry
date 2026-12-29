# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

openPantry is a local-first pantry / shopping-list app: Expo SDK 58, React Native 0.88,
Expo Router, TypeScript, Zustand, `expo-sqlite`. Syncing to a self-hosted server is
optional and off by default. Read `docs/ARCHITECTURE.md` before changing storage,
sync, or the data model, and `AGENTS.md` before changing components or styling.

## Commands

```bash
npm install                 # Node 22 or 24 LTS (SDK 58 rejects Node 23)
npm run android             # expo run:android — dev client on a connected device
npm run ios                 # expo run:ios
npm run web                 # Metro, static web output
npm run typecheck           # tsc --noEmit
npm test                    # vitest run (all tests)
npx vitest run lib/predictions.test.ts        # one test file
npx vitest run -t "some test name"            # one test by name
npx tsc --noEmit              # after any change; CI gate
scripts/preflight.sh        # full release gate: types, tests, real Metro bundle,
                            # screen-wiring check, docs link check
```

Makefile shortcuts: `make install | android | typecheck | test | backend-up |
backend-down | backend-logs`.

Native modules (`expo-sqlite`, `expo-haptics`, `expo-image-picker`, and the
local modules under `modules/`: `openpantry-apps`, `openpantry-scanner`) require
a native rebuild after dependency changes; JS-only changes reload over Metro
(`--clear` if styles behave oddly). Barcode scanning uses ZXing via
`modules/openpantry-scanner` — do not reintroduce `expo-camera`, which pulls
Google Play Services / ML Kit and fails F-Droid's scanner.

## Architecture

Layers, top to bottom:

```
app/*.tsx            Expo Router screens. Render state, dispatch store actions.
                     No SQLite or network calls directly.
store/useOpenPantryStore.ts  Zustand store. In-memory truth for the session; all
                     mutations live here as actions.
lib/db/              client.ts (queries, snapshot save/load), schema.ts (DDL)
lib/sync.ts          The one network seam: pushHouse / pullHouse / pairing
```

Write path: an action mutates memory, a subscription at the bottom of
`useOpenPantryStore.ts` notices the changed slices, debounces 300 ms, then calls
`localSaveHouse(houseId, snapshot)` and, only when a server is configured,
`pushHouse(houseId)`. `localSaveHouse` is a full snapshot in one transaction —
delete every row for the house, reinsert — not a delta. `localLoadHouse` refuses a
snapshot whose id does not match `meta.last_house_id`.

Sync: PocketBase only behind `lib/sync.ts` + `lib/pocketbase.ts` (one Docker
container, real SSE, one household per server). Config lives in the SQLite
`meta` table (`lib/serverConfig.ts`), so no config means no client and no
network; a legacy PostgREST config is ignored. Conflict model is
last-write-wins per row; deletions are not propagated; a failed push only sets
`syncError`. Do not assume multi-device consistency.

Local schema (`lib/db/schema.ts`, `SCHEMA_VERSION = 1`): `profile`, `house`,
`inventory`, `shopping_list`, `consumption_logs`, `house_options`, `meta`. Every
house-scoped table is indexed on `house_id`; ids are client-generated UUIDs so an
offline row keeps identity when it reaches a server. `house.members_json` holds
members as JSON, not a table.

Routes: `app/_layout.tsx` owns the splash gate, navigation theme, sync-error
banner and overlay host. `(tabs)/index` pantry, `(tabs)/shopping` list,
`(tabs)/profile` settings; plus `onboarding`, `house-setup`, `join`, `item-form`,
`scan`, `server`.

Theming: `constants/theme.ts` is the only token source. Components call
`useColors()` / `useC()` from `lib/appearance.ts` (scheme + accent merged) and
build inline style objects; `className` + NativeWind is the exception. Feature
flags live in `constants/config.ts` (`FEATURES.restockSuggestions`,
`FEATURES.household` — household is off for solo v1).

Backend (`backend/pocketbase/`) is optional: Docker + PocketBase; schema
auto-applies from `backend/pocketbase/pb_migrations/`, setup/redeem/claim hooks
live in `backend/pocketbase/hooks/main.pb.js`, and the web page serves first-run
setup plus a read-only household dashboard. The old Postgres bundle was removed
at v1.0.14 and only exists in git history.

## Repo-specific rules

From `AGENTS.md` — treat as hard constraints:

- `components/ui/*` are thin wrappers forwarding `className` to native primitives.
  Never self-register them with `cssInterop`; double interop corrupts inline
  styles on Android.
- Never pass a function-valued `style` to a NativeWind-interop'd component — the
  prop is spread, so a function becomes `{}` and wipes the style.
- Use `components/ui/tappable.tsx` (`Tappable`) for press feedback/ripple; do not
  add per-screen press handling. Tabs stay on expo-router's JS `Tabs` with
  `screenOptions` / `tabBarIcon` only.
- `tailwind.config.js` stays minimal (content + nativewind preset); class usage is
  the standard Tailwind palette, no custom theme colors.
- Native-driver `Animated.event` scroll handlers must be attached to
  `Animated.ScrollView` / `Animated.createAnimatedComponent(...)`.

Versioning: the app version is `expo.version` in `app.json` (root `package.json`
stays `1.0.0`); releases are cut with `scripts/release.sh <version>` and gated by
`scripts/preflight.sh`. CI (`.github/workflows/ci.yml`) runs `typecheck` + `test`
on every PR.

## Security and review

- `.env` holds real server credentials. Never read them into a prompt, copy them
  into code, or commit them. Use `.env.example` for shapes.
- All Claude-generated code and docs get human review and a real device check
  (Android and iOS) before merge; cite Claude in the commit/PR ("Assisted by
  Claude").
- Do not commit, tag, push, or revert anything unless the user explicitly asks.
