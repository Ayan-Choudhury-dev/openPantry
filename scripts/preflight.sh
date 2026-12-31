#!/usr/bin/env bash
#
# Everything that must be true before a release is tagged.
#
#   scripts/preflight.sh
#
# A tag triggers a CI build that publishes to users, so the check belongs before
# the tag, not after it. `tsc` catches types; the bundle step catches imports
# and modules that only fail when Metro resolves them; the UI checks below catch
# the class of mistake that shipped 1.0.15 (state changed, nothing rendered).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

step() { echo; echo "== $*"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

step "Typecheck"
npm run typecheck

step "Tests"
npm test

step "Bundle (catches imports Metro would fail on)"
OUT="$(mktemp -d)"
npx expo export --platform android --output-dir "$OUT" > /tmp/openpantry-preflight-export.log 2>&1 \
  || { tail -30 /tmp/openpantry-preflight-export.log; fail "expo export failed"; }
BUNDLE="$(find "$OUT" -name '*.hbc' -o -name '*.js' | head -1)"
[[ -n "$BUNDLE" ]] || fail "no bundle produced"
echo "ok: $(du -h "$BUNDLE" | cut -f1) bundle"
rm -rf "$OUT"

# --- UI wiring checks -------------------------------------------------------
# Every useState setter in a screen must appear in the rendered JSX, otherwise
# the state changes and the screen does not. This is the 1.0.15 bug, caught
# cheaply: `pbLogin` was set but never read in the tree.
step "Screens: state is rendered"
node scripts/check-screen-wiring.mjs

# --- F-Droid readiness checks ----------------------------------------------
# The metadata file is what F-Droid submits from; drift between it, app.json
# and build.gradle ships the wrong version or fails the buildserver.
step "F-Droid metadata matches app version"
META_CHECK="$(mktemp)"
cat > "$META_CHECK" <<'NODE'
const fs = require('fs');
const appVersion = JSON.parse(fs.readFileSync('app.json', 'utf8')).expo.version;
const gradle = fs.readFileSync('android/app/build.gradle', 'utf8');
const gName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
const gCode = gradle.match(/versionCode\s+(\d+)/)?.[1];
const meta = fs.readFileSync('metadata/io.github.ayanchoudhurydev.openpantry.yml', 'utf8');
const mName = meta.match(/^\s*- versionName:\s*(\S+)/m)?.[1];
const mCode = meta.match(/^\s*versionCode:\s*(\d+)/m)?.[1];
const mCommit = meta.match(/^\s*commit:\s*(\S+)/m)?.[1];
const curName = meta.match(/^CurrentVersion:\s*(\S+)/m)?.[1];
const curCode = meta.match(/^CurrentVersionCode:\s*(\d+)/m)?.[1];
const errs = [];
if (gName !== appVersion) errs.push(`build.gradle versionName=${gName} != app.json ${appVersion}`);
if (gCode !== mCode) errs.push(`metadata versionCode=${mCode} != build.gradle ${gCode}`);
if (mName !== appVersion) errs.push(`metadata versionName=${mName} != app.json ${appVersion}`);
if (mCommit !== `v${appVersion}`) errs.push(`metadata commit=${mCommit} != v${appVersion}`);
if (curName !== appVersion) errs.push(`CurrentVersion=${curName} != ${appVersion}`);
if (curCode !== gCode) errs.push(`CurrentVersionCode=${curCode} != ${gCode}`);
const banned = ['expo-camera', 'expo-notifications', 'expo-auth-session', 'expo-dev-client', '@supabase/supabase-js'];
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
for (const dep of banned) {
  if (pkg.dependencies?.[dep] || pkg.devDependencies?.[dep]) errs.push(`F-Droid blocker: ${dep} is installed`);
}
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
console.log(`ok: metadata v${mName} (${mCode}) matches app`);
NODE
node "$META_CHECK"
rm -f "$META_CHECK"

if [[ -n "${PB_BIN:-}" ]]; then
  step "Backend smoke (local PocketBase binary)"
  PB_BIN="$PB_BIN" node scripts/backend-smoke.mjs
fi

step "Docs: no links to removed files"
if grep -rn "backend/docker-compose.yml\|backend/README.md\|backend/nginx" \
    --include="*.md" . --exclude-dir=node_modules --exclude-dir=.git >/dev/null 2>&1; then
  grep -rn "backend/docker-compose.yml\|backend/README.md\|backend/nginx" \
    --include="*.md" . --exclude-dir=node_modules --exclude-dir=.git | head -5
  fail "docs point at files that no longer exist"
fi
echo "ok"

echo
echo "preflight passed — safe to tag"
