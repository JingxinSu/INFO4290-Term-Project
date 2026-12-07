// mobile/src/app/_layout.tsx
// Root layout: session and screen stack.
import { Stack, router, useSegments } from 'expo-router';
import { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '../lib/session';
import { colors } from '../lib/theme';

// Wraps every screen in the safe area and the session.
export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <SignedOutRedirect />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, headerTintColor: colors.primary }}>
          <Stack.Screen name="activity/[id]" options={{ presentation: 'modal', headerShown: true, title: 'Activity' }} />
          <Stack.Screen name="create" options={{ presentation: 'modal', headerShown: true, title: 'Create activity' }} />
          <Stack.Screen name="admin" options={{ headerShown: true, title: 'Moderation' }} />
        </Stack>
      </SessionProvider>
    </SafeAreaProvider>
  );
}

// Sends a signed-out user to the login screen from any page (e.g. a reloaded web page),
// and also when the server is not available at start (the login screen shows why).
function SignedOutRedirect() {
  const { status } = useSession();
  const segments = useSegments();
  const onLogin = segments[0] === 'login';
  useEffect(() => {
    if ((status === 'signedOut' || status === 'unavailable') && !onLogin) router.replace('/login');
  }, [status, onLogin]);
  return null;
}
