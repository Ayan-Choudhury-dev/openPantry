import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useOpenPantryStore } from '@/store/useOpenPantryStore';
import { useColors } from '@/lib/appearance';

/**
 * Entry point for a joining QR.
 *
 * The code on the server encodes `openpantry://join?server=…&code=…`; any camera app
 * hands that to the OS, which opens openPantry here. All this does is carry the two
 * values to the connect screen, which already knows how to redeem them.
 */
export default function JoinScreen() {
  const colors = useColors();
  const { server, code } = useLocalSearchParams<{ server?: string; code?: string }>();

  useEffect(() => {
    const params = {
      ...(server ? { server: String(server) } : {}),
      ...(code ? { code: String(code) } : {}),
    };
    const profile = useOpenPantryStore.getState().profile;
    if (profile) {
      router.replace({ pathname: '/server', params });
    } else {
      router.replace({ pathname: '/onboarding', params: { join: '1', ...params } });
    }
  }, [server, code]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}
