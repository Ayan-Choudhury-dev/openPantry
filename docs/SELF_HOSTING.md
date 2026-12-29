# Self-hosting the openPantry backend

openPantry is local-first: the app works with no server. Run this backend only if
you want several phones to share one pantry.

The backend is **PocketBase**: one container, SQLite in a volume, realtime
updates, and one household per server. Schema migrations ship in the repo and
apply on first boot; there is nothing to import by hand and no superuser setup
required.

## Quick start (one command)

```bash
cd backend/pocketbase
cp .env.example .env
docker compose up -d          # http://<host>:8090
```

Open `http://<host>:8090/` in a browser. On an empty server you see
**Set up the pantry server**:

1. Enter household name, your name, email, password.
2. Press **Create household**. The first account and the household are created
   and you land on the household page.

There is no collection import step. `backend/pocketbase/pb_migrations/` is the
schema and `backend/pocketbase/hooks/` provides the setup/redeem/claim routes.
The PocketBase admin panel at `/_/` still exists for recovery and backups, but
normal setup never opens it.

## What the household page shows

- **Household** — name, item count, created date.
- **Pantry** — read-only list of items with category, location and quantity, with
  search. Empty state until a phone uploads a pantry.
- **Shopping list** — read-only `To buy` / `Purchased` lists. Empty state when
  there are no entries.
- **Members** — accounts on this server; remove with inline confirmation.
- **Add a member** — creates an invite link/code (valid 24h, one use); the person
  sets their own password on the web page.
- **Add someone to a phone** — mints a 6-character joining code + QR (valid
  10 min, one use) for the app's **Settings → Add member → I have a code**.

The lists update live while the page is open via PocketBase realtime. The web
page is read-only for pantry data; phones own edits.

## Point the app at it

1. Finish local onboarding in openPantry (no server needed).
2. **Settings → Add member → I run the server**.
3. Enter the server address, e.g. `192.168.1.20:8090`, sign in with the account
   you created on the web page.
4. If the household on the server is empty and this phone already has items,
   the phone uploads its pantry into that household. If the server already has
   items, the server pantry loads onto the phone.

A second phone joins with **I have a code** using the code from the household
page. PocketBase requires an account on this server; there is no shared anon
key.

## LAN only

Default and safest. Use the host's LAN IP (not `localhost`), e.g.
`http://192.168.1.20:8090`, and keep port `8090` on your private network.

## HTTPS on a domain (recommended off-LAN)

Put a TLS-terminating proxy in front. With [Caddy](https://caddyserver.com):

```
openpantry.example.com {
    reverse_proxy localhost:8090
}
```

Then set the app's URL to `https://openpantry.example.com`.

## Cloudflare Tunnel (no port forwarding)

```bash
cloudflared tunnel --url http://localhost:8090
```

Use the `https://…trycloudflare.com` URL in the app. For a stable hostname,
create a named tunnel and route `openpantry.example.com` to
`http://localhost:8090`.

## Tailscale (private, no public exposure)

Install Tailscale on the server and the phone, then use the server's Tailscale
IP: `http://100.x.y.z:8090`. Nothing is exposed to the internet.

## Data and backups

Everything is `pb_data/` inside the `openpantry-pocketbase_pb_data` volume.

```bash
# copy the volume somewhere that is not this machine
docker run --rm \
  -v openpantry-pocketbase_pb_data:/data \
  -v "$PWD":/backup \
  alpine tar czf /backup/openpantry-pb-$(date +%F).tgz -C /data .
```

Restore by extracting back into the volume with the container stopped. The
admin UI (`/_/`) also has Settings → Backups, which writes into
`pb_data/backups`.

Reset (wipes everything, including accounts): `docker compose down -v`

## Upgrades

The image is pinned in `backend/pocketbase/docker-compose.yml`. Committed
migrations run automatically on boot.

```bash
cd backend/pocketbase
docker compose pull
docker compose up -d
```

Back up first. PocketBase runs its own migrations on start; there is no
downgrade path.

## Security

- Accounts are PocketBase users on your server; there is no account with us.
- TLS matters: without it the session token travels in clear text. Use the HTTPS
  or Tunnel sections above before exposing this beyond the LAN.
- One server = one household. Any authenticated account on that server can read
  and write the household's rows. Do not share one server between unrelated
  households.
- `pairing_codes` cannot be listed, viewed, updated, or deleted by normal users;
  redemption goes through `POST /api/openpantry/redeem` and burns the code on
  success.
- The first-run setup route is only accepted while the server has no users.

## Ports

| Service | Container | Host |
|---|---|---|
| PocketBase (API + admin UI + household page) | 8090 | `${PORT:-8090}` |

## Legacy PostgREST servers

The Postgres + PostgREST bundle was removed from the repo at v1.0.14 and the app
no longer supports it. A phone with an old PostgREST config stays on its local
pantry and shows a notice in **Settings → Add member**; reconnect it to a
PocketBase server to resume sharing. The old compose file remains in git at
`v1.0.13`.
