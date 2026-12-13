import 'react-native-reanimated';
import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SettingsProvider, useSettings } from '../state/settings';
import { useTheme } from '../theme';
import { checkFastFoodUpdates } from '../services/fastFoodUpdates';
import { notifyDataChanged } from '../state/store';
import { DialogHost } from '../components/DialogHost';
import { initPlatform } from '../services/webInit';
import { useReminderSync } from '../state/reminders';

SplashScreen.preventAutoHideAsync().catch(() => {});
initPlatform();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SettingsProvider>
          <Shell />
        </SettingsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Shell() {
  const { loaded } = useSettings();
  const t = useTheme();
  useReminderSync();

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.bg).catch(() => {});
  }, [t.bg]);

  useEffect(() => {
    if (!loaded) return;
    SplashScreen.hideAsync().catch(() => {});
    // Background, offline-safe: does nothing without a configured URL.
    checkFastFoodUpdates().then((r) => r.status === 'updated' && notifyDataChanged());
  }, [loaded]);

  if (!loaded) return <View style={{ flex: 1, backgroundColor: t.bg }} />;

  const modal = { presentation: 'modal' as const, contentStyle: { backgroundColor: t.bg } };
  return (
    <>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="add" options={modal} />
        <Stack.Screen name="portion" options={modal} />
        <Stack.Screen name="product-form" options={modal} />
        <Stack.Screen name="reminder-form" options={modal} />
        <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="ocr" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
        <Stack.Screen name="meals" options={modal} />
        <Stack.Screen name="meal-form" options={modal} />
        <Stack.Screen name="copy" options={modal} />
        <Stack.Screen name="settings" options={modal} />
        <Stack.Screen name="my-products" options={modal} />
      </Stack>
      <DialogHost />
    </>
  );
}
