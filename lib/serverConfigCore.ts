// Pure helpers for the self-hosted server config. Kept free of SQLite/Expo
// imports so Vitest can cover them without a React Native runtime.

export interface ServerConfig {
  url: string;
  token: string;
}

export type StoredServerRows = Record<string, string | undefined>;

export const URL_KEY = 'server_url';
export const KEY_KEY = 'server_anon_key';
export const BACKEND_KEY = 'server_backend';
export const TOKEN_KEY = 'server_token';

/** Accept "box.local:8090", "http://box.local:8090/", "https://x.dev". */
export function normalizeAddress(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** PocketBase is the only backend this app speaks now. */
export function parseServerConfigRows(rows: StoredServerRows): ServerConfig | null {
  const url = (rows[URL_KEY] ?? '').trim();
  if (!url) return null;
  if (rows[BACKEND_KEY] !== 'pocketbase') return null;
  return { url, token: rows[TOKEN_KEY] ?? '' };
}

/** True when the phone still has a removed PostgREST config saved. */
export function isLegacyServerConfigRows(rows: StoredServerRows): boolean {
  return Boolean((rows[URL_KEY] ?? '').trim()) && rows[BACKEND_KEY] !== 'pocketbase';
}

const CONFIG_KEYS = [URL_KEY, KEY_KEY, BACKEND_KEY, TOKEN_KEY];
export { CONFIG_KEYS };
