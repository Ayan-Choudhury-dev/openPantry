import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
  Animated,
  Easing,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOpenPantryStore, flushLocalSave } from '../store/useOpenPantryStore';
import { Tappable } from '../components/ui/tappable';
import { Text } from '../components/ui/text';
import { theme } from '@/constants/theme';
import { useColors } from '@/lib/appearance';
import { showDialog } from '@/lib/overlay';
import { normalizeAddress, saveServerConfig } from '@/lib/serverConfig';
import { initPocketBase, loginPocketBase, pocketBaseToken, probePocketBase } from '@/lib/pocketbase';
import { redeemPairingCode } from '@/lib/sync';

type Step = 'welcome' | 'name' | 'household' | 'pantry' | 'staples' | 'join';

const STAPLES: { name: string; category: string; location: string }[] = [
  { name: 'Milk',      category: 'Dairy',      location: 'Fridge' },
  { name: 'Eggs',      category: 'Dairy',      location: 'Fridge' },
  { name: 'Butter',    category: 'Dairy',      location: 'Fridge' },
  { name: 'Bread',     category: 'Grains',     location: 'Pantry' },
  { name: 'Rice',      category: 'Grains',     location: 'Pantry' },
  { name: 'Pasta',     category: 'Grains',     location: 'Pantry' },
  { name: 'Coffee',    category: 'Beverages',  location: 'Pantry' },
  { name: 'Tea',       category: 'Beverages',  location: 'Pantry' },
  { name: 'Tomatoes',  category: 'Vegetables', location: 'Fridge' },
  { name: 'Onions',    category: 'Vegetables', location: 'Pantry' },
  { name: 'Bananas',   category: 'Fruits',     location: 'Counter' },
  { name: 'Apples',    category: 'Fruits',     location: 'Fridge' },
];

const VALUE_POINTS: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }[] = [
  { icon: 'basket-outline', text: 'Know what you already have' },
  { icon: 'alert-circle-outline', text: 'See what is running low' },
  { icon: 'cart-outline', text: 'Build a shopping list in seconds' },
];

const HERO_GROCERIES = [
  { src: require('../assets/images/categories/vegetables.png'), size: 62, offset: 0 },
  { src: require('../assets/images/categories/dairy.png'),      size: 54, offset: 18 },
  { src: require('../assets/images/categories/fruits.png'),     size: 58, offset: 4 },
  { src: require('../assets/images/categories/grains.png'),     size: 54, offset: 18 },
  { src: require('../assets/images/categories/spices.png'),     size: 62, offset: 0 },
] as const;

function GroceryHero() {
  const anims = React.useRef(HERO_GROCERIES.map(() => new Animated.Value(0))).current;

  React.useEffect(() => {
    Animated.stagger(
      90,
      anims.map(a => Animated.spring(a, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 })),
    ).start();
  }, [anims]);

  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 6, marginTop: 20 }}>
      {HERO_GROCERIES.map((g, i) => (
        <View key={i} style={{ marginTop: g.offset }}>
          <Animated.Image
            source={g.src}
            resizeMode="contain"
            style={{
              width: g.size,
              height: g.size,
              opacity: anims[i],
              transform: [
                { translateY: anims[i].interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
                { scale: anims[i].interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) },
              ],
            }}
          />
        </View>
      ))}
    </View>
  );
}

