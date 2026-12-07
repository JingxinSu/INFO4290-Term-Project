// mobile/src/app/index.tsx
// Start screen: sends the user to the right place.
import { Redirect } from 'expo-router';
import { Loading, Screen } from '../components/ui';
import { useSession } from '../lib/session';

// Login -> Onboarding -> Map.
export default function Index() {
  const { status, me } = useSession();
  if (status === 'loading') return <Screen><Loading /></Screen>;
  if (status === 'signedOut' || !me) return <Redirect href="/login" />;
  if (!me.privacy.onboarded) return <Redirect href="/onboarding" />;
  return <Redirect href="/map" />;
}
