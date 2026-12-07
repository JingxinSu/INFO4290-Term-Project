// mobile/src/app/(tabs)/_layout.tsx
// Bottom tabs. Signed-out users go back to the start.
import { Redirect, Tabs } from 'expo-router';
import { Text } from 'react-native';
import { Loading, Screen } from '../../components/ui';
import { useSession } from '../../lib/session';
import { colors } from '../../lib/theme';

// Emoji tab icon, faded when not selected.
const icon = (glyph: string) => ({ focused }: { focused: boolean }) => <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>{glyph}</Text>;

// Tab bar for the main screens.
export default function TabsLayout() {
  const { status, me } = useSession();
  if (status === 'loading') return <Screen><Loading /></Screen>;
  if (status !== 'signedIn' || !me) return <Redirect href="/" />;
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.primary, tabBarStyle: { borderTopColor: colors.line } }}>
      <Tabs.Screen name="map" options={{ title: 'Map', tabBarIcon: icon('\u{1F5FA}\u{FE0F}') }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: icon('\u{1F465}') }} />
      <Tabs.Screen name="activities" options={{ title: 'My Activities', tabBarIcon: icon('\u{1F4C5}') }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('\u{1F464}') }} />
    </Tabs>
  );
}
