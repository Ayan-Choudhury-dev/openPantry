import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, Share, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { useColors } from '@/lib/appearance';
import { theme } from '@/constants/theme';
import { Text } from '@/components/ui/text';
import { Tappable } from '@/components/ui/tappable';
import { showDialog, showToast } from '@/lib/overlay';
import { getServerConfig, saveServerConfig, clearServerConfig, normalizeAddress, hasLegacyServerConfig } from '@/lib/serverConfig';
import {
  probePocketBase,
  initPocketBase,
  clearPocketBase,
  loginPocketBase,
  pocketBaseToken,
  restorePocketBaseAuth,
  pbServerInventoryCount,
} from '@/lib/pocketbase';
import { pushHouse, replaceServerHouse, firstServerHouseId, createPairingCode, redeemPairingCode } from '@/lib/sync';
import { chooseConnectAction, joinShareMessage } from '@/lib/connectFlow';
import { flushLocalSave, useOpenPantryStore } from '@/store/useOpenPantryStore';

/**
 * Sharing screen.
 *
 * The only thing a person can actually know is their server's address, so that
 * is the only field. Everything after it is a decision the screen makes for
 * them: probe, sign in, then adopt the server pantry or upload this phone's.
 */

type Phase = 'idle' | 'checking' | 'connected';
type PendingChoice = {
  base: string;
  serverHouseId: string;
  serverCount: number;
  localHouseId: string;
  localCount: number;
};
type ResolvedAction = 'adopt' | 'upload' | 'connect';

