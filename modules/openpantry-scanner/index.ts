import React from 'react';
import { Platform, View, type ViewProps } from 'react-native';
import { requireNativeView } from 'expo';

/**
 * Android barcode scanner backed by ZXing (Apache-2.0).
 *
 * Replaces expo-camera's CameraView for scanning so no Google ML Kit or Play
 * Services dependency is shipped. On other platforms the component renders an
 * empty view; the scan screen is Android-only.
 */

export interface ScannerResult {
  data: string;
  raw?: string;
  type?: string;
}

export interface ScannerViewProps extends ViewProps {
  torch?: boolean;
  barcodeTypes?: string[];
  onBarcodeScanned?: (result: ScannerResult) => void;
}

type NativeScannerProps = Omit<ScannerViewProps, 'onBarcodeScanned'> & {
  onBarcodeScanned?: (event: { nativeEvent: ScannerResult }) => void;
};

const NativeScanner: React.ComponentType<NativeScannerProps> | null =
  Platform.OS === 'android' ? requireNativeView('OpenPantryScanner') : null;

export function ScannerView({ onBarcodeScanned, ...rest }: ScannerViewProps) {
  if (!NativeScanner) return React.createElement(View, rest);

  const onEvent = onBarcodeScanned
    ? (event: { nativeEvent: ScannerResult }) => onBarcodeScanned(event.nativeEvent)
    : undefined;

  return React.createElement(NativeScanner, {
    ...rest,
    onBarcodeScanned: onEvent,
  });
}
