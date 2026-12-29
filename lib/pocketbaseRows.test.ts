import { describe, it, expect } from 'vitest';
import { stripPocketBaseId, targetHouseRow } from './pocketbaseRows';

describe('stripPocketBaseId', () => {
  it('drops the local UUID id but keeps the PocketBase uid', () => {
    const row = stripPocketBaseId({
      id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      uid: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      name: 'Milk',
      qty: 2,
      location: undefined,
    });
    expect(row).toEqual({
      uid: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      name: 'Milk',
      qty: 2,
    });
    expect('id' in row).toBe(false);
  });
});

describe('targetHouseRow', () => {
  it('rewrites house_id to the server house and strips the local id', () => {
    expect(
      targetHouseRow(
        { id: 'local-uuid', uid: 'local-uuid', house_id: 'local-house', name: 'Eggs' },
        'server-house',
      ),
    ).toEqual({ uid: 'local-uuid', house_id: 'server-house', name: 'Eggs' });
  });
});