export default function ServerScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const [address, setAddress] = useState('');
  const [legacyConfig, setLegacyConfig] = useState(false);
  const [pendingChoice, setPendingChoice] = useState<PendingChoice | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [savedAddress, setSavedAddress] = useState<string | null>(null);
  /** Optional joining code, typed on the phone that is joining. */
  const [pairCode, setPairCode] = useState('');
  /** Code minted on this phone for someone else to redeem. */
  const [minted, setMinted] = useState<string | null>(null);
  /** Filled once the probe says this address is a PocketBase server. */
  const [pbLogin, setPbLogin] = useState<{ email: string; password: string } | null>(null);
  /**
   * Which job this screen is doing. Three different people open it: someone with
   * a code, someone who runs the server, and someone who has neither. Asking
   * each of them for every field was the problem.
   */
  const [mode, setMode] = useState<'choose' | 'join' | 'connect' | 'setup'>('choose');

  // A joining QR encodes openpantry://join?server=…&code=…, which the OS hands to the
  // app. Land on the join path with both fields filled rather than making the
  // person retype what they just scanned.
  const params = useLocalSearchParams<{ server?: string; code?: string }>();
  useEffect(() => {
    if (!params.server && !params.code) return;
    if (params.server) setAddress(String(params.server));
    if (params.code) setPairCode(String(params.code).toUpperCase().slice(0, 6));
    setMode('join');
  }, [params.server, params.code]);
  const profile = useOpenPantryStore(s => s.profile);
  const itemCount = useOpenPantryStore(s => s.inventory.length);
  const houseName = useOpenPantryStore(s => s.house?.name ?? '');

  useEffect(() => {
    (async () => {
      const cfg = await getServerConfig();
      const legacy = await hasLegacyServerConfig();
      setLegacyConfig(legacy);
      if (!cfg) return;
      setAddress(cfg.url);
      setSavedAddress(cfg.url);
      initPocketBase(cfg.url);
      restorePocketBaseAuth(cfg.token);
      setPhase('connected');
    })();
  }, []);

  /** Finish connecting after the pantry-winner decision is known. */
  const applyConnection = async (
    base: string,
    wantedHouse: string | null,
    action: ResolvedAction,
    replace: boolean,
  ): Promise<void> => {
    setPhase('checking');
    setError(null);
    try {
      const localHouse = useOpenPantryStore.getState().house;
      if (action === 'upload' && localHouse) {
        await flushLocalSave();
        if (wantedHouse) {
          if (replace) await replaceServerHouse(localHouse.id, wantedHouse);
          else await pushHouse(localHouse.id, wantedHouse);
        } else {
          await pushHouse(localHouse.id);
        }
      }

      if (wantedHouse && action !== 'connect') {
        const current = useOpenPantryStore.getState().house;
        if (current?.id !== wantedHouse) {
          const ok = await useOpenPantryStore.getState().adoptServerHouse(wantedHouse);
          if (!ok) {
            setPhase('idle');
            setError('The server answered, but that pantry could not be loaded. Try again.');
            return;
          }
        }
      }

      await saveServerConfig({ url: base, token: pocketBaseToken() });
      useOpenPantryStore.setState({ serverConfigured: true, syncError: null });
      setSavedAddress(base);
      setLegacyConfig(false);
      setPairCode('');
      setPendingChoice(null);
      setPhase('connected');
      showToast(
        action === 'adopt'
          ? 'Using the pantry on your server'
          : action === 'upload'
            ? replace ? 'Phone pantry replaced the server pantry' : 'Pantry uploaded'
            : 'Connected to your server',
      );
    } catch (e) {
      setPhase('idle');
      setError(e instanceof Error ? e.message : 'Could not finish connecting to the server.');
    }
  };

  const resolveChoice = async (action: 'adopt' | 'upload') => {
    const choice = pendingChoice;
    if (!choice) return;
    setPendingChoice(null);
    await applyConnection(choice.base, choice.serverHouseId, action, action === 'upload');
  };

  /** Probe the address, sign in to PocketBase, then adopt/upload the house. */
  const handleConnect = async () => {
    setError(null);
    const base = normalizeAddress(address);
    if (!base) {
      setError('Enter your server’s address, for example http://192.168.1.20:8090');
      return;
    }
    if (mode === 'join' && pairCode.trim().length !== 6) {
      setError('Enter the six-character code from the person who invited you.');
      return;
    }

    setPhase('checking');

    const isPocketBase = await probePocketBase(base);
    if (!isPocketBase) {
      setPhase('idle');
      setError(
        `That address did not answer like a PocketBase server.\n\n` +
        'Check the address and that the server is running. On another network you may need a tunnel or a VPN.',
      );
      return;
    }

    if (!pbLogin) {
      setPbLogin({ email: '', password: '' });
      setPhase('idle');
      setError(null);
      showToast('PocketBase server — sign in below');
      return;
    }

    initPocketBase(base);
    const loginError = await loginPocketBase(pbLogin.email.trim(), pbLogin.password);
    if (loginError) {
      setPhase('idle');
      setError(`Sign-in failed.\n\n${loginError}`);
      return;
    }

    try {
      const wantedHouse = pairCode.trim()
        ? await redeemPairingCode(pairCode)
        : await firstServerHouseId();
      if (pairCode.trim() && !wantedHouse) {
        setPhase('idle');
        setError('That code has expired or was already used. Ask for a new one — codes last ten minutes.');
        return;
      }

      const localHouse = useOpenPantryStore.getState().house;
      const localCount = useOpenPantryStore.getState().inventory.length;
      let serverCount = 0;
      if (wantedHouse) {
        const count = await pbServerInventoryCount(wantedHouse);
        if (count === null) {
          setPhase('idle');
          setError('Could not read the pantry on that server. Check the address and try again.');
          return;
        }
        serverCount = count;
      }

      const action = chooseConnectAction({
        serverHouseId: wantedHouse,
        localHouseId: localHouse?.id ?? null,
        localCount,
        serverCount,
      });
      if (action === 'choose') {
        setPendingChoice({
          base,
          serverHouseId: wantedHouse as string,
          serverCount,
          localHouseId: localHouse?.id ?? '',
          localCount,
        });
        setPhase('idle');
        return;
      }

      await applyConnection(base, wantedHouse, action, false);
    } catch (e) {
      setPhase('idle');
      setError(e instanceof Error ? e.message : 'Could not finish connecting to the server.');
    }
  };

  const handleDisconnect = () => {
    showDialog({
      title: 'Stop sharing?',
      message: 'This phone goes back to its own pantry. Nothing is deleted, on this phone or on the server.',
      confirmLabel: 'Stop sharing',
      cancelLabel: 'Cancel',
      onConfirm: () => {
        clearPocketBase();
        void clearServerConfig().then(() => {
          useOpenPantryStore.setState({ serverConfigured: false });
          setPhase('idle');
          setSavedAddress(null);
          showToast('This phone is on its own again');
        });
      },
    });
  };

  const handleCreateCode = async () => {
    const house = useOpenPantryStore.getState().house;
    if (!house) return;
    const code = await createPairingCode(house.id);
    if (!code) {
      showToast('Could not create a code — is the server reachable?');
      return;
    }
    setMinted(code);
  };

  const connected = phase === 'connected';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40 }}
      keyboardShouldPersistTaps="handled"
    >
      {/* ── Status ─────────────────────────────────────────────────────── */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connected ? colors.accent : colors.borderStrong }} />
        <Text style={{ color: colors.textMuted, fontSize: theme.type.label, fontFamily: theme.fonts.medium }}>
          {connected ? 'Shared · household server' : 'This phone only'}
        </Text>
      </View>

      <Text style={{ color: colors.text, fontSize: theme.type.heading, fontFamily: theme.fonts.display, marginBottom: 8 }}>
        {connected ? 'Your pantry is shared' : 'Add someone to your pantry'}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: theme.type.label, marginBottom: 6, lineHeight: 21 }}>
        {connected
          ? 'Their phone reads the same stock and the same shopping list. Add something here, it shows up there.'
          : 'openPantry keeps the pantry on this phone. To let someone else use it, both phones talk to a self-hosted PocketBase server with accounts for your household.'}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: theme.type.label, marginBottom: 22, lineHeight: 21 }}>
        You keep the server. No openPantry account, nothing sent anywhere else.
      </Text>

      {legacyConfig && !connected && (
        <View style={{ backgroundColor: colors.warningBg ?? colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, padding: 12, marginBottom: 16 }}>
          <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 19 }}>
            An older PostgREST server is still saved on this phone. That server type is no longer supported; your local pantry is safe. Connect to PocketBase below.
          </Text>
        </View>
      )}

      {pendingChoice && !connected && (
        <View style={{ backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: theme.radii.lg, padding: 16, marginBottom: 18, gap: 12 }}>
          <Text style={{ color: colors.text, fontSize: theme.type.body, fontFamily: theme.fonts.medium }}>
            This server already has a pantry
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 19 }}>
            The server has {pendingChoice.serverCount} {pendingChoice.serverCount === 1 ? 'item' : 'items'}. This phone has {pendingChoice.localCount} {pendingChoice.localCount === 1 ? 'item' : 'items'}. Which should the household use?
          </Text>
          <PrimaryButton label={`Use the server pantry (${pendingChoice.serverCount})`} onPress={() => { void resolveChoice('adopt'); }} />
          <SecondaryButton label={`Keep this phone’s pantry (${pendingChoice.localCount})`} onPress={() => { void resolveChoice('upload'); }} />
          <SecondaryButton label="Cancel" onPress={() => setPendingChoice(null)} />
        </View>
      )}

      {connected ? (
        <>
          <Card>
            {houseName ? (
              <>
                <Row icon="home-outline" label="Pantry" value={houseName} />
                <Divider />
              </>
            ) : null}
            <Row icon="server-outline" label="Server" value={savedAddress ?? ''} />
            <Divider />
            <Row icon="basket-outline" label="Items in this pantry" value={String(itemCount)} />
          </Card>

          {savedAddress ? (
            <View style={{ marginBottom: 4 }}>
              <SecondaryButton label="Open household page" onPress={() => { void Linking.openURL(savedAddress); }} />
            </View>
          ) : null}

          <SectionLabel>Members</SectionLabel>
          <Card>
            <Row icon="person-outline" label="You" value={profile?.name ?? ''} />
            <Divider />
            <View style={{ paddingHorizontal: 16, paddingVertical: 14 }}>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 19 }}>
                Manage members on the household page. Anyone with an account on this server signs in to see the pantry.
              </Text>
            </View>
          </Card>

          {minted ? (
            <View style={{ backgroundColor: colors.accentSoft, borderWidth: 1, borderColor: colors.accentBorder, borderRadius: theme.radii.lg, padding: 18, alignItems: 'center', gap: 8 }}>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption }}>Joining code · valid 10 minutes</Text>
              <Text style={{ color: colors.text, fontSize: 34, letterSpacing: 8, fontFamily: theme.fonts.monoMedium }}>{minted}</Text>
              <Tappable
                onPress={() => {
                  if (!savedAddress) return;
                  void Share.share({
                    message: joinShareMessage(savedAddress, minted),
                  }).catch(() => showToast('Could not open the share sheet'));
                }}
                accessibilityRole="button"
                accessibilityLabel="Send the joining code"
                style={{ marginTop: 4, height: 40, paddingHorizontal: 16, borderRadius: theme.radii.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' }}
              >
                <Text style={{ color: colors.onAccent, fontSize: theme.type.label, fontFamily: theme.fonts.medium }}>Send it</Text>
              </Tappable>
            </View>
          ) : (
            <>
              <PrimaryButton label="Create a code" onPress={() => { void handleCreateCode(); }} />
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 19, marginTop: 10, textAlign: 'center' }}>
                They open openPantry → Settings → Add member → enter this address and the code.
              </Text>
            </>
          )}

          <SecondaryButton label="Stop sharing" onPress={handleDisconnect} tone="danger" />
        </>
      ) : (
        <>
          {mode === 'choose' && (
            <View style={{ gap: 10 }}>
              <Text style={{ color: colors.text, fontSize: theme.type.body, fontFamily: theme.fonts.medium }}>
                How are you joining?
              </Text>
              <ChoiceRow
                icon="key-outline"
                title="I have a code"
                subtitle="Someone already shares this pantry"
                onPress={() => setMode('join')}
              />
              <ChoiceRow
                icon="server-outline"
                title="I run the server"
                subtitle="Connect this phone to it"
                onPress={() => setMode('connect')}
              />
              <ChoiceRow
                icon="cube-outline"
                title="I haven't set one up"
                subtitle="One Docker command, then come back"
                onPress={() => setMode('setup')}
              />
            </View>
          )}

          {mode !== 'choose' && mode !== 'setup' && (
            <>
              <SectionLabel>Your server’s address</SectionLabel>
              <TextInput
                value={address}
                onChangeText={text => {
                  setAddress(text);
                  setError(null);
                  setPendingChoice(null);
                }}
                placeholder="192.168.1.20:8090"
                placeholderTextColor={colors.textFaint}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={phase !== 'checking'}
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: error ? colors.dangerBorder : colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 52,
                  fontSize: theme.type.body,
                  color: colors.text,
                  fontFamily: theme.fonts.mono,
                }}
              />
            </>
          )}

          {/* PocketBase asks for the account that lives on that server. It
              appears after the address probe, not before. */}
          {mode !== 'setup' && pbLogin && (
            <View style={{ marginTop: 18, gap: 10 }}>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginLeft: 4 }}>
                Sign in to your server
              </Text>
              <TextInput
                value={pbLogin.email}
                onChangeText={email => setPbLogin(prev => (prev ? { ...prev, email } : prev))}
                placeholder="you@example.com"
                placeholderTextColor={colors.textFaint}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 52,
                  fontSize: theme.type.body,
                  color: colors.text,
                }}
              />
              <TextInput
                value={pbLogin.password}
                onChangeText={password => setPbLogin(prev => (prev ? { ...prev, password } : prev))}
                placeholder="Password"
                placeholderTextColor={colors.textFaint}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 52,
                  fontSize: theme.type.body,
                  color: colors.text,
                }}
              />
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 18 }}>
                The account you created on your own server. It never leaves it.
              </Text>
            </View>
          )}

          {mode === 'join' && (
            <>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginTop: 18, marginBottom: 8, marginLeft: 4 }}>
                Six-character code
              </Text>
              <TextInput
                value={pairCode}
                onChangeText={text => { setPairCode(text.toUpperCase().slice(0, 6)); setError(null); }}
                placeholder="ABC234"
                placeholderTextColor={colors.textFaint}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={6}
                editable={phase !== 'checking'}
                style={{
                  backgroundColor: colors.surfaceMuted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 16,
                  height: 56,
                  fontSize: theme.type.heading,
                  letterSpacing: 6,
                  textAlign: 'center',
                  color: colors.text,
                  fontFamily: theme.fonts.mono,
                }}
              />
            </>
          )}

          {mode === 'setup' && (
            <View style={{ gap: 10 }}>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.label, lineHeight: 21 }}>
                On a machine at home, or a VPS:
              </Text>
              <View style={{ backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border, borderRadius: theme.radii.md, padding: 14 }}>
                <Text selectable style={{ color: colors.text, fontSize: theme.type.caption, fontFamily: theme.fonts.mono, lineHeight: 20 }}>
                  {"cd backend/pocketbase\ncp .env.example .env\ndocker compose up -d"}
                </Text>
              </View>
              <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, lineHeight: 19 }}>
                Then open http://&lt;host&gt;:8090/ and create your household there. Come back here and choose “I run the server”.
              </Text>
            </View>
          )}

          {mode !== 'choose' && mode !== 'setup' && (
          <View style={{ marginTop: 20 }}>
            <PrimaryButton
              label={
                phase === 'checking'
                  ? 'Looking for your server…'
                  : pbLogin && !(pbLogin.email.trim() && pbLogin.password)
                    ? 'Enter your server account'
                    : 'Connect'
              }
              onPress={handleConnect}
              busy={phase === 'checking'}
              disabled={
                phase === 'checking' ||
                !!pendingChoice ||
                (!!pbLogin && !(pbLogin.email.trim() && pbLogin.password))
              }
            />
          </View>
          )}

          {mode === 'setup' && (
            <View style={{ marginTop: 20 }}>
              <SecondaryButton label="I've done that" onPress={() => setMode('connect')} />
            </View>
          )}

          {mode !== 'choose' && (
            <SecondaryButton label="Back" onPress={() => { setMode('choose'); setError(null); setPendingChoice(null); }} />
          )}

        </>
      )}
    </ScrollView>
  );
}

