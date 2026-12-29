# openPantry self-host alignment: one household per server

_Date: 2026-12-29 · Status: draft for approval_

## Intent

openPantry should feel like a self-host-optional app: the phone is fully local
and works with no server or account, while one optional PocketBase server is
easy for anyone to run, easy to understand, and owns exactly one household.
The app should have one server contract, not a legacy fallback; the server
should stand itself up with one command; and the server's web page should show
the household and its pantry without becoming a second full client.

## Goals

- Keep local-first behavior unchanged. Solo phone use never asks for a server.
- Make PocketBase the only backend in the app and in code.
- Make a fresh server work from `docker compose up -d` with no manual
  collection import or superuser step. Opening the server URL leads to a
  first-run "Create your household" form when the server is empty.
- Lock the server to one household: every authenticated account on that server
  is a member; pairing codes are not publicly listable or deletable.
- Make the server web page a household dashboard with a read-only pantry list
  and read-only shopping list in addition to member/invite management.
- Keep fork/self-host builds from checking the upstream GitHub release feed by
  making the update repository configurable.
- Replace contradictory self-host docs with the exact one-command flow.

## Non-goals

- Multiple households on one server.
- Editing pantry or shopping-list data on the web page.
- Sync protocol rewrite (tombstones, per-row `updated_at`, conflict resolution,
  retry outbox). This remains a separate project.
- iOS build or a full browser client.

## Approaches considered

1. **Keep PostgREST fallback and hide manual setup behind docs.** Low effort,
   but leaves two auth models, two row mappers, and a server that is not usable
   from one command. Rejected: does not match the self-host-optional target.
2. **Consolidate on PocketBase with committed migrations, setup hooks, and one
   household rules; read-only stock on the web page (chosen).** One backend,
   one setup path, smallest surface. Trade-off: phones still configured for
   the removed PostgREST backend must reconnect to PocketBase; local data is
   preserved.
3. **Replace PocketBase with a custom server.** Full control over API and web
   UI, but throws away the working backend, admin UI, realtime, and backups.
   Rejected: large maintenance cost for no near-term user gain.

## Architecture

### Backend (`backend/pocketbase/`)

- **Schema through PocketBase migrations.** Add `pb_migrations/` creating
  `houses`, `inventory`, `shopping_list`, `consumption_logs`, `house_options`,
  `pairing_codes`, plus the `users` invite fields (`invite_code`,
  `invite_expires`). This replaces manual `collections.json` import and the
  Node bootstrap script as the source of truth. `docker compose` mounts the
  migrations directory so a fresh container applies them on first boot.
- **Rules (single household).** Data collections and `users` allow any
  authenticated account on the server. `pairing_codes` creation requires auth;
  list/view/delete are locked to superusers. Codes are redeemed through a
  server hook, not direct collection reads.
- **Hooks.**
  - `GET /api/openpantry/status` → `{ initialized: true | false }`, used by the
    web page to choose setup vs sign-in.
  - `POST /api/openpantry/setup` → `{ houseName, name, email, password }`.
    Allowed only while the server has no users/houses; creates the first user
    and first house atomically. Rejects once initialized.
  - `POST /api/openpantry/redeem` → `{ code }`. Unauthenticated; validates the
    6-character code, expiry, and single use; returns `house_id` and burns the
    code.
  - Existing `POST /api/openpantry/claim` stays for invite-link password setup.
- **Compose/env.** `docker compose up -d` remains the whole install. `.env`
  only needs `PORT` (default 8090). Remove stale `PB_ADMIN_*` instructions and
  manual collection-import instructions from docs.
- **Web page (`web/index.html`).**
  - Empty server: **Set up the pantry server** card with household name, your
    name, email, password → creates household → signs in.
  - Initialized + signed out: **Sign in** card.
  - Invite link (`/?invite=CODE`): **Set your password** card (existing claim
    hook) → signs in.
  - Signed in: household header and item count; **Household** card; **Pantry**
    read-only list with search and empty state; **Shopping list** read-only
    list (`To buy` / `Purchased`); **Members** with remove confirmation;
    **Add a member** invite flow; **Add someone to a phone** joining code + QR.
  - Pantry and shopping lists update live through PocketBase realtime while
    the page is open. No edit controls on the web page.
  - `/_/` PocketBase admin remains for recovery only; no normal setup step
    links to it.

### Phone app

- **One backend.** Delete `lib/supabase.ts`, `@supabase/supabase-js`, the
  `postgrest` backend kind, and all PostgREST branches. `lib/sync.ts` keeps its
  public seam but routes only to PocketBase; `pbRedeemPairingCode` calls the
  redeem hook.
- **Server config.** `lib/serverConfig.ts` stores `{ url, token }` plus the
  existing backend marker for compatibility. A stored PostgREST config is
  treated as "not connected"; local pantry data is untouched, and the server
  screen shows a one-line notice that the old server type is no longer
  supported and to reconnect to PocketBase.
- **Onboarding.** Local-only: name, household, pantry, staples, location. No
  server fields or network calls. Creating/connecting a server lives only in
  Settings → Add member.
- **Add member screen.** PocketBase-only flow: choose "I have a code", "I run
  the server", or "I haven't set one up". Probe `/api/health`, sign in with the
  server account, then join by code or adopt/upload the house. Remove the anon
  key field and Advanced section; placeholder address uses port 8090.
- **Layout restore/realtime.** Remove the Supabase init branch; keep PocketBase
  auth restore, SSE reload, foreground refresh, and sync-error banner.
- **Fork-friendly updates.** Read the GitHub repo for update checks from an
  Expo public env/app-config value; empty disables the check. Official builds
  keep the current repo; F-Droid flavor stays disabled.

### Docs and tests

- Rewrite `docs/SELF_HOSTING.md`, `docs/API.md`, `README.md`,
  `docs/ARCHITECTURE.md`, and `docs/FAQ.md` around the one flow.
- Add pure tests for server config normalization/legacy detection; keep
  existing suite green; update preflight if needed.
- Verify migrations, hooks, and web flow against a local PocketBase binary.
  Docker is not installed in this workspace, so container compose cannot be
  run locally; the compose file and image path will be checked as far as
  possible and noted as unverified on a Docker host.

## UX summary

**Day 0 self-hoster:** `docker compose up -d` → open `http://<host>:8090/` →
Create your household → household page with empty pantry, member list (you),
add-member invite, phone joining code/QR. Phone connects from Settings → Add
member → I run the server.

**Day n self-hoster:** open page → signed in directly or Sign in → household
page with live item count, read-only pantry list (searchable), read-only
shopping list, members, add member, add phone.

**Phone user without server:** onboarding remains local; everything works
offline.

## Risks and constraints

- Hook APIs run in PocketBase's JSVM; exact API availability (`$app`, routes,
  transactions, random ids) must be verified against the pinned PocketBase
  0.23.x binary.
- Migration directory path in the `muchobien/pocketbase` image must match the
  compose mount; verify against the image docs or a local binary.
- Removing PostgREST means old PostgREST users must reconnect; local data is
  never deleted.
- No physical device is attached in this workspace, so phone flows are
  verified by typecheck/tests/bundle and existing device-testing expectations
  remain.
