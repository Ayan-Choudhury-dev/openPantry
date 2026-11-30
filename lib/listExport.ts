import type { ShoppingItem } from '../store/useOpenPantryStore';

/**
 * The list, in the format grocery ordering apps understand.
 *
 * Names only, comma separated, no quantities: paste targets are search boxes
 * and quick-add fields, and "Milk ×2" just makes the paste noisy. Quantities
 * stay visible here, in the app.
 */
export function commaList(items: ShoppingItem[]): string {
  return items.map(item => item.name).join(', ');
}
