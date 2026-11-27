import React, { useEffect, useState } from 'react';
import { I18nManager, View, ActivityIndicator, AppState, Platform } from 'react-native';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { setBaseUrl } from '@workspace/api-client-react';
import { useFonts, Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold } from '@expo-google-fonts/cairo';
import { useColors } from '@/hooks/useColors';
import { reloadAppAsync } from 'expo';

// Set Base URL for API client.
setBaseUrl(`https://${process.env.EXPO_PUBLIC_DOMAIN}`);

// Force RTL layout since the app is Arabic ONLY.
if (!I18nManager.isRTL) {
  I18nManager.forceRTL(true);
  I18nManager.allowRTL(true);
  // Reloading the app might be needed if RTL wasn't active on startup
  if (!__DEV__) {
    reloadAppAsync();
  }
}

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
    },
  },
});

function RootLayoutNav() {
  const { user, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const colors = useColors();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';
    
    if (!user && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (user && inAuthGroup) {
      // Route based on role
      switch (user.role) {
        case 'manager':
          router.replace('/(manager)');
          break;
        case 'formwork_supervisor':
          router.replace('/(formwork_supervisor)');
          break;
        case 'pour_supervisor':
          router.replace('/(pour_supervisor)');
          break;
        case 'accountant':
          router.replace('/(accountant)');
          break;
        case 'owner':
          router.replace('/(owner)');
          break;
        case 'warehouse_keeper':
          router.replace('/(warehouse)');
          break;
        case 'site_engineer':
          router.replace('/(site_engineer)');
          break;
        case 'supplier':
          router.replace('/(supplier)');
          break;
        default:
          router.replace('/(auth)/login');
      }
    }
  }, [user, isLoading, segments]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="(manager)" options={{ headerShown: false }} />
      <Stack.Screen name="(formwork_supervisor)" options={{ headerShown: false }} />
      <Stack.Screen name="(pour_supervisor)" options={{ headerShown: false }} />
      <Stack.Screen name="(accountant)" options={{ headerShown: false }} />
      <Stack.Screen name="(owner)" options={{ headerShown: false }} />
      <Stack.Screen name="(warehouse)" options={{ headerShown: false }} />
      <Stack.Screen name="(site_engineer)" options={{ headerShown: false }} />
      <Stack.Screen name="(supplier)" options={{ headerShown: false }} />
      <Stack.Screen name="(settings)" options={{ presentation: 'modal', headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    focusManager.setFocused(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => {
      subscription.remove();
      focusManager.setFocused(undefined);
    };
  }, []);
  const [fontsLoaded, fontError] = useFonts({
    Cairo_400Regular,
    Cairo_600SemiBold,
    Cairo_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView>
            <KeyboardProvider>
              <AuthProvider>
                <RootLayoutNav />
              </AuthProvider>
            </KeyboardProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