// ─── Bits ────────────────────────────────────────────────────────────────────

/** One row of the "how are you joining?" choice. */
function ChoiceRow({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      haptic
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${subtitle}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        padding: 16,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: colors.borderLight,
        backgroundColor: colors.surface,
      }}
    >
      <View style={{ width: 40, height: 40, borderRadius: theme.radii.md, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: theme.type.body, fontFamily: theme.fonts.medium }}>{title}</Text>
        <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, marginTop: 2 }}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.borderStrong} />
    </Tappable>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.medium, marginBottom: 8, marginLeft: 4 }}>
      {children}
    </Text>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderLight, borderRadius: theme.radii.lg, overflow: 'hidden', marginBottom: 18 }}>
      {children}
    </View>
  );
}

function Divider() {
  const colors = useColors();
  return <View style={{ height: 1, backgroundColor: colors.borderLight, marginLeft: 16 }} />;
}

function Row({ icon, label, value }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 }}>
      <Ionicons name={icon} size={18} color={colors.accent} />
      <Text style={{ flex: 1, color: colors.text, fontSize: theme.type.label }}>{label}</Text>
      <Text style={{ color: colors.textMuted, fontSize: theme.type.caption, fontFamily: theme.fonts.mono }} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function PrimaryButton({ label, onPress, busy, disabled }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      disabled={disabled}
      haptic
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      accessibilityLabel={label}
      style={{
        minHeight: 52,
        borderRadius: theme.radii.md,
        backgroundColor: colors.accent,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
        opacity: disabled && !busy ? 0.45 : 1,
      }}
    >
      {busy && <ActivityIndicator color={colors.onAccent} />}
      <Text style={{ color: colors.onAccent, fontSize: theme.type.md, fontFamily: theme.fonts.medium }}>{label}</Text>
    </Tappable>
  );
}

function SecondaryButton({ label, onPress, tone }: { label: string; onPress: () => void; tone?: 'danger' }) {
  const colors = useColors();
  return (
    <Tappable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{
        minHeight: 48,
        borderRadius: theme.radii.md,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 4,
      }}
    >
      <Text style={{ color: tone === 'danger' ? colors.danger : colors.text, fontSize: theme.type.md, fontFamily: theme.fonts.medium }}>{label}</Text>
    </Tappable>
  );
}
