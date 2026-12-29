import { describe, it, expect } from 'vitest';
import {
  normalizeAddress,
  parseServerConfigRows,
  isLegacyServerConfigRows,
} from './serverConfigCore';

describe('normalizeAddress', () => {
  it('adds http:// when no scheme is given', () => {
    expect(normalizeAddress('box.local:8090')).toBe('http://box.local:8090');
  });

  it('strips trailing slashes', () => {
    expect(normalizeAddress('http://192.168.1.20:8090///')).toBe('http://192.168.1.20:8090');
  });

  it('keeps https:// addresses', () => {
    expect(normalizeAddress('https://pantry.example.com/')).toBe('https://pantry.example.com');
  });

  it('returns empty string for blank input', () => {
    expect(normalizeAddress('   ')).toBe('');
  });
});

describe('parseServerConfigRows', () => {
  it('reads a PocketBase config', () => {
    expect(
      parseServerConfigRows({
        server_url: 'http://box.local:8090',
        server_backend: 'pocketbase',
        server_token: 'tok-123',
      }),
    ).toEqual({ url: 'http://box.local:8090', token: 'tok-123' });
  });

  it('ignores a legacy PostgREST config', () => {
    const rows = {
      server_url: 'http://old.local:8000',
      server_backend: 'postgrest',
      server_anon_key: 'openpantry',
    };
    expect(parseServerConfigRows(rows)).toBeNull();
    expect(isLegacyServerConfigRows(rows)).toBe(true);
  });

  it('treats a url without a backend marker as legacy', () => {
    const rows = { server_url: 'http://old.local:8000', server_anon_key: 'openpantry' };
    expect(parseServerConfigRows(rows)).toBeNull();
    expect(isLegacyServerConfigRows(rows)).toBe(true);
  });

  it('returns null with no url and is not legacy', () => {
    expect(parseServerConfigRows({})).toBeNull();
    expect(isLegacyServerConfigRows({})).toBe(false);
  });

  it('does not mark a PocketBase config as legacy', () => {
    const rows = { server_url: 'http://box.local:8090', server_backend: 'pocketbase' };
    expect(parseServerConfigRows(rows)).toEqual({ url: 'http://box.local:8090', token: '' });
    expect(isLegacyServerConfigRows(rows)).toBe(false);
  });
});
