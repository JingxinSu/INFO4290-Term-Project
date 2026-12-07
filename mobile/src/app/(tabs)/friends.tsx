// mobile/src/app/(tabs)/friends.tsx
// Friends tab: search, requests, friends and location sharing.
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Avatar, Banner, Button, Card, Empty, ErrorText, Field, FriendProgress, SectionTitle, Screen, Title, styles } from '../../components/ui';
import { api } from '../../lib/api';
import { confirm } from '../../lib/confirm';
import { useLiveReload } from '../../lib/realtime';
import { useAsync, useSession } from '../../lib/session';
import { colors } from '../../lib/theme';
import type { PublicProfile, SearchResult } from '../../lib/types';

// Friends screen.
export default function Friends() {
  const { me, refreshMe } = useSession();
  // Reloads each time the tab is shown.
  const { data, error, reload } = useAsync(() => api.friends(), [], { onFocus: true });
  // Live hint (new request, accepted, removed, blocked): reload, one request at a time.
  useLiveReload(reload, (e) => e.friends);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);


  // Runs an action, then reloads lists, my info and search results.
  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
      await Promise.all([reload(), refreshMe()]);
      if (results && q.trim().length >= 2) setResults(await api.searchUsers(q));
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    }
  };

  // Searches users.
  const search = async () => {
    setActionError(null);
    try { setResults(await api.searchUsers(q)); } catch (e) { setActionError(e instanceof Error ? e.message : String(e)); }
  };

  // Friend count and Open to New People state.
  const d = data?.discovery ?? me?.discovery;
  // Asks first. Warns if Open to New People will turn off.
  const removeFriend = async (f: PublicProfile) => {
    const willLock = d && d.enabled && d.friendCount - 1 < d.threshold;
    const msg = willLock
      ? `You will drop below ${d!.threshold} friends. Open to New People will switch OFF and your Public activities stop reaching new people until you re-enable it.`
      : 'They will no longer see your Friends Only activities or your location.';
    if (await confirm(`Remove ${f.nickname}?`, msg, 'Remove')) run(() => api.unfriend(f.uid));
  };

  return (
    <Screen>
      <Title sub="Only confirmed, two-way friendships count.">Friends</Title>
      <ErrorText text={error ?? actionError} />

      {d ? (
        <Card style={{ backgroundColor: d.eligible ? colors.friendSoft : colors.primarySoft, borderColor: 'transparent' }}>
          <Text style={styles.body}>{d.friendCount} confirmed friend{d.friendCount === 1 ? '' : 's'}</Text>
          <Text style={[styles.hint, { marginBottom: 10 }]}>
            {d.eligible
              ? d.enabled ? 'Open to New People is ON. You can discover Public activities from new people.' : 'Open to New People is unlocked. Turn it on in Profile when you are ready.'
              : `Add ${d.remaining} more to unlock Open to New People. Pending requests do not count.`}
          </Text>
          <FriendProgress count={d.friendCount} threshold={d.threshold} />
        </Card>
      ) : null}

      <SectionTitle>Find people</SectionTitle>
      <Field label="Search by nickname or exact email" value={q} onChangeText={setQ} onSubmitEditing={search} autoCapitalize="none" placeholder="e.g. Zoe or zoe@orby.demo" returnKeyType="search" />
      <Button variant="secondary" small label="Search" onPress={search} disabled={q.trim().length < 2} />
      {results?.map((u) => (
        <PersonRow key={u.uid} user={u}>
          {u.relation === 'friend' ? <Text style={styles.hint}>Friends</Text>
            : u.relation === 'requested' ? <Text style={styles.hint}>Requested</Text>
            : <Button small label={u.relation === 'incoming' ? 'Accept' : 'Add'} onPress={() => run(() => api.sendFriendRequest(u.uid))} />}
        </PersonRow>
      ))}
      {results && results.length === 0 ? <Empty text="No one found." /> : null}

      {data?.incoming.length ? <SectionTitle>Requests for you</SectionTitle> : null}
      {data?.incoming.map((r) => (
        <PersonRow key={r.requestId} user={r.user}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button small label="Accept" onPress={() => run(() => api.respondFriendRequest(r.requestId, 'accept'))} />
            <Button small variant="ghost" label="Decline" onPress={() => run(() => api.respondFriendRequest(r.requestId, 'reject'))} />
          </View>
        </PersonRow>
      ))}

      {data?.outgoing.length ? <SectionTitle>Sent (pending)</SectionTitle> : null}
      {data?.outgoing.map((r) => (
        <PersonRow key={r.requestId} user={r.user}>
          <Button small variant="ghost" label="Cancel" onPress={() => run(() => api.respondFriendRequest(r.requestId, 'cancel'))} />
        </PersonRow>
      ))}

      <SectionTitle>Your friends</SectionTitle>
      {me && !me.privacy.locationSharingEnabled ? <Banner tone="info">Location sharing is OFF in Profile, so no friend can see your location even if enabled below.</Banner> : null}
      {data?.friends.map((f) => (
        <Card key={f.uid}>
          <View style={[styles.row, { gap: 12 }]}>
            <Avatar emoji={f.avatar} />
            <View style={{ flex: 1 }}>
              <Text style={styles.body}>{f.nickname}</Text>
              <Text style={styles.hint}>{f.interests.join(', ') || 'No interests yet'}</Text>
            </View>
            <Button small variant="ghost" label="Remove" onPress={() => removeFriend(f)} />
            <Button small variant="ghost" label="Block" onPress={async () => {
              if (await confirm(`Block ${f.nickname}?`, 'You will no longer see each other or each other\'s activities. This also removes the friendship.', 'Block')) run(() => api.block(f.uid));
            }} />
          </View>
          <View style={[styles.row, { marginTop: 8, justifyContent: 'space-between' }]}>
            <Text style={styles.hint}>Share my live location with {f.nickname}</Text>
            <Switch value={f.sharingMyLocation} onValueChange={(v) => run(() => api.setLocationShare(f.uid, v))} trackColor={{ true: colors.friend, false: colors.line }} thumbColor="#fff" />
          </View>
        </Card>
      ))}
      {data && data.friends.length === 0 ? <Empty text="No friends yet. Search above to add some." /> : null}
    </Screen>
  );
}

// Avatar and name, with buttons on the right.
function PersonRow({ user, children }: { user: PublicProfile; children: React.ReactNode }) {
  return (
    <Card style={[styles.row, { gap: 12, paddingVertical: 10 }]}>
      <Avatar emoji={user.avatar} />
      <Text style={[styles.body, { flex: 1 }]}>{user.nickname}</Text>
      {children}
    </Card>
  );
}
