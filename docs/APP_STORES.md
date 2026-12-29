# Shipping openPantry

openPantry currently reaches users one way: **an APK attached to a GitHub release**.
The other channels are prepared but not live. This page says exactly what each
one needs and what is still missing.

## Status at a glance

| Channel | Artifact | Version control | Status |
|---|---|---|---|
| GitHub releases (direct APK) | `openpantry-<version>-arm64-v8a.apk`, `openpantry-<version>-armeabi-v7a.apk` | `app.json` `version` + `versionCode` in `android/app/build.gradle` | **Live** — built by GitHub Actions |
| Google Play | `.aab` from the `production` EAS profile | Play version code (Play Console) | **Not started** — no release keystore, no listing |
| F-Droid | source build from a tagged commit | `versionName` / `versionCode` in the metadata file | **Recipe ready** — `metadata/*.yml` has a `Builds:` entry for v1.1.5 (versionCode 25), untested on their buildserver |


## 1. Direct APK (current channel)

How it works today:

1. `version` in `app.json` and `versionName`/`versionCode` in
   `android/app/build.gradle` are bumped together (currently `1.0.3` / `4`).
2. A release build produces per-ABI splits (`android/app/build.gradle`,
   `splits.abi`: `armeabi-v7a`, `arm64-v8a`, `universalApk false`).
3. The two APKs are renamed `openpantry-<version>-<abi>.apk` and attached to a GitHub
   release tagged `v<version>`.
4. On launch the app fetches
   `https://api.github.com/repos/Ayan-Choudhury-dev/openPantry/releases/latest` and
   compares `tag_name` to `app.json`'s version (`lib/updates.ts`). Newer → the
   Updates sheet downloads the APK and hands it to Android's installer.

The GitHub flavor (`assembleGithubRelease`) declares
`REQUEST_INSTALL_PACKAGES` and includes the in-app installer; the `fdroid`
flavor drops both the permission and the updater.

**Known limitation:** release builds are signed with the committed
`android/app/debug.keystore` (`signingConfig signingConfigs.debug` in the
release block). That is acceptable for a self-published APK only as long as the
key never changes — every future APK must be signed with the same key or
upgrades fail with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`.

## 2. Google Play

Requirements, none of which are done yet:

- **Release keystore.** Generate one and keep it out of the repo:

  ```bash
  keytool -genkeypair -v -keystore openpantry-release.keystore \
    -alias openpantry -keyalg RSA -keysize 2048 -validity 10000
  ```

  Wire it in through `android/gradle.properties` (git-ignored) or EAS
  credentials (`eas credentials`). Do not commit the keystore or its passwords.
- **AAB.** Play rejects APKs. Use the `production` EAS profile (`eas.json`:
  `autoIncrement: true`) which builds an AAB, or
  `./gradlew bundleRelease` locally.
- **Version code.** `autoIncrement` with `appVersionSource: remote` keeps the
  Play version code in EAS. Once Play is the channel, never let it collide with
  codes already used by released APKs.
- **Data safety form.** Answer honestly: no account, no analytics, no crash
  reporting, no ad SDK. Data stored on device only. Network calls: an optional
  user-supplied self-hosted URL, plus the GitHub releases check in
  `lib/updates.ts`. Declare the camera permission (`android.permission.CAMERA`,
  used for barcode scanning) and that photos stay on device.
- **Store listing.** Short description, full description, screenshots per
  device class, feature graphic, 512×512 icon. Suggested copy, matching the
  F-Droid metadata:

  > **Short:** Track your pantry and shopping list, entirely on your device.
  >
  > **Full:** openPantry is a local-first pantry tracker. Keep track of what is in
  > your kitchen, know what is running low, and build a shopping list — all
  > stored on your device with no account and no server.

- **Policy notes.** No tracking SDK, so no consent flow is needed. Play requires
  a privacy policy URL even for local-only apps; host one that states the above.
- **Closed testing** before production on a new developer account.

## 3. F-Droid

F-Droid builds from source and **signs with its own key**, so the debug keystore
in `android/app/build.gradle` does not block this channel. It does mean a user
cannot move between the GitHub APK and the F-Droid build without uninstalling —
different signing keys, same package name.

The Android build has two `distribution` flavors:

| Flavor | `REQUEST_INSTALL_PACKAGES` | Updater | Output |
|---|---|---|---|
| `github` | yes | GitHub Releases self-updater | per-ABI split APKs (`assembleGithubRelease`) |
| `fdroid` | no | disabled (`lib/updates.ts` checks the flavor flag) | unsigned universal APK (`assembleFdroidRelease -PopenpantryFdroid=true`) |

F-Droid's recipe (`metadata/io.github.ayanchoudhurydev.openpantry.yml`) for
v1.1.5 / versionCode 25:

```
subdir      android/app      android/ is committed, so no expo prebuild
sudo        forky nodejs/npm + openjdk-17-jdk-headless
init        cd ../.. && npm ci
gradle      fdroid           assembleFdroidRelease
gradleprops openpantryFdroid=true, reactNativeArchitectures=arm64-v8a,armeabi-v7a
ndk         27.1.12297006
output      build/outputs/apk/fdroid/release/app-fdroid-release-unsigned.apk
auto-update Version + Tags + UpdateCheckData (reads versionCode/versionName from build.gradle)
```

Proprietary dependencies were removed so the build passes F-Droid's scanner:

- **No Firebase / expo-notifications** — the update-ready notification was
  dropped; the update sheet already owns the update UX.
- **No Google ML Kit / Play Services / expo-camera** — barcode scanning uses the
  local `modules/openpantry-scanner` module backed by ZXing Android Embedded
  (Apache-2.0).
- **No Install Referrer** — `expo-auth-session` / `expo-dev-client` were removed.
- `scanignore` covers the 8 React Native/Expo Gradle files with local Maven URLs
  and the prebuilt Linux Hermes compiler; `scandelete` clears binaries under
  `node_modules` and the extensionless clipboard PNGs under `Design/`.

Known risks on the F-Droid buildserver:

1. **System Gradle version** — F-Droid invokes its system `gradle` from
   `subdir`; the project wrapper is Gradle 9.4.1.
2. **JDK/toolchain mismatch** — `@react-native/gradle-plugin` pins jvmToolchain
   17; if the buildserver defaults to JDK 21, an `init`/`prebuild` patch may be
   needed (same as other Expo recipes).
3. **npm ci network** — `init` runs before network is disabled.

The changelog for F-Droid/fastlane lives at
`fastlane/metadata/android/en-US/changelogs/25.txt`; bump it alongside the
version code.

## 4. iOS

No `ios/` directory is committed and no build has ever been produced. Shipping
would need: an Apple Developer account, `npx expo prebuild --platform ios`, a
signing profile, App Store Connect metadata, and a privacy manifest
(`PrivacyInfo.xcprivacy`) for the APIs used. None of that exists. See
[MOBILE.md](MOBILE.md#ios-development-build).

## Checklist before the next release

- [ ] Bump `app.json` `version`, `versionName`, and `versionCode` together
      (`scripts/release.sh` also updates `metadata/*.yml`)
- [ ] Add `fastlane/metadata/android/en-US/changelogs/<versionCode>.txt`
- [ ] `npm run typecheck` and `npm test` pass (`scripts/preflight.sh` checks
      F-Droid metadata matches app.json/build.gradle)
- [ ] Build both ABI splits, rename to `openpantry-<version>-<abi>.apk`
- [ ] Smoke-test on a physical arm64 device and a 32-bit device if available
- [ ] Tag `v<version>`, attach APKs, write release notes
- [ ] Confirm the in-app update dialog appears for the previous version
