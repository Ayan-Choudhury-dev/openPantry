#!/usr/bin/env node
//
// Smoke-test the self-hosted backend against a local PocketBase binary.
//
//   PB_BIN=/tmp/pocketbase-bin/pocketbase node scripts/backend-smoke.mjs
//
// Starts PocketBase with the repo's migrations, hooks and web page in a temp
// directory, then exercises first-run setup, rules, pairing codes and the
// household page. No Docker required.

import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const backend = join(root, 'backend', 'pocketbase');
const pbBin = process.env.PB_BIN;
if (!pbBin) {
  console.error('PB_BIN is required: path to a PocketBase 0.23.x binary');
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

const tmp = mkdtempSync(join(tmpdir(), 'openpantry-smoke-'));
let child;
let logs = '';

async function main() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const dataDir = join(tmp, 'pb_data');
  const migrationsDir = join(tmp, 'pb_migrations');
  const hooksDir = join(tmp, 'hooks');
  const publicDir = join(tmp, 'web');
  cpSync(join(backend, 'pb_migrations'), migrationsDir, { recursive: true });
  cpSync(join(backend, 'hooks'), hooksDir, { recursive: true });
  cpSync(join(backend, 'web'), publicDir, { recursive: true });

  child = spawn(
    pbBin,
    [
      'serve',
      `--http=127.0.0.1:${port}`,
      `--dir=${dataDir}`,
      `--migrationsDir=${migrationsDir}`,
      `--hooksDir=${hooksDir}`,
      `--publicDir=${publicDir}`,
    ],
    { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  child.stdout.on('data', d => { logs += d.toString(); });
  child.stderr.on('data', d => { logs += d.toString(); });

  // Wait for the server to come up.
  let up = false;
  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode !== null) throw new Error(`PocketBase exited early:\n${logs}`);
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) { up = true; break; }
    } catch { /* retry */ }
    await new Promise(r => setTimeout(r, 250));
  }
  assert(up, `PocketBase did not start:\n${logs}`);

  const json = async (path, options = {}) => {
    const res = await fetch(`${base}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { res, body };
  };

  // 1. Fresh server: schema applied, no users yet.
  const status0 = await json('/api/openpantry/status');
  assert(status0.res.ok, `status failed: ${status0.res.status} ${JSON.stringify(status0.body)}`);
  assert(status0.body.initialized === false, `expected initialized=false, got ${JSON.stringify(status0.body)}`);

  // 2. First-run setup validation + creation.
  let r = await json('/api/openpantry/setup', {
    method: 'POST',
    body: JSON.stringify({ houseName: '', name: 'Ayan', email: 'Owner@Example.COM', password: 'password123' }),
  });
  assert(r.res.status === 400, `empty houseName should be 400, got ${r.res.status}`);
  r = await json('/api/openpantry/setup', {
    method: 'POST',
    body: JSON.stringify({ houseName: 'Test Pantry', name: 'Ayan', email: 'owner@example.com', password: 'short' }),
  });
  assert(r.res.status === 400, `short password should be 400, got ${r.res.status}`);

  r = await json('/api/openpantry/setup', {
    method: 'POST',
    body: JSON.stringify({
      houseName: 'Test Pantry',
      name: 'Ayan',
      email: 'Owner@Example.COM',
      password: 'password123',
    }),
  });
  assert(r.res.ok, `setup failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  const houseId = r.body.house_id;
  assert(typeof houseId === 'string' && houseId.length > 0, `setup should return house_id, got ${JSON.stringify(r.body)}`);

  const status1 = await json('/api/openpantry/status');
  assert(status1.body.initialized === true, `expected initialized=true, got ${JSON.stringify(status1.body)}`);

  r = await json('/api/openpantry/setup', {
    method: 'POST',
    body: JSON.stringify({
      houseName: 'Second Pantry',
      name: 'Other',
      email: 'other@example.com',
      password: 'password456',
    }),
  });
  assert(r.res.status === 409, `second setup should be 409, got ${r.res.status}`);

  // 3. Sign in and verify one house exists.
  r = await json('/api/collections/users/auth-with-password', {
    method: 'POST',
    body: JSON.stringify({ identity: 'owner@example.com', password: 'password123' }),
  });
  assert(r.res.ok, `sign-in failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  const token = r.body.token;
  const authHeaders = { Authorization: token };

  r = await json('/api/collections/houses/records', { headers: authHeaders });
  assert(r.res.ok, `houses list failed: ${r.res.status}`);
  assert(r.body.items.length === 1, `expected 1 house, got ${r.body.items.length}`);
  assert(r.body.items[0].uid === houseId, 'house uid should equal setup house_id');

  // Create an inventory row for the rules and web-dashboard checks.
  r = await json('/api/collections/inventory/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      uid: 'item-1',
      house_id: houseId,
      name: 'Milk',
      qty: 2,
      category: 'Dairy',
      location: 'Fridge',
    }),
  });
  assert(r.res.ok, `create inventory item failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  const itemRecordId = r.body.id;

  r = await json('/api/collections/shopping_list/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      uid: 'shop-1',
      house_id: houseId,
      name: 'Eggs',
      target_qty: 1,
      status: 'to_buy',
    }),
  });
  assert(r.res.ok, `create shopping item failed: ${r.res.status} ${JSON.stringify(r.body)}`);

  // App-shaped consumption log includes result_qty/action; PB should accept it.
  r = await json('/api/collections/consumption_logs/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      uid: 'log-1',
      house_id: houseId,
      inventory_id: 'item-1',
      item_name: 'Milk',
      qty: 1,
      action: 'used',
      consumed_at: new Date().toISOString(),
      user_id: null,
      result_qty: 2,
    }),
  });
  assert(r.res.ok, `create consumption log failed: ${r.res.status} ${JSON.stringify(r.body)}`);

  // 4. Pairing code: create authenticated, redeem unauthenticated through hook, burn once.
  const code = 'ABC234';
  r = await json('/api/collections/pairing_codes/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      code,
      house_id: houseId,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    }),
  });
  assert(r.res.ok, `create pairing code failed: ${r.res.status} ${JSON.stringify(r.body)}`);

  // Rules: anonymous signup is refused.
  const anonSignup = await json('/api/collections/users/records', {
    method: 'POST',
    body: JSON.stringify({
      email: 'intruder@example.com',
      password: 'password123',
      passwordConfirm: 'password123',
    }),
  });
  assert(!anonSignup.res.ok, `anonymous user signup should be refused, got ${anonSignup.res.status}`);

  // Rules: authenticated members see rows; anonymous callers see none.
  r = await json('/api/collections/inventory/records', { headers: authHeaders });
  assert(r.res.ok && r.body.items.length === 1, 'member should see the inventory item');
  for (const name of ['inventory', 'shopping_list', 'users', 'houses', 'pairing_codes']) {
    const anon = await json(`/api/collections/${name}/records`);
    if (anon.res.ok) {
      assert(Array.isArray(anon.body.items) && anon.body.items.length === 0, `unauthenticated read of ${name} leaked rows`);
    }
  }
  let view = await fetch(`${base}/api/collections/inventory/records/${itemRecordId}`);
  assert(!view.ok, `unauthenticated view of inventory row should be refused, got ${view.status}`);

  r = await json('/api/openpantry/redeem', { method: 'POST', body: JSON.stringify({ code }) });
  assert(r.res.ok, `redeem failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  assert(r.body.house_id === houseId, `redeem returned wrong house: ${JSON.stringify(r.body)}`);

  r = await json('/api/openpantry/redeem', { method: 'POST', body: JSON.stringify({ code }) });
  assert(!r.res.ok, `second redeem should fail, got ${r.res.status}`);

  // Expired code is refused.
  r = await json('/api/collections/pairing_codes/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      code: 'OLD234',
      house_id: houseId,
      expires_at: new Date(Date.now() - 60000).toISOString(),
    }),
  });
  assert(r.res.ok, `create expired pair code failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  r = await json('/api/openpantry/redeem', { method: 'POST', body: JSON.stringify({ code: 'OLD234' }) });
  assert(!r.res.ok, `expired code should fail, got ${r.res.status}`);

  // 5. Web add-member shape + member management rules.
  const webPassword = 'temporary-pass-456';
  r = await json('/api/collections/users/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      email: 'web@example.com',
      password: webPassword,
      passwordConfirm: webPassword,
      emailVisibility: true,
    }),
  });
  assert(r.res.ok, `web add-member create failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  const webUserId = r.body.id;
  r = await json(`/api/collections/users/records/${webUserId}`, {
    method: 'PATCH',
    headers: authHeaders,
    body: JSON.stringify({ name: 'Web Member' }),
  });
  assert(r.res.ok, `owner should be able to update another member: ${r.res.status} ${JSON.stringify(r.body)}`);
  r = await json('/api/collections/users/records', { headers: authHeaders });
  assert(r.body.items.length === 2, `owner should see 2 members, got ${r.body.items.length}`);
  r = await json(`/api/collections/users/records/${webUserId}`, { method: 'DELETE', headers: authHeaders });
  assert(r.res.ok, `owner should be able to remove another member: ${r.res.status}`);

  // 6. Invite claim still works.
  const inviteCode = 'INV123';
  r = await json('/api/collections/users/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      email: 'sam@example.com',
      password: 'temporary-pass-123',
      passwordConfirm: 'temporary-pass-123',
      name: 'Sam',
      invite_code: inviteCode,
      invite_expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }),
  });
  assert(r.res.ok, `create invite user failed: ${r.res.status} ${JSON.stringify(r.body)}`);
  r = await json('/api/openpantry/claim', {
    method: 'POST',
    body: JSON.stringify({ code: inviteCode, password: 'new-password-123' }),
  });
  assert(r.res.ok, `claim failed: ${r.res.status} ${JSON.stringify(r.body)}`);

  // 6. Household page is served.
  const page = await fetch(`${base}/`);
  const html = await page.text();
  assert(page.ok && html.includes('openPantry'), 'household page should be served at /');
  assert(html.includes('id="setup"') && html.includes('Set up the pantry server'), 'page should include the first-run setup section');
  assert(html.includes('/api/openpantry/setup') && html.includes('/api/openpantry/status'), 'page script should call status/setup hooks');
  for (const id of ['pantry', 'pantry-search', 'shopping-list']) {
    assert(html.includes(`id="${id}"`), `page should include #${id}`);
  }
  assert(html.includes('subscribe('), 'page should subscribe to realtime updates');
  assert(!html.includes('house.created'), 'page must not reference missing houses.created field');

  console.log('ok: backend smoke passed');
}

try {
  await main();
} catch (error) {
  console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
  if (logs) console.error(`\nPocketBase log:\n${logs.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null) child.kill('SIGTERM');
  rmSync(tmp, { recursive: true, force: true });
}
