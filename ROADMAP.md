# Roadmap / backlog

Deferred work, roughly in priority order. Nothing here is started.

## Done

- **Release script** — `scripts/release.sh` bumps the version, builds per-ABI
  APKs and creates the GitHub release (dry by default; `CONFIRM=1` to publish).
- **Docs set** — `docs/ARCHITECTURE`, `MOBILE`, `APP_STORES`, `API`, `FAQ`,
  `DATA_IMPORTS`, plus `DESIGN.md`.
- **Store copy** — `fastlane/metadata/android/en-US/` listing text and changelog.
- **Cleanup** — dropped the unused `expo-clipboard` dependency and the legacy
  auth-based `supabase/` schema (superseded by the PocketBase schema in
  `backend/pocketbase/pb_migrations/`).

## Release packaging

- **Smaller APK** — ✅ per-ABI split APKs (`arm64-v8a`, `armeabi-v7a`) are built
  and published, and the emulator ABIs are dropped. Remaining ideas:
  - R8 is on (`android.enableMinifyInReleaseBuilds=true` since the SDK 58
    upgrade); resource shrinking is still off.
  - Look for unused native code to trim.
- **Release keystore** — the current APK is signed with the development keystore.
  Generate a proper release keystore before publishing to Play.
- **F-Droid `Builds` entry** — `metadata/io.github.ayanchoudhurydev.openpantry.yml`
  now has a v1.1.5 / code 25 build recipe (`fdroid` flavor, unsigned universal
  APK), plus FOSS ZXing scanning and no Firebase/GMS/MLKit dependencies. Next:
  submit the MR to fdroiddata and confirm the build on their buildserver.

## Sync

- **Realtime pull** — PocketBase realtime is wired: `pbSubscribe` in
  `lib/pocketbase.ts` (called from `app/_layout.tsx`) reloads the house when the
  household's rows change, and a second device also refreshes on foreground
  return. The legacy PostgREST fallback still has no change feed. Left: confirm
  realtime on a device.
- **Conflict resolution** — push-on-change is last-write-wins per row. Two phones
  editing the same item offline will clobber; a row-level `updated_at` comparison
  would fix it.
- **Pairing** — a joining code now exists (`pairing_codes`), ten minutes, burned
  on use. It saves retyping the pantry id, not the server address: the app cannot
  discover a server it has never been told about.

## Self-hosting

- **Backups** — copy the `pb_data` volume; see SELF_HOSTING.md.
- **PocketBase** — shipped as the recommended backend. Phases 1–2 verified
  against a live instance, the app speaks both protocols from 1.0.10, and the
  README/SELF_HOSTING now lead with it. Left: confirm realtime on a device. The
  Postgres + PostgREST + nginx bundle and its token gate are already gone
  (removed at v1.0.14).
- **Postgres bundle** — removed from the repo at v1.0.14. Its compose file is
  still in git history at `v1.0.13` for anyone running it.

## Web

- **Full web app** — the self-hosted backend serves a read-only dashboard. Serving
  the real openPantry UI in the browser needs an Expo web build, with `expo-sqlite`
  web support and shims for native-only modules.

## Shelved

- **Google OAuth** — removed (`lib/googleAuth.ts`, `expo-auth-session`) because
  `expo-application` pulled the non-free Install Referrer dependency and Google
  Play Services violates F-Droid policy. Re-adding it would need a FLOSS OAuth
  path and a F-Droid-safe flavor.
