# Changelog

## 1.2.0

- Simpler add flow: the scanner scans continuously (no Single/Continuous
  toggle) and a top-bar Photo button captures the item and opens Add new item
  with the photo prefilled; location picking moved out of the scan list so
  details can be filled in later.
- Add new item is now a single screen: category and location are folded under
  an optional "More details" row, quantity defaults to 1, and an item can be
  saved with just a photo (named "New item").
- Tapping a photo in item details now offers Take photo and Choose from
  gallery instead of forcing the gallery.

## 1.1.9

- Product photos now show a blurred low-res copy filling the whole frame while
  the sharp image loads and behind letterboxed `contain` photos, instead of a
  gray background.

## 1.1.8

- Smoother lists on older phones: product thumbnails load 200px images via
  expo-image with memory/disk caching, quantity pops use the native Animated
  driver instead of per-row Reanimated worklets, Pantry/Shopping subscribe to
  only the store fields they render, and the pantry list windows its rows.

## 1.1.7

- Barcode scanning camera preview renders again: the native scanner view
  sizes the ZXing preview to the screen, and scanner overlays (close, torch,
  manual entry, frame) sit in the React view layer.
- Pantry search field and Add FAB sit just above the tab bar instead of
  floating mid-screen.
- Product and item photos now fit inside their thumbnails and detail frames
  (`contain`) instead of being cropped.

## 1.1.6

- Joining an existing household from a new device: onboarding now offers
  "Join an existing household" (server address, joining code, name, server
  account) and skips household creation, pantry setup and staples. Deep links
  (`openpantry://join?server=…&code=…`) open the join form prefilled on a fresh
  install.
- Default category artwork is now 512×512 (upscaled from the 128px renders)
  so item detail pages are no longer blurry.
- Pantry and Shopping list show the connected/sync status beside the tab title,
  right aligned.
- Pantry's Add button is a FAB beside the search field, and the search field
  shrinks to make room for it.
- Sort/filter control moved out of the header and into the filter chip row as
  the first chip, left of "All".

## 1.1.5

- Self-hosted backend streamlined for one household per server: schema migrates
  automatically, `http://<host>:8090/` offers first-run household setup, and the
  household page now shows read-only Pantry and Shopping list with live updates.
- Removed the legacy Supabase/PostgREST fallback; PocketBase is the only backend.
  An old PostgREST config is ignored safely and Settings → Add member shows a
  reconnect notice.
- Onboarding is local-only; connecting a server now happens only in Settings →
  Add member (PocketBase-only, no anon-key field).
- Add member UX: when both the server and phone have stock, choose which
  pantry wins; share joining codes as an `openpantry://join` deep link; connected
  screen links to the household web page.
- Barcode lookup now keeps high-resolution OpenFoodFacts images (and upgrades
  old 100/200px thumbnails) so scanned product photos are no longer blurry.
- F-Droid release prep: `fdroid` Android flavor drops `REQUEST_INSTALL_PACKAGES`
  and disables the GitHub self-updater; the `github` flavor keeps both.
- Barcode scanning now uses ZXing (Apache-2.0) through the local
  `openpantry-scanner` module instead of `expo-camera`, removing Google ML Kit
  and Play Services from the APK.
- Removed `expo-notifications` (Firebase), `expo-auth-session` (Install
  Referrer), and `expo-dev-client`; the update-ready notification was dropped
  because the update sheet already shows progress.
- Release builds allow cleartext HTTP so self-hosted PocketBase servers on a LAN
  work from release builds.

## 1.1.4

- The item form is chips everywhere: category and location are tappable chip
  rows with the guess pre-selected and an inline "+ New" chip for custom values.
- The count entry, "Counted today" line and count sheet were removed — the
  quantity steppers already do that job. Existing "counted" history still shows.

## 1.1.3

- Haptics follow the causal moment: sheet dismiss and spring-back tick with the
  spring, destructive confirms use the heavier 20 ms effect, and silent
  data-changing taps (suggestion adds, Add again) now tick.
- Fixed the local Android app-picker module's layout so autolinking actually
  includes it (`build.gradle`, sources under `src/main/java`).

## 1.1.2

- The share sheet offers the user's own grocery app: pick it once, then
  "Copy & open <app>" copies the list and opens the app with the search box.
  No hardcoded app list; Android `<queries>` added for launchable apps.
- Developer menu can seed a to-buy list and open the hand-off sheet in one tap.

## 1.1.1

- The shopping list hands off in one tap: plain comma-separated names, Copy
  list, and Share. CSV export moved out of the share sheet (Settings export
  stays). Purchased rows gained "Add again"; removing one is long press.

## 1.1.0

