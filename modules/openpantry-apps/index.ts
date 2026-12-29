import { requireOptionalNativeModule } from 'expo-modules-core';

/**
 * Android bridge for the grocery hand-off: lists launchable apps and opens one.
 *
 * Android only — the optional module is `null` everywhere else, and callers hide
 * the picker on platforms that cannot answer.
 */

export interface LaunchableApp {
  label: string;
  packageName: string;
}

const native = requireOptionalNativeModule('OpenPantryApps') as {
  getLaunchableApps(): Promise<LaunchableApp[]>;
  openApp(packageName: string): void;
  isFdroidBuild?: () => boolean;
} | null;

export function appsSupported(): boolean {
  return native !== null;
}

export async function getLaunchableApps(): Promise<LaunchableApp[]> {
  if (!native) return [];
  return native.getLaunchableApps();
}

export function openApp(packageName: string): void {
  native?.openApp(packageName);
}

/** True on the F-Droid flavor, where the app must not self-update. */
export function isFdroidBuild(): boolean {
  try {
    return native?.isFdroidBuild?.() ?? false;
  } catch {
    return false;
  }
}
