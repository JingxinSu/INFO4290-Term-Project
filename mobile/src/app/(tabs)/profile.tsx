// mobile/src/app/(tabs)/profile.tsx
// Profile tab: privacy, location, interests, blocks and sign out.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Avatar, Banner, Button, Card, Chip, ErrorText, Field, FriendProgress, SectionTitle, Screen, ToggleRow, styles } from '../../components/ui';
import { api } from '../../lib/api';
import { currentPosition, requestDeviceLocation } from '../../lib/location';
import { useLiveReload } from '../../lib/realtime';
import { useAsync, useSession } from '../../lib/session';
import { CATEGORIES, colors } from '../../lib/theme';
import type { Me } from '../../lib/types';

// Profile screen.
export default function Profile() {
  const { me, setMe, refreshMe, signOut, authMode, status } = useSession();
  // Blocked list, reloaded each time the tab is shown.
  const blocks = useAsync(() => api.blocks(), [], { onFocus: true });
  const [availability, setAvailability] = useState(me?.privacy.availability ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // Keep the field in step when my info arrives later (e.g. after a page reload).
  useEffect(() => { setAvailability(me?.privacy.availability ?? ''); }, [me?.privacy.availability]);

  // Reload when the tab is shown (once the saved login is restored).
  useFocusEffect(useCallback(() => {
    if (status !== 'signedIn') return;
    refreshMe();
  }, [status, refreshMe]));

  // Live hint: friend count or moderation may have changed the Open to New People state.
  useLiveReload(refreshMe, (e) => e.friends);

  // Nothing to show until the user is loaded.
  if (!me) return null;
  const d = me.discovery;

  // Saves a change and shows success or the error.
  const save = async (fn: () => Promise<Me>, msg?: string) => {
    setError(null);
    setSaved(null);
    try {
      setMe(await fn());
      if (msg) setSaved(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // Adds or removes an interest.
  const toggleInterest = (k: string) => {
    const next = me.profile.interests.includes(k) ? me.profile.interests.filter((x) => x !== k) : [...me.profile.interests, k];
    save(() => api.updateProfile({ interests: next }));
  };

  // On: upload my location first. Off: delete it.
  const setSharing = async (on: boolean) => {
    if (on) {
      const perm = await requestDeviceLocation();
      const p = perm === 'granted' ? await currentPosition() : null;
      if (p) await api.updateLocation(p).catch(() => {});
    } else {
      await api.clearLocation().catch(() => {});
    }
    save(() => api.updatePrivacy({ locationSharingEnabled: on }));
  };

  return (
    <Screen>
      <View style={[styles.row, { gap: 14, marginBottom: 16 }]}>
        <Avatar emoji={me.profile.avatar} size={64} ring={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { fontSize: 24 }]}>{me.profile.nickname}</Text>
          <Text style={styles.muted}>{me.privacy.email ?? ''}{authMode === 'dev' ? ' \u00B7 demo login' : ''}</Text>
        </View>
      </View>
      {me.profile.restricted ? <Banner tone="danger">Your account is restricted by moderators. You cannot create or join activities.</Banner> : null}
      <ErrorText text={error} />
      {saved ? <Banner tone="success">{saved}</Banner> : null}

      <SectionTitle>Open to New People</SectionTitle>
      <Card>
        <ToggleRow
          locked={!d.eligible}
          label="Open to New People"
          hint={d.eligible
            ? 'Two-way: you see Public activities from new people who are also open, and they can see yours. Friends Only activities stay private.'
            : `Locked until you have ${d.threshold} confirmed friends.`}
          value={d.enabled}
          disabled={!d.eligible || me.profile.restricted}
          onChange={(v) => save(() => api.updatePrivacy({ openToNewPeople: v }), v ? 'You are now open to new people.' : 'Stranger discovery turned off.')}
        />
        <FriendProgress count={d.friendCount} threshold={d.threshold} />
        {me.privacy.strangerSuspendedAt && !d.enabled ? (
          <Text style={[styles.hint, { marginTop: 8 }]}>It was switched off automatically when your friend count dropped below {d.threshold}. Turn it on again when you are ready.</Text>
        ) : null}
      </Card>

      <SectionTitle>Location</SectionTitle>
      <Card>
        <ToggleRow label="Share my live location" hint="Only friends you pick on the Friends tab can see it. New people never see your live location, even on Public activities." value={me.privacy.locationSharingEnabled} onChange={setSharing} />
      </Card>

      <SectionTitle>Interests</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {CATEGORIES.map((c) => <Chip key={c.key} label={`${c.icon} ${c.label}`} active={me.profile.interests.includes(c.key)} onPress={() => toggleInterest(c.key)} />)}
      </View>
      <Field label="Availability (private)" value={availability} onChangeText={setAvailability} onBlur={() => save(() => api.updatePrivacy({ availability }), 'Availability saved.')} placeholder="e.g. Weekday evenings" />

      <SectionTitle>Blocked</SectionTitle>
      {blocks.data?.length ? blocks.data.map((u) => (
        <Card key={u.uid} style={[styles.row, { gap: 12, paddingVertical: 10 }]}>
          <Avatar emoji={u.avatar} />
          <Text style={[styles.body, { flex: 1 }]}>{u.nickname}</Text>
          <Button small variant="ghost" label="Unblock" onPress={async () => { await api.unblock(u.uid); blocks.reload(); }} />
        </Card>
      )) : <Text style={styles.muted}>No one is blocked.</Text>}

      {me.isAdmin ? (
        <>
          <SectionTitle>Administrator</SectionTitle>
          <Button variant="secondary" label="Open moderation queue" onPress={() => router.push('/admin')} />
        </>
      ) : null}

      <View style={{ height: 24 }} />
      <Button variant="danger" label="Sign out" onPress={async () => { await signOut(); router.replace('/login'); }} />
    </Screen>
  );
}