- The project is now openPantry. Same app, same features, new name: the Android
  package, deep links (`openpantry://`), the repository and every doc follow.
  Existing installs of 1.0.x must uninstall before updating — the package id
  changed, which also means local data does not carry over.
- The self-hosted server renamed to match, and a fresh install self-bootstraps
  its schema through the browser import; the server on warthog was reset to the
  new name (its data was empty).

## 1.0.18

- Saving an edit keeps you on the item instead of throwing you back to the list.
- Tap the item photo to replace it; long press still opens the viewer.
- Category and location on a new item now say "Change" and carry quick-pick
  chips, so the suggestion can be corrected without opening a sheet.

## 1.0.17

- The household has a web UI at the server: sign in, see members, add or remove
  an account, and make a joining code with a QR.
- Scanning that QR with the camera app opens Glean with the address and code
  filled in.
- Restock suggestions only appear when there is evidence: a measured rate from
  two or more uses, or a pantry untouched for three weeks. Category guesses no
  longer count.
- Item detail shows a 30-day stock sparkline and the measured usage rate.
- Adding an item is two steps: name and quantity, then where it lives, with the
  category guessed from the name.

## 1.0.16

- Fixed: connecting to a PocketBase server showed no sign-in fields, and the
  "this server is empty → upload" card was missing. Both were regressions from
  the 1.0.14 rebuild.
- Releases now run a preflight (types, tests, a real bundle, and a check that
  every screen state actually renders) before a tag is pushed.

## 1.0.15

- Category and location pickers open again inside the item form.

## 1.0.14

- Add member asks one question first — I have a code, I run the server, or I
  haven't set one up — and shows only that path's fields.
- The self-hosted backend is PocketBase. The Postgres bundle is gone from the
  repo; its compose file remains in git at v1.0.13.
- Restock suggestions can be turned on again; the add-item sheet stays open
  across adds; clearing purchased tears the receipt away.

## 1.0.13

- The "stocked" stamp stays on screen before the shopping list switches tabs.

## 1.0.12

- Tap feedback uses a 12 ms vibration, which is what the phone can actually feel.
- Category and location pickers use the gesture sheet.

## 1.0.11

- Haptics moved off the vibrator buzz and onto the system gesture constants, with
  a bench in Developer to compare them.
- Sheets let go: a downward drag hands off from a scrolled list.

## 1.0.10

- Self-hosted sync actually works: the app stopped sending an Authorization
  header that made the bundled PostgREST answer 500. Anyone who tried to
  connect a server before this release had a broken connection.
- The app understands two backends. Point it at a PocketBase server and it asks
  for that server's account instead of a key; everything else is unchanged.
- Joining a household is a six-character code, valid ten minutes, burned on use.
- Returning to the app refreshes from the server, so a second phone sees changes
  without the manual restore.
- The server can be locked with a shared token (`GLEAN_TOKEN`), and the app says
  so when a server rejects the key instead of blaming the address.
- Backups: `scripts/backend-backup.sh` and `backend-restore.sh`.

## 1.0.9

- Settings gains a Developer section: preview the update sheet, walk a download,
  post the ready notification, restart onboarding, seed a sample pantry.
- The scanner no longer blocks on picking a location, unknown products can be
  named inline, and there is a torch.
- Onboarding asks for the pantry name.
- Tap feedback uses Android's haptic constants instead of a vibrator buzz, and
  only where a tap changes data.

## 1.0.8

- Updates install in the app: the sheet shows progress, the notification fires
  when the APK is ready, and the download is kept so it can be installed later.
- Settings was reorganised: one Household card, no fake account rows, Accent
  inside Appearance, and the update row reports its state.
- Dialogs animate out as well as in.

## 1.0.5

- Settings shows when the pantry last synced, instead of a bare "Connected", and
  the About row reports the real app version.
- Fixes the 1.0.4 crash on 64-bit phones: the `arm64-v8a` build was missing its
  native libraries (`libworklets.so` and friends), so it died at launch.
- The release script now builds both ABIs in one Gradle run and refuses to ship
  an APK whose native libraries are incomplete.

## 1.0.4 — withdrawn

Broken on 64-bit devices; replaced by 1.0.5.

## 1.0.3

- New first-run welcome: what Glean does, your name, and a quick pick of common
  staples that fills the pantry.
- Choose where your pantry lives: on this device, or on a server you host.

## 1.0.2

- Smaller downloads: one APK per phone chip instead of a single large one.
- Clearer file names (`glean-<version>-<abi>.apk`).

## 1.0.1

- Fixed the first-run screen getting stuck on "Get started".

## 1.0.0

- First release: local-first pantry, shopping list, history, CSV import/export.
- Optional self-hosted backend for cross-device sync.
