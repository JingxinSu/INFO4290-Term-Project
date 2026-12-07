// mobile/src/app/_layout.tsx
// Root layout: session and screen stack.
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider } from '../lib/session';
import { colors } from '../lib/theme';

// Wraps every screen in the safe area and the session.
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, headerTintColor: colors.primary }}>
          <Stack.Screen name="activity/[id]" options={{ presentation: 'modal', headerShown: true, title: 'Activity' }} />
          <Stack.Screen name="create" options={{ presentation: 'modal', headerShown: true, title: 'Create activity' }} />
          <Stack.Screen name="admin" options={{ headerShown: true, title: 'Moderation' }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
