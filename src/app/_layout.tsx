import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { Onest_400Regular, Onest_500Medium, Onest_600SemiBold } from '@expo-google-fonts/onest';
import { PlayfairDisplay_400Regular, PlayfairDisplay_400Regular_Italic } from '@expo-google-fonts/playfair-display';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '@/lib/auth';
import { SnackProvider } from '@/lib/snack';
import { D } from '@/lib/design';
import { hideSplash } from '@/lib/onboarding';
import { useEventDeepLinks } from '@/lib/eventDeepLinks';

SplashScreen.preventAutoHideAsync().catch(() => {});

function EventLinkBridge() {
  useEventDeepLinks();
  return null;
}



export default function RootLayout() {
  const [loaded, error] = useFonts({
    PlayfairDisplay_400Regular,
    PlayfairDisplay_400Regular_Italic,
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });
  // Заставку прячет главный экран, когда решит: карта или онбординг. Здесь — только страховка.
  useEffect(() => {
    if (error) hideSplash();
    const t = setTimeout(() => hideSplash(), 4000);
    return () => clearTimeout(t);
  }, [error]);
  if (!loaded && !error) {
    return <View style={{ flex: 1, backgroundColor: D.night }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
      <SnackProvider>
        <StatusBar style="dark" />
        <EventLinkBridge />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: D.paper }, orientation: 'portrait_up' }}>
          {/* карта, профиль, раздел D, лента момента, поиск — свой JS-стек с переходами в стиле DreamApp */}
          <Stack.Screen name="(main)" />
          <Stack.Screen name="photo/[id]" options={{ animation: 'fade', contentStyle: { backgroundColor: D.night }, orientation: 'all' }} />
          <Stack.Screen name="add" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="batch" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="new" options={{ presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } }} />
          <Stack.Screen
            name="sign-in"
            // из онбординга — без системной анимации: A3 закрывает тёмная шторка, A4 влетает сам
            options={({ route }) => ({
              presentation: 'fullScreenModal',
              animation: (route.params as { from?: string } | undefined)?.from === 'welcome' ? 'none' : 'default',
            })}
          />
          <Stack.Screen name="welcome" options={{ presentation: 'fullScreenModal', animation: 'none', gestureEnabled: false }} />
          <Stack.Screen name="profile-setup" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="permissions" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="past-intro" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
          <Stack.Screen name="reset-onboarding" options={{ animation: 'none' }} />
          <Stack.Screen
            name="menu"
            options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }}
          />
        </Stack>
      </SnackProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
