// mobile/src/app/onboarding.tsx
// First-run setup: profile, interests and privacy.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Banner, Button, Card, Chip, ErrorText, Field, FriendProgress, SectionTitle, Screen, Title, ToggleRow } from '../components/ui';
import { api } from '../lib/api';
import { requestDeviceLocation } from '../lib/location';
import { useSession } from '../lib/session';
import { AVATARS, CATEGORIES, colors } from '../lib/theme';

// Onboarding screen.
export default function Onboarding() {
  const { me, setMe } = useSession();
  const [nickname, setNickname] = useState(me?.profile.nickname ?? '');
  const [avatar, setAvatar] = useState(me?.profile.avatar ?? AVATARS[0]);
  const [interests, setInterests] = useState<string[]>(me?.profile.interests ?? []);
  const [availability, setAvailability] = useState(me?.privacy.availability ?? '');
  const [permission, setPermission] = useState<'unknown' | 'granted' | 'denied'>('unknown');
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Adds or removes an interest.
  const toggle = (k: string) => setInterests((xs) => (xs.includes(k) ? xs.filter((x) => x !== k) : [...xs, k]));

  // Saves everything and opens the map.
  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.updateProfile({ nickname, avatar, interests });
      setMe(await api.updatePrivacy({ availability, locationSharingEnabled: sharing, onboarded: true }));
      router.replace('/map');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Title sub="A few things so friends can find your plans.">Welcome to Orby</Title>
      <ErrorText text={error} />

      <SectionTitle>Profile</SectionTitle>
      <Card>
        <Field label="Nickname" value={nickname} onChangeText={setNickname} />
        <Text style={{ fontWeight: '700', color: colors.ink, marginBottom: 8 }}>Avatar</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {AVATARS.map((a) => (
            <Pressable key={a} onPress={() => setAvatar(a)} style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: a === avatar ? colors.primarySoft : '#fff', borderWidth: 2, borderColor: a === avatar ? colors.primary : colors.line }}>
              <Text style={{ fontSize: 24 }}>{a}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <SectionTitle>Interests</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {CATEGORIES.map((c) => <Chip key={c.key} label={`${c.icon} ${c.label}`} active={interests.includes(c.key)} onPress={() => toggle(c.key)} />)}
      </View>
      <Field label="Availability (private)" value={availability} onChangeText={setAvailability} placeholder="e.g. Weekday evenings, Sat mornings" />

      <SectionTitle>Location & privacy</SectionTitle>
      <Card>
        <Text style={{ fontWeight: '700', color: colors.ink }}>Device location permission</Text>
        <Text style={{ color: colors.muted, marginVertical: 6 }}>Used to centre the map and measure distance. This does not share your location with anyone.</Text>
        {permission === 'unknown'
          ? <Button variant="secondary" small label="Allow device location" onPress={async () => setPermission(await requestDeviceLocation())} />
          : <Banner tone={permission === 'granted' ? 'success' : 'warn'}>{permission === 'granted' ? 'Location permission granted.' : 'Permission denied - you can still use the map and list views.'}</Banner>}
        <ToggleRow label="Share my live location with friends" hint="Default OFF. You choose individual friends later on the Friends tab." value={sharing} onChange={setSharing} />
      </Card>
      <Card>
        <ToggleRow locked label="Open to New People" hint="Unlocks after 5 confirmed friends. Until then you can use everything with friends." value={false} onChange={() => {}} disabled />
        <FriendProgress count={me?.discovery.friendCount ?? 0} threshold={me?.discovery.threshold ?? 5} />
      </Card>

      <Button label="Continue to the map" loading={busy} disabled={!nickname.trim()} onPress={finish} />
    </Screen>
  );
}
