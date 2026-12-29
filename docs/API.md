# openPantry API

The optional backend is PocketBase: one container, SQLite, an admin panel at
`/_/`, and a household web page at `/`. PocketBase is the only backend the app
speaks; the old PostgREST bundle was removed at v1.0.14 and its API remains in
git at `v1.0.13`.

## Base URL

```
http://<host>:8090
```

## Auth

Every request carries the session token from:

```http
POST /api/collections/users/auth-with-password
Content-Type: application/json

{ "identity": "you@example.com", "password": "..." }
```

then `Authorization: <token>` on each call. Collections are readable and
writable by any authenticated user on that server — it is one household's
server, not a multi-tenant service.

## Collections

`houses`, `inventory`, `shopping_list`, `consumption_logs`, `house_options`,
`pairing_codes`, plus `users` invite fields (`invite_code`, `invite_expires`).
Each row keeps the app's uuid in a `uid` text field, unique per collection;
PocketBase's own `id` is 15 characters and is never exposed.

Created automatically by `backend/pocketbase/pb_migrations/` on first boot.

## OpenPantry hook routes

These live in `backend/pocketbase/hooks/main.pb.js`:

```http
GET    /api/openpantry/status
       → 200 { initialized: boolean }

POST   /api/openpantry/setup
       { houseName, name, email, password }
       → 200 { email, house_id }   (only while no users exist; else 409)

POST   /api/openpantry/redeem
       { code }
       → 200 { house_id }          (code must be 6 chars, unexpired, unused)
       → 400 { message }

POST   /api/openpantry/claim
       { code, password }
       → 200 { email }             (invite link password setup)
```

`setup` and `redeem` are intentionally unauthenticated; setup is allowed only
while the server has no users, and redeem's credential is the short-lived
single-use code.

## The collection calls the app makes

```http
GET    /api/collections/houses/records?page=1&perPage=1
GET    /api/collections/inventory/records?filter=house_id="<uuid>"
GET    /api/collections/houses/records?filter=uid="<uuid>"
POST   /api/collections/inventory/records
PATCH  /api/collections/inventory/records/<recordId>
POST   /api/collections/pairing_codes/records   (authenticated)
POST   /api/openpantry/redeem                   (unauthenticated)
GET    /api/realtime                            (SSE, for change events)
```

Two gotchas, both found the hard way:

- an empty `filter` is a `400`; use `page`/`perPage` instead of `getFirstListItem('')`
- sorting on `created` is a `400` unless the collection has an autodate field

## Pairing

`pairing_codes` creation requires a session; list/view/update/delete are locked
to superusers. Rows are `code` (6 characters), `house_id`, `expires_at`; the
joining phone redeems through the hook and the row is deleted on success.

## Web page

`/` is served from `backend/pocketbase/web/index.html`:

- empty server → first-run household setup
- signed out → sign in (or invite link → set password)
- signed in → household dashboard with read-only Pantry and Shopping list,
  members, invite links, and joining-code QR

## Security

Accounts live on your server, so the token never leaves it. Put TLS in front
before exposing it beyond the LAN — see `SELF_HOSTING.md`.
