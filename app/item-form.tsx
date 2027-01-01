import React, { useEffect, useMemo, useState, useRef } from 'react';
import { upgradeImageResolution } from '@/lib/productImage';
import {
  Animated,
  Easing,
  View,
  TextInput,
  ScrollView,
  Modal,
  KeyboardAvoidingView,
  Platform,
  FlatList,
  Image,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ProductImage } from '../components/ProductImage';
import { pickItemPhotoFromLibrary, takeItemPhoto } from '../lib/itemPhoto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeSheet } from '../components/NativeSheet';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { DEFAULT_HOUSE_OPTIONS, HouseOption, HouseOptionType, useOpenPantryStore } from '../store/useOpenPantryStore';
import { Tappable } from '../components/ui/tappable';
import { Text } from '../components/ui/text';
import { AnimatedNumber } from '../components/animated-number';
import { theme } from '@/constants/theme';
import { uploadItemImage } from '../lib/upload';
import { useColors } from '@/lib/appearance';
import { categoryImage } from '@/constants/categoryImages';
import { RECENT_ACTIVITY_DISPLAY_LIMIT } from '@/constants/config';
import { showMenu } from '@/lib/overlay';
import { categorize, predictLocation } from '@/lib/categorize';
import { StockSparkline } from '@/components/StockSparkline';
import { useOnline } from '@/lib/netStatus';
import { tapHaptic } from '@/lib/haptics';
import { buildStockSeries, usageLabel } from '@/lib/stockHistory';

