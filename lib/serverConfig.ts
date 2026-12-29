import { getDb } from './db/client';
import {
  BACKEND_KEY,
  CONFIG_KEYS,
  TOKEN_KEY,
  URL_KEY,
  isLegacyServerConfigRows,
  normalizeAddress,
  parseServerConfigRows,
  type ServerConfig,
} from './serverConfigCore';

// Self-hosted backend configuration, persisted in the local SQLite `meta`
// table. Absent = local-only mode. PocketBase is the only supported backend.

export { normalizeAddress };
export type { ServerConfig };

async function readConfigRows(): Promise<Record<string, string>> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ key: string; value: string }>(
    `SELECT key, value FROM meta WHERE key IN (${CONFIG_KEYS.map(() => '?').join(', ')})`,
    CONFIG_KEYS,
  );
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}

export async function getServerConfig(): Promise<ServerConfig | null> {
  return parseServerConfigRows(await readConfigRows());
}

/** True when a removed PostgREST server is still saved on this phone. */
export async function hasLegacyServerConfig(): Promise<boolean> {
  return isLegacyServerConfigRows(await readConfigRows());
}

export async function saveServerConfig(config: ServerConfig): Promise<void> {
  const db = await getDb();
  const write = (key: string, value: string) =>
    db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, value]);
  await write(URL_KEY, config.url);
  await write(BACKEND_KEY, 'pocketbase');
  await write(TOKEN_KEY, config.token);
}

/** Store a refreshed PocketBase token without rewriting the rest. */
export async function saveServerToken(token: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [TOKEN_KEY, token]);
}

export async function clearServerConfig(): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `DELETE FROM meta WHERE key IN (${CONFIG_KEYS.map(() => '?').join(', ')})`,
    CONFIG_KEYS,
  );
}
