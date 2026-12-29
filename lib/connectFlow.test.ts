import { describe, it, expect } from 'vitest';
import { chooseConnectAction, joinShareMessage } from './connectFlow';

describe('chooseConnectAction', () => {
  it('adopts when the phone has no pantry', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'srv', localHouseId: null, localCount: 0, serverCount: 4 }),
    ).toBe('adopt');
  });

  it('uploads into a fresh empty server household when the phone has items', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'srv', localHouseId: 'loc', localCount: 3, serverCount: 0 }),
    ).toBe('upload');
  });

  it('adopts when both sides are empty', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'srv', localHouseId: 'loc', localCount: 0, serverCount: 0 }),
    ).toBe('adopt');
  });

  it('asks when both server and phone have items', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'srv', localHouseId: 'loc', localCount: 3, serverCount: 4 }),
    ).toBe('choose');
  });

  it('adopts when only the server has items', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'srv', localHouseId: 'loc', localCount: 0, serverCount: 4 }),
    ).toBe('adopt');
  });

  it('is already connected when the house ids match', () => {
    expect(
      chooseConnectAction({ serverHouseId: 'same', localHouseId: 'same', localCount: 3, serverCount: 4 }),
    ).toBe('connect');
  });

  it('uploads the local house when the server has no house yet', () => {
    expect(
      chooseConnectAction({ serverHouseId: null, localHouseId: 'loc', localCount: 0, serverCount: 0 }),
    ).toBe('upload');
  });

  it('does nothing when neither side has a house', () => {
    expect(
      chooseConnectAction({ serverHouseId: null, localHouseId: null, localCount: 0, serverCount: 0 }),
    ).toBe('connect');
  });
});

describe('joinShareMessage', () => {
  it('includes a deep link with encoded server and code', () => {
    const message = joinShareMessage('http://192.168.1.20:8090', 'ABC234');
    expect(message).toContain(
      'openpantry://join?server=http%3A%2F%2F192.168.1.20%3A8090&code=ABC234',
    );
    expect(message).toContain('192.168.1.20:8090');
  });
});
