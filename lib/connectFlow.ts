// Pure decisions for the phone's Add-member flow, kept free of native imports
// so Vitest can cover them.

export type ConnectAction = 'adopt' | 'upload' | 'choose' | 'connect';

export interface ConnectState {
  serverHouseId: string | null;
  localHouseId: string | null;
  localCount: number;
  serverCount: number;
}

/**
 * Decide what connecting this phone to a server household should do:
 * - same house → connected
 * - fresh empty server house + phone stock → upload into it
 * - server already has stock + phone has stock → ask which pantry wins
 * - otherwise adopt the server pantry (or upload the local house when the
 *   server has no house at all)
 */
export function chooseConnectAction(state: ConnectState): ConnectAction {
  const { serverHouseId, localHouseId, localCount, serverCount } = state;
  if (!serverHouseId) return localHouseId ? 'upload' : 'connect';
  if (!localHouseId) return 'adopt';
  if (serverHouseId === localHouseId) return 'connect';
  if (serverCount === 0) return localCount > 0 ? 'upload' : 'adopt';
  if (localCount === 0) return 'adopt';
  return 'choose';
}

/** Share message with a deep link that opens the app with address + code. */
export function joinShareMessage(address: string, code: string): string {
  const link = `openpantry://join?server=${encodeURIComponent(address)}&code=${encodeURIComponent(code)}`;
  return `Join our pantry in openPantry: ${link}\n\nOr open Settings → Add member and enter ${address} with code ${code}.`;
}
