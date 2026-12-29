// Pure row-shape helpers for PocketBase sync. PocketBase ids are 15-char
// alphanumerics; openPantry rows keep their UUID in `uid` and must not send
// our local `id` field.

export type SyncRow = Record<string, unknown>;

export function stripPocketBaseId(row: SyncRow): SyncRow {
  const out: SyncRow = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined || key === 'id') continue;
    out[key] = value;
  }
  return out;
}

export function targetHouseRow(row: SyncRow, houseId: string): SyncRow {
  return { ...stripPocketBaseId(row), house_id: houseId };
}