export default function OnboardingScreen() {
  const { profile, signUp, createHouse, addInventoryItem } = useOpenPantryStore();
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const params = useLocalSearchParams<{ join?: string; server?: string; code?: string }>();
  const [step, setStep] = useState<Step>(() =>
    params.join || params.server || params.code ? 'join' : 'welcome',
  );
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  /** Solo vs shared changes the household name flow. */
  const [household, setHousehold] = useState<'solo' | 'shared' | null>(null);
  /** Named here so the household has an identity before the first item lands. */
  const [houseName, setHouseName] = useState('');
  const [houseNameTouched, setHouseNameTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const joining = useRef(false);

  // Join-existing-household form (second device / new member).
  const [joinServer, setJoinServer] = useState(String(params.server ?? ''));
  const [joinCode, setJoinCode] = useState(String(params.code ?? '').toUpperCase().slice(0, 6));
  const [joinName, setJoinName] = useState('');
  const [joinEmail, setJoinEmail] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  const enter = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    enter.setValue(0);
    Animated.timing(enter, {
      toValue: 1,
      duration: 340,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [step, enter]);

  useEffect(() => {
    if (!profile || joining.current) return;
    router.replace(profile.house_id ? '/(tabs)' : '/house-setup');
  }, [profile]);

  if (profile) return null;

  const toggle = (stapleName: string) => {
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(stapleName)) next.delete(stapleName);
      else next.add(stapleName);
      return next;
    });
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const error = await signUp(name.trim());
      if (error) {
        showDialog({ title: 'Unable to continue', message: error, cancelLabel: null });
        return;
      }

      const { profile: p } = useOpenPantryStore.getState();
      let houseId = p?.house_id ?? null;
      if (p && !houseId) {
        const created = await createHouse(effectiveHouseName);
        if (typeof created === 'string') {
          showDialog({ title: 'Could not create pantry', message: created, cancelLabel: null });
          return;
        }
        houseId = created.id;
      }

      STAPLES.forEach(staple => {
        if (picked.has(staple.name)) {
          addInventoryItem({ name: staple.name, qty: 1, category: staple.category, location: staple.location });
        }
      });

      // Write the new pantry before the tabs mount. The mirror is debounced, and
      // anything that reads it back first would see an empty database.
      await flushLocalSave();

      router.replace('/(tabs)');
    } catch (e) {
      showDialog({ title: 'Something went wrong', message: e instanceof Error ? e.message : String(e), cancelLabel: null });
    } finally {
      setBusy(false);
    }
  };

  const joinExisting = async () => {
    if (busy) return;
    setJoinError(null);
    const base = normalizeAddress(joinServer);
    const code = joinCode.trim().toUpperCase();
    if (!base) {
      setJoinError('Enter your server’s address, for example http://192.168.1.20:8090');
      return;
    }
    if (code.length !== 6) {
      setJoinError('Enter the six-character joining code from the household page.');
      return;
    }
    if (!joinName.trim()) {
      setJoinError('Enter your name.');
      return;
    }
    if (!joinEmail.trim() || !joinPassword) {
      setJoinError('Enter the email and password for your account on the server.');
      return;
    }

    setBusy(true);
    try {
      const reachable = await probePocketBase(base);
      if (!reachable) {
        setJoinError(
          `That address did not answer like a PocketBase server.\n\n` +
          'Check the address and that the server is running.',
        );
        return;
      }
      initPocketBase(base);
      const loginError = await loginPocketBase(joinEmail.trim(), joinPassword);
      if (loginError) {
        setJoinError(`Sign-in failed.\n\n${loginError}`);
        return;
      }
      const houseId = await redeemPairingCode(code);
      if (!houseId) {
        setJoinError('That joining code has expired or was already used. Ask for a new one.');
        return;
      }

      joining.current = true;
      const signUpError = await signUp(joinName.trim());
      if (signUpError) {
        joining.current = false;
        setJoinError(signUpError);
        return;
      }

      await saveServerConfig({ url: base, token: pocketBaseToken() });
      useOpenPantryStore.setState({ serverConfigured: true, syncError: null });
      const adopted = await useOpenPantryStore.getState().adoptServerHouse(houseId);
      if (!adopted) {
        joining.current = false;
        setJoinError('The server answered, but that pantry could not be loaded. Try again.');
        return;
      }

      await flushLocalSave();
      joining.current = false;
      router.replace('/(tabs)');
    } catch (e) {
      joining.current = false;
      setJoinError(e instanceof Error ? e.message : 'Could not join that household. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const order: Step[] = ['welcome', 'name', 'household', 'pantry', 'staples'];
  const stepIndex = order.indexOf(step);

  const suggestedHouseName = household === 'shared'
    ? 'Our pantry'
    : `${name.trim() || 'My'}'s pantry`;
  const effectiveHouseName = houseName.trim() || suggestedHouseName;

  const afterStaples = () => { void finish(); };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: 28,
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
        }}
      >
        {step !== 'join' && (
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 28 }}>
            {order.map((_, i) => (
              <View
                key={i}
                style={{
                  width: i === stepIndex ? 22 : 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: i <= stepIndex ? colors.accent : colors.border,
                }}
              />
            ))}
          </View>
        )}

        <Animated.View
          style={{
            opacity: enter,
            transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
          }}
        >
          {step === 'welcome' && (
            <View>
              <View style={{ alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontSize: 40, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.5, textAlign: 'center' }}>
                  Your kitchen, remembered.
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 10, textAlign: 'center', lineHeight: 22 }}>
                  openPantry keeps track of what you have, so you shop once and stop running out.
                </Text>
                <GroceryHero />
              </View>

              <View style={{ gap: 14, marginTop: 28 }}>
                {VALUE_POINTS.map(point => (
                  <View key={point.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <View style={{ width: 40, height: 40, borderRadius: theme.radii.md, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={point.icon} size={20} color={colors.accent} />
                    </View>
                    <Text style={{ flex: 1, color: colors.text, fontSize: theme.type.body, lineHeight: 22 }}>
                      {point.text}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {step === 'name' && (
            <View>
              <Text style={{ fontSize: 30, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.4 }}>
                What should we call you?
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 8, marginBottom: 24, lineHeight: 22 }}>
                Just a first name is fine. It stays on this device.
              </Text>
              <TextInput
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 56,
                  fontSize: theme.type.body,
                  color: colors.text,
                  fontFamily: theme.fonts.regular,
                }}
                placeholder="Your name"
                placeholderTextColor={colors.textFaint}
                value={name}
                onChangeText={setName}
                autoFocus
                autoCorrect={false}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                returnKeyType="next"
                onSubmitEditing={() => { if (name.trim()) setStep('household'); }}
              />
            </View>
          )}

          {step === 'household' && (
            <View>
              <Text style={{ fontSize: 30, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.4 }}>
                Who eats from this kitchen?
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 8, marginBottom: 20, lineHeight: 22 }}>
                This decides whether we offer to share the pantry across phones.
              </Text>

              <View style={{ gap: 12 }}>
                <OptionCard
                  selected={household === 'solo'}
                  icon="person-outline"
                  title="Just me"
                  subtitle="Everything stays on this phone"
                  onPress={() => setHousehold('solo')}
                />
                <OptionCard
                  selected={household === 'shared'}
                  icon="people-outline"
                  title="Me and my household"
                  subtitle="Share the pantry and the list with the people you live with"
                  onPress={() => setHousehold('shared')}
                />
              </View>

              {household === 'shared' && (
                <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, marginTop: 14, lineHeight: 19 }}>
                  You can connect a server later in Settings → Add member.
                </Text>
              )}
            </View>
          )}

          {step === 'pantry' && (
            <View>
              <Text style={{ fontSize: 30, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.4 }}>
                Name your pantry
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 8, marginBottom: 24, lineHeight: 22 }}>
                {household === 'shared'
                  ? 'The name everyone at home sees. You can change it later.'
                  : 'Just a label for this pantry. You can change it later.'}
              </Text>
              <TextInput
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 56,
                  fontSize: theme.type.body,
                  color: colors.text,
                  fontFamily: theme.fonts.regular,
                }}
                placeholder={suggestedHouseName}
                placeholderTextColor={colors.textFaint}
                value={houseName}
                onChangeText={text => { setHouseName(text); setHouseNameTouched(true); }}
                autoFocus
                autoCorrect={false}
                returnKeyType="next"
                onSubmitEditing={() => setStep('staples')}
              />
              {!houseNameTouched && (
                <Text style={{ color: colors.textFaint, fontSize: theme.type.caption, marginTop: 8, lineHeight: 18 }}>
                  Leaving this empty uses “{suggestedHouseName}”.
                </Text>
              )}
            </View>
          )}

          {step === 'staples' && (
            <View>
              <Text style={{ fontSize: 30, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.4 }}>
                What is usually in your kitchen?
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 8, marginBottom: 24, lineHeight: 22 }}>
                Tap a few staples to start your pantry. You can add anything else later.
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {STAPLES.map(staple => {
                  const on = picked.has(staple.name);
                  return (
                    <Tappable
                      key={staple.name}
                      onPress={() => toggle(staple.name)}
                      haptic
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={staple.name}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 7,
                        minHeight: 46,
                        paddingHorizontal: 15,
                        borderRadius: theme.radii.pill,
                        borderWidth: 1.5,
                        borderColor: on ? colors.accent : colors.border,
                        backgroundColor: on ? colors.accentSoft : colors.surface,
                      }}
                    >
                      <Ionicons
                        name={on ? 'checkmark-circle' : 'add-circle-outline'}
                        size={18}
                        color={on ? colors.accent : colors.textMuted}
                      />
                      <Text style={{ fontSize: theme.type.label, fontFamily: theme.fonts.medium, color: on ? colors.accent : colors.text }}>
                        {staple.name}
                      </Text>
                    </Tappable>
                  );
                })}
              </View>
            </View>
          )}

          {step === 'join' && (
            <View>
              <Text style={{ fontSize: 30, color: colors.text, fontFamily: theme.fonts.displayBold, letterSpacing: -0.4 }}>
                Join your household
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.md, marginTop: 8, marginBottom: 20, lineHeight: 22 }}>
                Use the server address and six-character joining code from the household page. Your account was created on that server.
              </Text>

              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginBottom: 6, marginLeft: 4 }}>
                Server address
              </Text>
              <TextInput
                style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 52, fontSize: theme.type.body, color: colors.text, fontFamily: theme.fonts.mono }}
                placeholder="192.168.1.20:8090"
                placeholderTextColor={colors.textFaint}
                value={joinServer}
                onChangeText={text => { setJoinServer(text); setJoinError(null); }}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!busy}
              />

              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginTop: 14, marginBottom: 6, marginLeft: 4 }}>
                Six-character code
              </Text>
              <TextInput
                style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 52, fontSize: theme.type.body, color: colors.text, fontFamily: theme.fonts.mono, letterSpacing: 4, textAlign: 'center' }}
                placeholder="ABC234"
                placeholderTextColor={colors.textFaint}
                value={joinCode}
                onChangeText={text => { setJoinCode(text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)); setJoinError(null); }}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={6}
                editable={!busy}
              />

              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginTop: 14, marginBottom: 6, marginLeft: 4 }}>
                Your name
              </Text>
              <TextInput
                style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 52, fontSize: theme.type.body, color: colors.text }}
                placeholder="Your name"
                placeholderTextColor={colors.textFaint}
                value={joinName}
                onChangeText={text => { setJoinName(text); setJoinError(null); }}
                autoCorrect={false}
                autoCapitalize="words"
                editable={!busy}
              />

              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginTop: 14, marginBottom: 6, marginLeft: 4 }}>
                Server account email
              </Text>
              <TextInput
                style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 52, fontSize: theme.type.body, color: colors.text }}
                placeholder="you@example.com"
                placeholderTextColor={colors.textFaint}
                value={joinEmail}
                onChangeText={text => { setJoinEmail(text); setJoinError(null); }}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!busy}
              />

              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginTop: 14, marginBottom: 6, marginLeft: 4 }}>
                Password
              </Text>
              <TextInput
                style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, paddingHorizontal: 16, height: 52, fontSize: theme.type.body, color: colors.text }}
                placeholder="Password"
                placeholderTextColor={colors.textFaint}
                value={joinPassword}
                onChangeText={text => { setJoinPassword(text); setJoinError(null); }}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
              />

              {joinError && (
                <Text style={{ color: colors.danger, fontSize: theme.type.caption, lineHeight: 19, marginTop: 12 }}>
                  {joinError}
                </Text>
              )}
            </View>
          )}

        </Animated.View>

        <View style={{ gap: 10, marginTop: 32 }}>
          {step === 'welcome' && (
            <>
              <PrimaryButton label="Set up a new pantry" onPress={() => setStep('name')} />
              <SecondaryButton label="Join an existing household" onPress={() => setStep('join')} />
            </>
          )}

          {step === 'name' && (
            <>
              <PrimaryButton label="Continue" onPress={() => setStep('household')} disabled={!name.trim()} />
              <SecondaryButton label="Back" onPress={() => setStep('welcome')} />
            </>
          )}

          {step === 'household' && (
            <>
              <PrimaryButton
                label="Continue"
                onPress={() => setStep('pantry')}
                disabled={!household}
              />
              <SecondaryButton label="Back" onPress={() => setStep('name')} />
            </>
          )}

          {step === 'pantry' && (
            <>
              <PrimaryButton label="Continue" onPress={() => setStep('staples')} />
              <SecondaryButton label="Back" onPress={() => setStep('household')} />
            </>
          )}

          {step === 'staples' && (
            <>
              <PrimaryButton
                label={picked.size > 0 ? `Add ${picked.size} ${picked.size === 1 ? 'item' : 'items'}` : 'Add items'}
                onPress={afterStaples}
                disabled={picked.size === 0}
              />
              <SecondaryButton label="Skip for now" onPress={afterStaples} />
            </>
          )}

          {step === 'join' && (
            <>
              <PrimaryButton
                label={busy ? 'Joining…' : 'Join household'}
                onPress={joinExisting}
                disabled={busy}
                busy={busy}
              />
              <SecondaryButton label="Back" onPress={() => { setStep('welcome'); setJoinError(null); }} disabled={busy} />
            </>
          )}

        </View>

        <Text style={{ color: colors.textFaint, fontSize: theme.type.caption, textAlign: 'center', marginTop: 20, lineHeight: 18 }}>
          Your pantry lives on this device. No account needed.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function OptionCard({
  selected,
  icon,
  title,
  subtitle,
  onPress,
}: {
  selected: boolean;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${subtitle}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: 16,
        borderRadius: theme.radii.lg,
        borderWidth: 1.5,
        borderColor: selected ? colors.accent : colors.border,
        backgroundColor: selected ? colors.accentSoft : colors.surface,
      }}
    >
      <View style={{ width: 44, height: 44, borderRadius: theme.radii.md, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={22} color={selected ? colors.accent : colors.textMuted} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: theme.type.body, color: colors.text, fontFamily: theme.fonts.medium }}>{title}</Text>
        <Text style={{ fontSize: theme.type.caption, color: colors.textMuted, marginTop: 2 }}>{subtitle}</Text>
      </View>
      <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? colors.accent : colors.border} />
    </Tappable>
  );
}

function PrimaryButton({
  label,
  onPress,
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      disabled={disabled}
      haptic
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={label}
      style={{
        backgroundColor: colors.accent,
        borderRadius: theme.radii.md,
        minHeight: 54,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {busy && <ActivityIndicator color={colors.onAccent} />}
      <Text style={{ color: colors.onAccent, fontSize: theme.type.md, fontFamily: theme.fonts.medium }}>
        {label}
      </Text>
    </Tappable>
  );
}

function SecondaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ minHeight: 46, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: colors.textMuted, fontSize: theme.type.label, fontFamily: theme.fonts.medium }}>
        {label}
      </Text>
    </Tappable>
  );
}