export default function ItemFormScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const online = useOnline();
  const { itemId, photoUri } = useLocalSearchParams<{ itemId?: string; photoUri?: string }>();
  const { inventory, consumptionLogs, addInventoryItem, editInventoryItem, deleteInventoryItem,
          addToShoppingList, logConsumption, houseOptions, addHouseOption, shoppingList, house } = useOpenPantryStore();

  const existing = itemId ? inventory.find(i => i.id === itemId) : null;
  const isEdit = !!existing;

  // Name of the member who made a given activity entry (null on legacy rows).
  const memberName = (userId?: string | null) =>
    userId ? house?.members.find(m => m.id === userId)?.name ?? null : null;

  const [name, setName] = useState(existing?.name ?? '');
  const [qty, setQty] = useState(existing ? String(existing.qty) : '1');
  const [category, setCategory] = useState(existing?.category ?? '');
  const [location, setLocation] = useState(existing?.location ?? '');
  const [imageUri, setImageUri] = useState<string | null>(
    existing?.image_url ? upgradeImageResolution(existing.image_url) ?? null : photoUri ?? null
  );
  const [imageDirty, setImageDirty] = useState(!existing && !!photoUri);
  const [nameError, setNameError] = useState<string | null>(null);

  const isDirty = imageDirty || (isEdit
    ? name.trim() !== (existing?.name ?? '') ||
      (parseInt(qty, 10) || 0) !== (existing?.qty ?? 0) ||
      category !== (existing?.category ?? '') ||
      location !== (existing?.location ?? '')
    : name.trim().length > 0);

  const isInShoppingList = isEdit && shoppingList.some(s => s.inventory_id === existing?.id);

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const [toastMsg, setToastMsg] = useState('');

  /**
   * `dismiss` is false when editing: saving an item you are looking at should
   * confirm in place, not throw you back to the list you came from.
   */
  const showToast = (msg: string, dismiss = true) => {
    setToastMsg(msg);
    Animated.sequence([
      Animated.timing(toastOpacity, { toValue: 1, duration: 150, useNativeDriver: true }),
      Animated.delay(900),
      Animated.timing(toastOpacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => { if (dismiss) router.dismiss(); });
  };

  const [photoOpen, setPhotoOpen] = useState(false);
  /** Dismissed the stock suggestion for this visit — it must not keep popping back. */
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  /** Category/location stay folded away while adding — edit details later. */
  const [showDetails, setShowDetails] = useState(isEdit);
  /** True once the person chose a category/location themselves. */
  const [categoryTouched, setCategoryTouched] = useState(isEdit);
  const [locationTouched, setLocationTouched] = useState(isEdit);
  const [categoryGuess, setCategoryGuess] = useState('');
  /** Inline add-new chips for category and location. */
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [addingLocation, setAddingLocation] = useState(false);
  const [newLocation, setNewLocation] = useState('');

  const confirmNewCategory = () => {
    const value = newCategory.trim();
    setNewCategory('');
    setAddingCategory(false);
    if (!value) return;
    const option = addHouseOption('category', value, 'pricetag-outline');
    if (option) { setCategory(option.name); setCategoryTouched(true); }
  };

  const confirmNewLocation = () => {
    const value = newLocation.trim();
    setNewLocation('');
    setAddingLocation(false);
    if (!value) return;
    const option = addHouseOption('location', value, 'location-outline');
    if (option) { setLocation(option.name); setLocationTouched(true); }
  };
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [zeroQtySheet, setZeroQtySheet] = useState(false);
  const [pendingZeroQty, setPendingZeroQty] = useState<{
    itemId: string; itemName: string; prevQty: number;
  } | null>(null);

  const availableOptions = useMemo<HouseOption[]>(() => {
    if (houseOptions.length > 0) return houseOptions;
    return DEFAULT_HOUSE_OPTIONS.map((option, index) => ({ ...option, id: `default-${index}`, house_id: '' }));
  }, [houseOptions]);

  const categoryOptions = availableOptions.filter(option => option.type === 'category');
  const locationOptions = availableOptions.filter(option => option.type === 'location');
  const categoryArt = categoryImage(category);

  const applyPhoto = (uri: string | null) => {
    if (!uri) return;
    setImageUri(uri);
    setImageDirty(true);
    setPhotoOpen(false);
  };

  const takePhoto = async () => applyPhoto(await takeItemPhoto());
  const pickFromLibrary = async () => applyPhoto(await pickItemPhotoFromLibrary());

  const choosePhoto = () => {
    showMenu({
      title: imageUri ? 'Change photo' : 'Add photo',
      options: [
        { label: 'Take photo', onPress: () => { void takePhoto(); } },
        { label: 'Choose from gallery', onPress: () => { void pickFromLibrary(); } },
        ...(imageUri ? [{ label: 'Remove photo', destructive: true, onPress: () => { setImageUri(null); setImageDirty(true); setPhotoOpen(false); } }] : []),
      ],
    });
  };

  const nextUntitledName = () => {
    const taken = new Set(inventory.map(i => i.name.trim().toLowerCase()));
    if (!taken.has('new item')) return 'New item';
    let n = 2;
    while (taken.has(`new item ${n}`)) n += 1;
    return `New item ${n}`;
  };

  // Upload a freshly-picked photo and persist its public URL. On failure we keep
  // the existing value (or none) — a device-local file:// URI must never be stored,
  // it can't load on another device or after a cache clear.
  const commitImage = (id: string) => {
    if (!imageDirty || !imageUri || imageUri.startsWith('http')) return;
    if (!house?.id) {
      console.warn('[upload] no house loaded; skipping image upload');
      return;
    }
    uploadItemImage(imageUri, house.id, id).then(url => {
      if (url) editInventoryItem(id, { image_url: url });
      else console.warn('[upload] item image not saved for', id);
    });
  };

  const handleSave = () => {
    let trimmedName = name.trim();
    if (!trimmedName) {
      if (isEdit || !imageUri) {
        setNameError('Enter an item name.');
        return;
      }
      trimmedName = nextUntitledName();
    }
    setNameError(null);

    const duplicate = inventory.find(
      i => i.name.toLowerCase() === trimmedName.toLowerCase() && i.id !== existing?.id
    );
    if (duplicate) {
      setNameError(`"${trimmedName}" is already in your inventory.`);
      return;
    }

    const parsedQty = Math.max(0, parseInt(qty, 10) || 0);

    if (isEdit && existing) {
      const prevQty = existing.qty;
      editInventoryItem(existing.id, {
        name: trimmedName,
        qty: parsedQty,
        category: category || 'Other',
        location: location.trim() || undefined,
      });
      commitImage(existing.id);

      // Stay on the page, so the form must now agree with what was stored —
      // otherwise Save stays enabled on values that are already saved.
      setName(trimmedName);
      setQty(String(parsedQty));
      setCategory(category || 'Other');
      setImageDirty(false);

      if (prevQty > 0 && parsedQty === 0) {
        setPendingZeroQty({ itemId: existing.id, itemName: trimmedName, prevQty });
        setZeroQtySheet(true);
      } else {
        if (parsedQty < prevQty) {
          logConsumption(existing.id, trimmedName, prevQty - parsedQty, 'used');
        } else if (parsedQty > prevQty) {
          logConsumption(existing.id, trimmedName, parsedQty - prevQty, 'restocked');
        }
        showToast(online === false
          ? 'Saved on this phone — syncs when back online'
          : 'Changes saved', false);
      }
    } else {
      const newId = addInventoryItem({
        name: trimmedName,
        qty: parsedQty,
        category: category || 'Other',
        location: location.trim() || undefined,
      });
      commitImage(newId);
      if (parsedQty > 0) logConsumption(newId, trimmedName, parsedQty, 'added');
      showToast('Item added');
    }
  };

  const handleZeroQtyNotNow = () => {
    if (pendingZeroQty) logConsumption(pendingZeroQty.itemId, pendingZeroQty.itemName, pendingZeroQty.prevQty);
    setZeroQtySheet(false);
    router.dismiss();
  };

  const handleZeroQtyAddToList = () => {
    if (pendingZeroQty) {
      logConsumption(pendingZeroQty.itemId, pendingZeroQty.itemName, pendingZeroQty.prevQty);
      addToShoppingList(pendingZeroQty.itemName, pendingZeroQty.itemId);
    }
    setZeroQtySheet(false);
    router.dismiss();
  };

  const handleDelete = () => {
    if (!existing) return;
    setDeleteConfirm(true);
  };

  const revertChanges = () => {
    setName(existing?.name ?? '');
    setQty(String(existing?.qty ?? ''));
    setCategory(existing?.category ?? '');
    setLocation(existing?.location ?? '');
  };

  const confirmDelete = () => {
    if (!existing) return;
    setDeleteConfirm(false);
    deleteInventoryItem(existing.id);
    router.dismiss();
  };

  const canSave = isEdit ? isDirty : (!!name.trim() || !!imageUri);

  return (
    <BottomSheetModalProvider>
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {/* Header */}
      <View style={{ paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 16, gap: 8 }}>
          <Tappable
            onPress={() => router.dismiss()}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Tappable>
          <Text style={{ flex: 1, fontSize: theme.type.xl, color: colors.text, fontFamily: theme.fonts.display }}>
            {isEdit ? existing!.name : 'Add new item'}
          </Text>
          {isEdit && (
            <Tappable onPress={handleDelete} hitSlop={12} accessibilityRole="button" accessibilityLabel="Delete item" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="trash-outline" size={22} color={colors.danger} />
            </Tappable>
          )}
        </View>
      </View>

      <ScrollView style={{ flex: 1, paddingHorizontal: 24 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 16 }}>
        {/* Photo — tap to expand and change. The stock suggestion floats over it
            so changing the quantity never reflows the form. */}
        <View style={{ marginTop: 8, marginBottom: 20 }}>
          <Tappable
            onPress={choosePhoto}
            onLongPress={() => setPhotoOpen(true)}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityLabel={imageUri ? 'Change the photo' : 'Add a photo'}
            accessibilityHint="Tap to take or pick a photo; long press to view"
          >
            {imageUri ? (
              <ProductImage
                uri={imageUri}
                style={{ width: '100%', aspectRatio: 1, borderRadius: theme.radii.lg, backgroundColor: colors.surfaceSunken }}
              />
            ) : categoryArt ? (
              <View style={{ width: '100%', aspectRatio: 1, borderRadius: theme.radii.lg, backgroundColor: colors.surfaceSunken, alignItems: 'center', justifyContent: 'center' }}>
                <Image source={categoryArt} resizeMode="contain" style={{ width: '68%', height: '68%' }} />
              </View>
            ) : (
              <View style={{ width: '100%', aspectRatio: 1, borderRadius: theme.radii.lg, backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                <Ionicons name="image-outline" size={28} color={colors.textMuted} />
                <Text style={{ fontSize: theme.type.sm, color: colors.textMuted }}>Add photo</Text>
              </View>
            )}
          </Tappable>

          {isEdit && (
            <StockSuggestion
              visible={!suggestionDismissed && (parseInt(qty, 10) || 0) <= 1}
              out={!parseInt(qty, 10)}
              itemName={existing!.name}
              isInList={isInShoppingList}
              onAdd={() => { addToShoppingList(existing!.name, existing!.id); router.dismiss(); }}
              onDismiss={() => setSuggestionDismissed(true)}
            />
          )}
        </View>

        {/* Item name */}
        <Field label="Item name">
          <TextInput
            style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: nameError ? colors.danger : colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 48, fontSize: theme.type.label, color: colors.text, fontFamily: theme.fonts.regular }}
            placeholder={imageUri ? 'Name it now or later' : '"Atta" or "Rice"'}
            placeholderTextColor={colors.textFaint}
            value={name}
            onChangeText={v => {
              setName(v);
              setNameError(null);
              if (categoryTouched) return;
              const guess = categorize({ name: v });
              setCategoryGuess(guess === 'Other' ? '' : guess);
              if (guess !== 'Other') {
                setCategory(guess);
                if (!locationTouched) {
                  const where = predictLocation(guess);
                  if (where) setLocation(where);
                }
              }
            }}
            autoFocus={!isEdit}
            autoCorrect={false}
            accessibilityLabel="Item name"
          />
          {nameError ? (
            <Text style={{ color: colors.danger, fontSize: theme.type.sm, marginTop: 6 }}>{nameError}</Text>
          ) : null}
        </Field>

        {/* Quantity */}
        <View style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.lg, padding: 20, marginBottom: 16 }}>
          <Text style={{ fontSize: theme.type.caption, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1.5, marginBottom: 16 }}>Quantity</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Tappable
              onPress={() => setQty(String(Math.max(0, (parseInt(qty, 10) || 0) - 1)))}
              disabled={(parseInt(qty, 10) || 0) === 0}
              accessibilityRole="button"
              accessibilityLabel="Decrease quantity"
              style={{ width: 56, height: 56, borderRadius: theme.radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: (parseInt(qty, 10) || 0) === 0 ? 0.5 : 1 }}
            >
              <Ionicons name="remove" size={22} color={colors.text} />
            </Tappable>
            <AnimatedNumber value={parseInt(qty, 10) || 0} style={{ fontSize: theme.type.display, color: colors.text, fontFamily: theme.fonts.monoMedium }} />
            <Tappable
              onPress={() => setQty(String((parseInt(qty, 10) || 0) + 1))}
              accessibilityRole="button"
              accessibilityLabel="Increase quantity"
              style={{ width: 56, height: 56, borderRadius: theme.radii.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="add" size={22} color={colors.surface} />
            </Tappable>
          </View>
        </View>

        {!isEdit && (
          <Tappable
            onPress={() => setShowDetails(v => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: showDetails }}
            accessibilityLabel={showDetails ? 'Hide category and location' : 'Show category and location'}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 16,
              paddingVertical: 14,
              marginBottom: 16,
              borderRadius: theme.radii.lg,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surfaceMuted,
            }}
          >
            <Ionicons name="options-outline" size={18} color={colors.textMuted} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: theme.type.label, color: colors.text, fontFamily: theme.fonts.medium }}>More details</Text>
              <Text style={{ fontSize: theme.type.caption, color: colors.textMuted }}>Category and location — optional, edit later</Text>
            </View>
            <Ionicons name={showDetails ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
          </Tappable>
        )}

        {(isEdit || showDetails) && (
        <>
        {/* Category — chips, with an inline add for a custom one */}
        <Field label="Category">
          {categoryGuess && !categoryTouched ? (
            <Text style={{ fontSize: theme.type.caption, color: colors.textMuted, marginBottom: 8 }}>
              Guessed from the name — tap a chip to change
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {categoryOptions.map(option => {
              const on = category === option.name;
              return (
                <Tappable
                  key={option.id}
                  onPress={() => { setCategory(option.name); setCategoryTouched(true); }}
                  haptic
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Category ${option.name}`}
                  style={{
                    minHeight: 38,
                    paddingHorizontal: 13,
                    borderRadius: theme.radii.pill,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: theme.type.caption, color: on ? colors.accent : colors.text, fontFamily: theme.fonts.medium }}>
                    {option.name}
                  </Text>
                </Tappable>
              );
            })}
            {addingCategory ? (
              <TextInput
                value={newCategory}
                onChangeText={setNewCategory}
                autoFocus
                autoCorrect={false}
                autoCapitalize="words"
                placeholder="New category…"
                placeholderTextColor={colors.textFaint}
                returnKeyType="done"
                onSubmitEditing={confirmNewCategory}
                onBlur={confirmNewCategory}
                accessibilityLabel="New category name"
                style={{
                  minWidth: 140,
                  height: 38,
                  paddingHorizontal: 12,
                  borderRadius: theme.radii.pill,
                  borderWidth: 1,
                  borderColor: colors.accent,
                  backgroundColor: colors.surface,
                  color: colors.text,
                  fontSize: theme.type.caption,
                }}
              />
            ) : (
              <Tappable
                onPress={() => setAddingCategory(true)}
                accessibilityRole="button"
                accessibilityLabel="Add a custom category"
                style={{
                  minHeight: 38,
                  paddingHorizontal: 13,
                  borderRadius: theme.radii.pill,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: theme.type.caption, color: colors.textMuted, fontFamily: theme.fonts.medium }}>
                  + New
                </Text>
              </Tappable>
            )}
          </View>
        </Field>

        {/* Location — chips, with an inline add for a custom spot */}
        <Field label="Location">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {locationOptions.map(option => {
              const on = location === option.name;
              return (
                <Tappable
                  key={option.id}
                  onPress={() => { setLocation(option.name); setLocationTouched(true); }}
                  haptic
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`Location ${option.name}`}
                  style={{
                    minHeight: 38,
                    paddingHorizontal: 13,
                    borderRadius: theme.radii.pill,
                    borderWidth: 1,
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentSoft : colors.surface,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: theme.type.caption, color: on ? colors.accent : colors.text, fontFamily: theme.fonts.medium }}>
                    {option.name}
                  </Text>
                </Tappable>
              );
            })}
            {addingLocation ? (
              <TextInput
                value={newLocation}
                onChangeText={setNewLocation}
                autoFocus
                autoCorrect={false}
                autoCapitalize="words"
                placeholder="e.g. Balcony shelf…"
                placeholderTextColor={colors.textFaint}
                returnKeyType="done"
                onSubmitEditing={confirmNewLocation}
                onBlur={confirmNewLocation}
                accessibilityLabel="New location name"
                style={{
                  minWidth: 140,
                  height: 38,
                  paddingHorizontal: 12,
                  borderRadius: theme.radii.pill,
                  borderWidth: 1,
                  borderColor: colors.accent,
                  backgroundColor: colors.surface,
                  color: colors.text,
                  fontSize: theme.type.caption,
                }}
              />
            ) : (
              <Tappable
                onPress={() => setAddingLocation(true)}
                accessibilityRole="button"
                accessibilityLabel="Add a custom location"
                style={{
                  minHeight: 38,
                  paddingHorizontal: 13,
                  borderRadius: theme.radii.pill,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: theme.type.caption, color: colors.textMuted, fontFamily: theme.fonts.medium }}>
                  + New
                </Text>
              </Tappable>
            )}
          </View>
        </Field>

        {/* Stock over time, from the log — explains the restock suggestion */}
        {isEdit && (() => {
          const itemLogs = consumptionLogs.filter(l => l.inventory_id === existing!.id);
          const series = buildStockSeries(parseInt(qty, 10) || 0, itemLogs);
          if (series.length < 2) return null;
          return <StockSparkline series={series} usage={usageLabel(itemLogs)} />;
        })()}

        {/* Recent Activity */}
        {isEdit && (() => {
          const logs = consumptionLogs
            .filter(l => l.inventory_id === existing!.id)
            .sort((a, b) => new Date(b.consumed_at).getTime() - new Date(a.consumed_at).getTime())
            .slice(0, RECENT_ACTIVITY_DISPLAY_LIMIT);
          if (logs.length === 0) return null;
          return (
            <View style={{ marginTop: 8, borderRadius: theme.radii.lg, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
              <View style={{ backgroundColor: colors.surfaceSunken, paddingHorizontal: 16, justifyContent: 'center', height: 36 }}>
                <Text style={{ fontSize: theme.type.caption, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 1.5 }}>Recent Activity</Text>
              </View>
              {logs.map((log, i) => {
                const action = log.action ?? 'used';
                const dotColor = action === 'added' ? colors.info : action === 'restocked' ? colors.success : colors.primary;
                const label = action === 'counted'
                  ? `Counted ${log.result_qty ?? log.qty} ${log.result_qty === 1 || log.qty === 1 ? 'unit' : 'units'}`
                  : action === 'added' ? `Added ${log.qty} unit${log.qty !== 1 ? 's' : ''}` :
                  action === 'restocked' ? `Restocked ${log.qty} unit${log.qty !== 1 ? 's' : ''}` :
                    `Used ${log.qty} unit${log.qty !== 1 ? 's' : ''}`;
                return (
                  <View key={log.id} style={{ backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', height: 56, borderBottomWidth: i < logs.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
                    <View style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
                      <View style={{ width: 8, height: 8, borderRadius: theme.radii.pill, backgroundColor: dotColor }} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: theme.type.label, color: colors.primary, fontWeight: '500' }}>{label}</Text>
                      <Text style={{ fontSize: theme.type.caption, color: colors.textMuted }} numberOfLines={1}>
                        {[memberName(log.user_id), formatActivityDate(log.consumed_at)].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                  </View>
                );
              })}
              <View style={{ backgroundColor: colors.surfaceSunken, paddingHorizontal: 16, justifyContent: 'center', height: 32 }}>
                <Text style={{ fontSize: theme.type.caption, color: colors.textMuted }}>
                  Showing the last {logs.length} action{logs.length !== 1 ? 's' : ''}
                </Text>
              </View>
            </View>
          );
        })()}
        </>
        )}

      </ScrollView>

      {/* Sticky footer — Save (left) + Revert changes (right) */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 24, paddingBottom: insets.bottom + 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.surfaceSunken, gap: 10 }}>
        <Tappable
          onPress={handleSave}
          disabled={!canSave}
          haptic
          hapticStyle="confirm"
          style={{
            flex: 1,
            backgroundColor: canSave ? colors.accent : colors.border,
            borderRadius: theme.radii.md,
            paddingVertical: 14,
            alignItems: 'center',
            opacity: canSave ? 1 : 0.5,
          }}
        >
          <Text style={{ color: canSave ? colors.surface : colors.textFaint, fontWeight: '600', fontSize: theme.type.md }}>
            {isEdit ? 'Save' : 'Add item'}
          </Text>
        </Tappable>
        {isEdit && (
          <Tappable
            onPress={revertChanges}
            disabled={!isDirty}
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: theme.radii.md,
              paddingVertical: 14,
              alignItems: 'center',
              opacity: isDirty ? 1 : 0.5,
            }}
          >
            <Text style={{ color: colors.text, fontWeight: '500', fontSize: theme.type.md }}>Revert changes</Text>
          </Tappable>
        )}
      </View>

      {/* Category bottom sheet */}
      {/* Photo expanded view */}
      <NativeSheet visible={photoOpen} onClose={() => setPhotoOpen(false)}>
        <View style={{ paddingHorizontal: 24, paddingTop: 4, paddingBottom: 24, alignItems: 'center' }}>
          <View style={{ width: '100%', aspectRatio: 1, borderRadius: theme.radii.lg, backgroundColor: colors.surfaceSunken, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {imageUri ? (
              <ProductImage uri={imageUri} style={{ width: '100%', height: '100%' }} />
            ) : categoryArt ? (
              <Image source={categoryArt} resizeMode="contain" style={{ width: '68%', height: '68%' }} />
            ) : (
              <Ionicons name="image-outline" size={40} color={colors.textMuted} />
            )}
          </View>
          <Tappable
            onPress={() => { setPhotoOpen(false); void takePhoto(); }}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            style={{ marginTop: 20, backgroundColor: colors.accent, borderRadius: theme.radii.md, minHeight: 48, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, alignSelf: 'stretch' }}
          >
            <Ionicons name="camera-outline" size={18} color={colors.onAccent} />
            <Text style={{ color: colors.onAccent, fontSize: theme.type.md, fontFamily: theme.fonts.medium }}>Take photo</Text>
          </Tappable>
          <Tappable
            onPress={() => { setPhotoOpen(false); void pickFromLibrary(); }}
            accessibilityRole="button"
            accessibilityLabel="Choose from gallery"
            style={{ marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, minHeight: 48, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, alignSelf: 'stretch' }}
          >
            <Ionicons name="images-outline" size={18} color={colors.text} />
            <Text style={{ color: colors.text, fontSize: theme.type.md, fontFamily: theme.fonts.medium }}>Choose from gallery</Text>
          </Tappable>
          {imageUri && (
            <Tappable
              onPress={() => { setImageUri(null); setImageDirty(true); setPhotoOpen(false); }}
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              style={{ marginTop: 8, paddingVertical: 12, paddingHorizontal: 16 }}
            >
              <Text style={{ color: colors.textMuted, fontSize: theme.type.label, fontFamily: theme.fonts.medium }}>Remove photo</Text>
            </Tappable>
          )}
        </View>
      </NativeSheet>

      {/* Zero-qty shopping list sheet */}
      <NativeSheet visible={zeroQtySheet} onClose={handleZeroQtyNotNow}>
        <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }}>
          <Text style={{ fontSize: theme.type.title, fontWeight: '600', color: colors.text }}>Item finished!</Text>
          <Text style={{ fontSize: theme.type.label, color: colors.textMuted, marginTop: 4 }}>Add {pendingZeroQty?.itemName} to your shopping list?</Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            <Tappable onPress={handleZeroQtyAddToList} style={{ backgroundColor: colors.accent, borderRadius: theme.radii.md, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: colors.surface, fontWeight: '600' }}>Add to shopping list</Text>
            </Tappable>
            <Tappable onPress={handleZeroQtyNotNow} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingVertical: 14, alignItems: 'center' }}>
              <Text style={{ color: colors.text }}>Not now</Text>
            </Tappable>
          </View>
        </View>
      </NativeSheet>

      {/* Delete confirmation */}
      <Modal visible={deleteConfirm} transparent animationType="fade" onRequestClose={() => setDeleteConfirm(false)}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Tappable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.25)' }} onPress={() => setDeleteConfirm(false)} />
          <Tappable style={{ backgroundColor: colors.surface, borderRadius: theme.radii.lg, marginHorizontal: 32, padding: 24, width: 288 }} onPress={() => {}}>
            <Text style={{ fontSize: theme.type.body, fontWeight: '600', color: colors.text, marginBottom: 8 }}>Delete "{existing?.name}"?</Text>
            <Text style={{ fontSize: theme.type.label, color: colors.textMuted, marginBottom: 24 }}>This will also remove it from your shopping list.</Text>
            <View style={{ gap: 12 }}>
              <Tappable onPress={confirmDelete} style={{ backgroundColor: colors.danger, borderRadius: theme.radii.md, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: colors.surface, fontWeight: '500' }}>Delete</Text>
              </Tappable>
              <Tappable onPress={() => setDeleteConfirm(false)} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingVertical: 12, alignItems: 'center' }}>
                <Text style={{ color: colors.text }}>Cancel</Text>
              </Tappable>
            </View>
          </Tappable>
        </View>
      </Modal>

      {/* Toast */}
      <Animated.View pointerEvents="none" style={{ opacity: toastOpacity, position: 'absolute', bottom: 112, left: 24, right: 24, alignItems: 'center' }}>
        <View style={{ backgroundColor: colors.primary, borderRadius: theme.radii.md, paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="checkmark-circle" size={16} color={colors.successBright} />
          <Text style={{ color: colors.surface, fontSize: theme.type.label, fontWeight: '500' }}>{toastMsg}</Text>
        </View>
      </Animated.View>
    </KeyboardAvoidingView>
    </BottomSheetModalProvider>
  );
}

function formatActivityDate(iso: string): string {
  const date = new Date(iso);
  const now = Date.now();
  const diff = now - date.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={{ fontSize: theme.type.label, fontWeight: '600', color: colors.text, marginBottom: 8 }}>{label}</Text>
      {children}
    </View>
  );
}

/**
 * Restock nudge that floats over the bottom of the photo. It is an overlay, not
 * a row in the form: appearing and disappearing must never move the fields, and
 * it is deliberately shorter than the image so the photo stays readable.
 */
function StockSuggestion({
  visible,
  out,
  itemName,
  isInList,
  onAdd,
  onDismiss,
}: {
  visible: boolean;
  out: boolean;
  itemName: string;
  isInList: boolean;
  onAdd: () => void;
  onDismiss: () => void;
}) {
  const colors = useColors();
  /** Drives mount, dismiss and the cross-fade between low and out. */
  const enter = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const [mounted, setMounted] = useState(visible);
  const mountedRef = useRef(visible);
  const previousOut = useRef(out);

  useEffect(() => {
    mountedRef.current = mounted;
  }, [mounted]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(enter, {
        toValue: 1,
        duration: 200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    if (!mountedRef.current) return;
    // Keep it on screen through the exit, then unmount.
    Animated.timing(enter, {
      toValue: 0,
      duration: 150,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [visible, enter]);

  // Crossing between low and out is a change of state, not a new alert: dip and
  // come back rather than swapping the copy in place.
  useEffect(() => {
    if (previousOut.current === out) return;
    previousOut.current = out;
    enter.setValue(0.55);
    Animated.timing(enter, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [out, enter]);

  if (!mounted) return null;

  const tone = out ? colors.danger : colors.warning;
  const toneBg = out ? colors.dangerBg : colors.warningBg;
  const toneBorder = out ? colors.dangerBorder : colors.warningBorder;
  const toneText = out ? colors.dangerText : colors.warningText;

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingLeft: 12,
        paddingRight: 4,
        paddingVertical: 9,
        borderRadius: theme.radii.md,
        backgroundColor: toneBg,
        borderWidth: 1,
        borderColor: toneBorder,
        opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
      }}
    >
      <Ionicons name="alert-circle" size={18} color={tone} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: theme.type.sm, fontWeight: '600', color: toneText }}>
          {out ? 'Out of stock' : 'Running low'}
        </Text>
        <Text numberOfLines={1} style={{ fontSize: theme.type.caption, color: toneText }}>
          {out ? `All ${itemName} used` : 'Only 1 left'}
        </Text>
      </View>

      {isInList ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8 }}>
          <Ionicons name="checkmark-circle" size={15} color={colors.success} />
          <Text style={{ fontSize: theme.type.caption, fontWeight: '600', color: colors.success }}>On list</Text>
        </View>
      ) : (
        <Tappable
          onPress={onAdd}
          haptic
          accessibilityRole="button"
          accessibilityLabel={`Add ${itemName} to shopping list`}
          style={{ height: 32, paddingHorizontal: 12, borderRadius: theme.radii.sm, backgroundColor: tone, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontSize: theme.type.caption, fontWeight: '600', color: colors.onAccent }}>Add to list</Text>
        </Tappable>
      )}

      <Tappable
        onPress={onDismiss}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Dismiss suggestion"
        style={{ width: 30, height: 32, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name="close" size={15} color={toneText} />
      </Tappable>
    </Animated.View>
  );
}
