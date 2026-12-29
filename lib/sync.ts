import {
  pbPushHouse,
  pbPullHouse,
  pbFirstHouseId,
  pbCreatePairingCode,
  pbRedeemPairingCode,
  pbReplaceHouse,
} from './pocketbase';

// Push/pull between local SQLite and the self-hosted PocketBase server.
// PocketBase is the only backend: no server configured means every call is a
// no-op. Callers stay behind this seam.

export async function pushHouse(houseId: string, targetHouseId?: string): Promise<void> {
  return pbPushHouse(houseId, targetHouseId);
}

export async function pullHouse(houseId: string): Promise<boolean> {
  return pbPullHouse(houseId);
}

/** Replace a server household's rows with this phone's local pantry. */
export async function replaceServerHouse(houseId: string, targetHouseId: string): Promise<void> {
  return pbReplaceHouse(houseId, targetHouseId);
}

export async function firstServerHouseId(): Promise<string | null> {
  return pbFirstHouseId();
}

/** Mint a 6-character joining code for this pantry. Null when not connected. */
export async function createPairingCode(houseId: string): Promise<string | null> {
  return pbCreatePairingCode(houseId);
}

/** Resolve a joining code through the server hook and burn it. */
export async function redeemPairingCode(code: string): Promise<string | null> {
  return pbRedeemPairingCode(code);
}
