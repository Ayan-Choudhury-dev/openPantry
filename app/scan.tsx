import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Linking, ActivityIndicator, TextInput, AppState, PermissionsAndroid, Platform } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScannerView } from '../modules/openpantry-scanner';
import { Tappable } from '../components/ui/tappable';
import { Text } from '../components/ui/text';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { useOpenPantryStore, type InventoryItem } from '../store/useOpenPantryStore';
import { lookupProduct } from '../lib/productLookup';
import { thumbnailImageResolution, upgradeImageResolution } from '@/lib/productImage';
import { ProductImage } from '../components/ProductImage';
import { takeItemPhoto } from '../lib/itemPhoto';
import { theme } from '@/constants/theme';
import { useColors } from '@/lib/appearance';
import { showToast } from '@/lib/overlay';
import { tapHaptic } from '@/lib/haptics';

const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14'];

/** Loose name key for matching a scanned product against what's already stored. */
const normalizeName = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

type Pending = {
  barcode: string;
  name: string;
  brand?: string;
  category: string;
  location: string;
  qty: number;
  imageUrl?: string;
  status: 'looking-up' | 'ready' | 'unknown';
  /** 'topup' when the item already exists in the pantry. */
  mode: 'new' | 'topup';
  existingId?: string;
};

export default function ScanScreen() {
  const { inventory, addInventoryItem, editInventoryItem, restockInventory, logConsumption } = useOpenPantryStore();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const scannerSupported = Platform.OS === 'android';
  const [permission, setPermission] = useState<{ granted: boolean; canAskAgain: boolean } | null>(null);

  const refreshPermission = useCallback(async () => {
    if (!scannerSupported) {
      setPermission({ granted: false, canAskAgain: false });
      return;
    }
    const granted = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.CAMERA);
    setPermission({ granted, canAskAgain: true });
  }, [scannerSupported]);

  const requestPermission = useCallback(async () => {
    if (!scannerSupported) return;
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
      title: 'Camera access',
      message: 'openPantry uses the camera to scan product barcodes.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    setPermission({
      granted: result === PermissionsAndroid.RESULTS.GRANTED,
      canAskAgain: result !== PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN,
    });
  }, [scannerSupported]);

  useEffect(() => {
    void refreshPermission();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshPermission();
    });
    return () => sub.remove();
  }, [refreshPermission]);

  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [adds, setAdds] = useState(0);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [torch, setTorch] = useState(false);
  /** Barcode currently being renamed inline — unknown products are named here. */
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const lastScan = useRef<{ code: string; at: number }>({ code: '', at: 0 });

  const findExisting = useCallback(
    (barcode: string, name?: string): InventoryItem | undefined => {
      const byBarcode = inventory.find(i => i.barcode === barcode);
      if (byBarcode) return byBarcode;
      if (!name) return undefined;
      const key = normalizeName(name);
      return inventory.find(i => normalizeName(i.name) === key);
    },
    [inventory],
  );

  const handleScan = useCallback(
    async ({ data }: { data: string }) => {
      if (capturingPhoto) return;
      const now = Date.now();
      // The camera fires continuously — ignore an immediate repeat of the same code.
      if (data === lastScan.current.code && now - lastScan.current.at < 2000) return;
      lastScan.current = { code: data, at: now };

      // Already in this batch: bump the quantity rather than adding a second row.
      if (pending.some(p => p.barcode === data)) {
        setPending(prev => prev.map(p => (p.barcode === data ? { ...p, qty: p.qty + 1 } : p)));
        return;
      }

      tapHaptic();
      const known = findExisting(data);
      setPending(prev => [
        ...prev,
        {
          barcode: data,
          name: known?.name ?? '',
          category: known?.category ?? 'Other',
          // Details can be edited later; default to the existing location or Pantry.
          location: known?.location ?? 'Pantry',
          qty: 1,
          imageUrl: upgradeImageResolution(known?.image_url),
          status: known ? 'ready' : 'looking-up',
          mode: known ? 'topup' : 'new',
          existingId: known?.id,
        },
      ]);

      if (known) return;

      const result = await lookupProduct(data);
      setPending(prev =>
        prev.map(p => {
          if (p.barcode !== data) return p;
          if (!result) return { ...p, name: `Item ${data.slice(-4)}`, status: 'unknown' as const };
          // The product may already be stocked under a different barcode (or none).
          const byName = findExisting('', result.name);
          return {
            ...p,
            name: result.name,
            brand: result.brand,
            category: byName?.category ?? result.category,
            location: p.location || byName?.location || 'Pantry',
            imageUrl: result.imageUrl ?? upgradeImageResolution(byName?.image_url),
            status: 'ready' as const,
            mode: byName ? ('topup' as const) : ('new' as const),
            existingId: byName?.id,
          };
        })
      );
    },
    [pending, findExisting, capturingPhoto]
  );

  const setQty = (barcode: string, delta: number) =>
    setPending(prev => prev.map(p => (p.barcode === barcode ? { ...p, qty: Math.max(1, p.qty + delta) } : p)));

  const remove = (barcode: string) => setPending(prev => prev.filter(p => p.barcode !== barcode));

  const commit = () => {
    if (busy || pending.length === 0) return;
    setBusy(true);

    let added = 0;
    let topped = 0;
    for (const p of pending) {
      if (p.mode === 'topup' && p.existingId) {
        restockInventory(p.existingId, p.qty);
        // Backfill the barcode so the next scan matches instantly.
        const existing = inventory.find(i => i.id === p.existingId);
        if (existing && !existing.barcode) editInventoryItem(p.existingId, { barcode: p.barcode });
        topped += 1;
        continue;
      }
      const id = addInventoryItem({
        name: p.name,
        qty: p.qty,
        category: p.category,
        location: p.location || undefined,
        image_url: p.imageUrl,
        barcode: p.barcode,
      });
      logConsumption(id, p.name, p.qty, 'added');
      added += 1;
    }

    setAdds(added + topped);
    setPending([]);
    setBusy(false);

    const parts = [];
    if (added) parts.push(`added ${added}`);
    if (topped) parts.push(`topped up ${topped}`);
    showToast(parts.length ? parts.join(' · ') : 'Nothing to add');
  };

  useEffect(() => {
    if (!capturingPhoto) return;
    // Let the scanner unmount and release the camera before the system camera opens.
    const timer = setTimeout(() => {
      void takeItemPhoto()
        .then(uri => {
          setCapturingPhoto(false);
          if (uri) router.push({ pathname: '/item-form', params: { photoUri: uri } });
        })
        .catch(() => setCapturingPhoto(false));
    }, 80);
    return () => clearTimeout(timer);
  }, [capturingPhoto]);

  if (!permission) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12 }}>
        <Ionicons name="camera-outline" size={40} color={colors.textMuted} />
        <Text style={{ fontSize: theme.type.title, color: colors.text, fontFamily: theme.fonts.medium, textAlign: 'center' }}>
          Camera access needed
        </Text>
        <Text style={{ fontSize: theme.type.label, color: colors.textMuted, textAlign: 'center' }}>
          {scannerSupported
            ? 'openPantry uses the camera to scan product barcodes.'
            : 'Barcode scanning is available in the Android app.'}
        </Text>
        {scannerSupported && (
          <Tappable
            onPress={permission.canAskAgain ? requestPermission : () => Linking.openSettings()}
            accessibilityRole="button"
            accessibilityLabel="Grant camera access"
            style={{ marginTop: 8, backgroundColor: colors.accent, borderRadius: theme.radii.md, minHeight: 48, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: colors.onAccent, fontFamily: theme.fonts.medium, fontSize: theme.type.md }}>
              {permission.canAskAgain ? 'Allow camera' : 'Open settings'}
            </Text>
          </Tappable>
        )}
        <Tappable
          onPress={() => router.replace('/item-form')}
          accessibilityRole="button"
          accessibilityLabel="Enter item details manually"
          style={{ padding: 12 }}
        >
          <Text style={{ color: colors.accent, fontSize: theme.type.label, fontFamily: theme.fonts.medium }}>Enter details manually</Text>
        </Tappable>
        <Tappable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" style={{ padding: 12 }}>
          <Text style={{ color: colors.textMuted, fontSize: theme.type.label }}>Not now</Text>
        </Tappable>
      </View>
    );
  }

  const stillLooking = pending.some(p => p.status === 'looking-up');
  const canCommit = pending.length > 0 && !busy && !stillLooking;

  return (
    <BottomSheetModalProvider>
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ flex: 1 }}>
        {!capturingPhoto && (
          <ScannerView
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            barcodeTypes={BARCODE_TYPES}
            torch={torch}
            onBarcodeScanned={handleScan}
          />
        )}
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <View pointerEvents="box-none" style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Tappable
              onPress={() => router.back()}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close scanner"
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.45)' }}
            >
              <Ionicons name="close" size={22} color="#fff" />
            </Tappable>
            <View style={{ flex: 1 }} />
            <Tappable
              onPress={() => setTorch(t => !t)}
              accessibilityRole="button"
              accessibilityState={{ selected: torch }}
              accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: torch ? colors.accent : 'rgba(0,0,0,0.45)' }}
            >
              <Ionicons name={torch ? 'flashlight' : 'flashlight-outline'} size={18} color="#fff" />
            </Tappable>
            <Tappable
              onPress={() => setCapturingPhoto(true)}
              disabled={capturingPhoto}
              accessibilityRole="button"
              accessibilityLabel="Take a photo of the item"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 12, borderRadius: 20, backgroundColor: colors.accent, opacity: capturingPhoto ? 0.5 : 1 }}
            >
              <Ionicons name="camera-outline" size={18} color="#fff" />
              <Text style={{ color: '#fff', fontSize: theme.type.caption, fontFamily: theme.fonts.medium }}>Photo</Text>
            </Tappable>
          </View>

          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
            <View style={{ width: 260, height: 170, borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', borderRadius: theme.radii.lg }} />
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: theme.type.label, marginTop: 14 }}>
              Point at a barcode
            </Text>
          </View>
        </View>
      </View>

      <View style={{ backgroundColor: colors.background, borderTopLeftRadius: theme.radii.xl, borderTopRightRadius: theme.radii.xl, marginTop: -theme.radii.xl, paddingBottom: insets.bottom + 12, maxHeight: '58%' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
          <Text style={{ flex: 1, fontSize: theme.type.title, color: colors.text, fontFamily: theme.fonts.medium }}>Scanned</Text>
        </View>

        {pending.length === 0 ? (
          <View style={{ paddingHorizontal: 20, paddingVertical: 18, gap: 10 }}>
            <Text style={{ fontSize: theme.type.label, color: colors.textMuted }}>
              {adds > 0 ? `${adds} saved. Keep scanning.` : 'Scan a barcode or take a photo. You can fill in details later.'}
            </Text>
            <Tappable
              onPress={() => router.push('/item-form')}
              accessibilityRole="button"
              accessibilityLabel="Enter an item manually"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 4 }}
            >
              <Ionicons name="create-outline" size={15} color={colors.accent} />
              <Text style={{ fontSize: theme.type.caption, color: colors.accent, fontFamily: theme.fonts.medium }}>Enter manually</Text>
            </Tappable>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 4 }}>
            {pending.map(p => (
              <View key={p.barcode} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                {p.imageUrl ? (
                  <ProductImage uri={thumbnailImageResolution(p.imageUrl) ?? p.imageUrl} style={{ width: 40, height: 40, borderRadius: theme.radii.sm, backgroundColor: colors.surfaceSunken }} />
                ) : (
                  <View style={{ width: 40, height: 40, borderRadius: theme.radii.sm, backgroundColor: colors.surfaceSunken, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="barcode-outline" size={20} color={colors.textMuted} />
                  </View>
                )}

                <View style={{ flex: 1 }}>
                  {editing === p.barcode ? (
                    <TextInput
                      value={draftName}
                      onChangeText={setDraftName}
                      autoFocus
                      autoCorrect={false}
                      returnKeyType="done"
                      onSubmitEditing={() => {
                        const name = draftName.trim();
                        if (name) {
                          setPending(prev => prev.map(q => (q.barcode === p.barcode ? { ...q, name, status: 'ready' } : q)));
                        }
                        setEditing(null);
                      }}
                      onBlur={() => setEditing(null)}
                      placeholder="Name this item"
                      placeholderTextColor={colors.textFaint}
                      style={{ backgroundColor: colors.surfaceMuted, borderRadius: theme.radii.sm, paddingHorizontal: 10, height: 34, fontSize: theme.type.body, color: colors.text }}
                    />
                  ) : (
                    <Tappable
                      onPress={() => {
                        if (p.status === 'looking-up') return;
                        setDraftName(p.name);
                        setEditing(p.barcode);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Rename ${p.name || 'this item'}`}
                    >
                      <Text style={{ fontSize: theme.type.body, color: colors.text, fontFamily: theme.fonts.medium }} numberOfLines={1}>
                        {p.status === 'looking-up' ? 'Looking up…' : p.name}
                      </Text>
                    </Tappable>
                  )}
                  <Text style={{ fontSize: theme.type.caption, color: p.status === 'unknown' ? colors.warning : colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                    {p.mode === 'topup' ? 'In pantry · tops up' : p.status === 'unknown' ? 'Not found — tap the name to set one' : p.category}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Tappable onPress={() => setQty(p.barcode, -1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Decrease ${p.name}`} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.chipBg, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="remove" size={14} color={colors.text} />
                  </Tappable>
                  <Text style={{ minWidth: 18, textAlign: 'center', color: colors.text, fontFamily: theme.fonts.monoMedium, fontSize: theme.type.label }}>{p.qty}</Text>
                  <Tappable onPress={() => setQty(p.barcode, 1)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Increase ${p.name}`} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="add" size={14} color={colors.accent} />
                  </Tappable>
                  <Tappable onPress={() => remove(p.barcode)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${p.name}`} style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="close" size={16} color={colors.textMuted} />
                  </Tappable>
                </View>
              </View>
            ))}
          </ScrollView>
        )}

        <Tappable
          onPress={commit}
          disabled={!canCommit}
          haptic
          hapticStyle="confirm"
          accessibilityRole="button"
          accessibilityLabel={`Add ${pending.length} items to inventory`}
          style={{ marginHorizontal: 20, marginTop: 8, backgroundColor: colors.accent, borderRadius: theme.radii.md, minHeight: 52, alignItems: 'center', justifyContent: 'center', opacity: canCommit ? 1 : 0.5 }}
        >
          <Text style={{ color: colors.onAccent, fontSize: theme.type.body, fontFamily: theme.fonts.medium }}>
            {pending.length === 0
              ? 'Add to pantry'
              : stillLooking
                ? 'Looking up…'
                : pending.length === 1
                  ? 'Add to pantry'
                  : `Add ${pending.length} items`}
          </Text>
        </Tappable>
      </View>

    </View>
    </BottomSheetModalProvider>
  );
}
