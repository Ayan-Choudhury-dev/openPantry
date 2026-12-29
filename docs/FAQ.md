# FAQ

Short answers to the questions that come up most. Nothing here is aspirational:
if something is not built, it says so.

### Where is my data stored?

In a SQLite database inside the app's private storage on your phone
(`expo-sqlite`). Pantry items, the shopping list, and consumption history all
live there. There is no cloud copy.

### Do I need an account?

No. There is no sign-up, no email, no login. On first launch you enter a name
and a pantry name, and that is it.

### Does openPantry send anything to a server?

Not by default. Two exceptions, both visible in the code:

- On launch it requests the latest release tag from the GitHub API to check for
  updates (`lib/updates.ts`). No identifying data is sent.
- If *you* configure a self-hosted backend under **Settings → Add member**,
  the app pushes your pantry to that URL.

### What happens if I uninstall the app?

The database is deleted with the app. Uninstalling is the only reset there is.
Export a CSV first if you care about the contents.

### How do I move my data to a new phone?

Two options:

1. **CSV.** Settings → **Export** writes `openpantry-inventory.csv` and opens the
   share sheet; move it to the new phone, then paste its contents into the
   **Import CSV** box on the new device. The file has four columns —
   `Name,Quantity,Category,Location` — so photos, barcodes, shopping-list
   entries, and consumption history are **not** included.
2. **Add member.** Run the bundled Docker backend, connect the old phone and
   upload, then on the new phone enter the same address and sign in; the server
   pantry loads onto it. This carries the full dataset.

### What is the self-hosted backend, and what is it not?

It is PocketBase in Docker — one container, SQLite, one household per server,
and real accounts for that household. Open `http://<host>:8090/` after
`docker compose up -d` to create the household; the same page shows read-only
Pantry and Shopping list, members, invite links, and joining codes. It is
**not** a hosted service: you run it yourself, and any signed-in member of the
household can read and write its data. Keep it on your LAN or behind Tailscale,
and put TLS in front before exposing it. Details in
[SELF_HOSTING.md](SELF_HOSTING.md).

### Is sync realtime?

Yes: the app subscribes to PocketBase realtime change events and reloads the
house, so a second device updates while both phones are open. The household web
page updates its read-only lists live too. Conflicts resolve last-write-wins.

### Why does barcode scanning ask for the camera?

The scanner uses the local `modules/openpantry-scanner` module (ZXing
Android Embedded, Apache-2.0) — no Google Play Services or ML Kit.
`android.permission.CAMERA` is declared in the manifest, and the permission is
requested when you open the scanner, not at launch. Decline it and everything
else still works — you can type barcodes in by hand. `RECORD_AUDIO` and
`SYSTEM_ALERT_WINDOW` are explicitly blocked.

### Why are there two APKs?

They are per-ABI splits. `arm64-v8a` is the 64-bit build for phones from roughly
2017 onward; `armeabi-v7a` is the 32-bit build for older hardware. Each contains
native libraries for one architecture only, so each is roughly half the size of
a combined APK. Emulator ABIs (`x86`, `x86_64`) are not built.

### Which APK should I download?

`arm64-v8a` first. If Android says "App not installed", use `armeabi-v7a`.

### Why is there no iOS build?

No `ios/` directory is committed, no Apple Developer account is set up, and the
app has never been built or run on Apple hardware. The iOS configuration in
`app.json` exists, and `npx expo prebuild --platform ios` would generate the
project, but the result is **unverified**.

### How do I update?

GitHub APK builds check GitHub releases on launch. When a newer version exists
the Updates sheet downloads the matching APK and hands it to Android's installer
— your pantry survives, as long as the signing key has not changed. F-Droid
builds disable the in-app updater and update through the F-Droid client.

### Why not use Expo Go?

openPantry depends on native modules (`expo-sqlite`, the local
`openpantry-scanner` and `openpantry-apps`, `expo-image-picker`, `expo-haptics`,
`expo-sharing`, `expo-file-system`) that Expo Go does not include. Build a dev
client with `npx expo run:android`.

### Can I use it on the web?

Not the real app. The self-hosted backend serves a read-only dashboard; running
the openPantry UI in a browser would need `expo-sqlite` web support and shims for the
native modules. Not started.

### Where are restock suggestions and multi-user households?

Both are behind flags in `constants/config.ts` and both are off for the solo v1
release. The code paths exist but are not exposed.

### What license is openPantry under?

Apache License 2.0. See [LICENSE](../LICENSE) and [NOTICE](../NOTICE). The F-Droid
metadata declares `License: Apache-2.0`.

### Where do I report a bug?

https://github.com/Ayan-Choudhury-dev/openPantry/issues
