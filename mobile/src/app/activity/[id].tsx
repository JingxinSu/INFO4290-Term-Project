// mobile/src/app/activity/[id].tsx
// Activity details: info, organizer tools, join and safety.
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { JoinStateTag, VisibilityTag, ViaTag } from '../../components/ActivityCard';
import { JoinControls } from '../../components/JoinControls';
import { SpotsBar } from '../../components/MapSheet';
import { OrbyMap } from '../../components/OrbyMap';
import { Avatar, Banner, Button, Card, Chip, ErrorText, Loading, SectionTitle, Screen, styles } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { confirm, notify } from '../../lib/confirm';
import { formatWhen } from '../../lib/format';
import { useLiveReload } from '../../lib/realtime';
import { useAsync } from '../../lib/session';
import { categoryIcon, categoryLabel, colors, joinStateMeta, viaColor } from '../../lib/theme';

// Report reasons (same list as the server).
const REASONS = ['spam', 'harassment', 'unsafe', 'inappropriate', 'fake', 'other'];

// Activity details screen.
export default function ActivityDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data: a, error, loading, reload, setData } = useAsync(() => api.activity(id), [id]);
  // True when a live update finds the activity is no longer visible (hidden, blocked, unfriended...).
  const [gone, setGone] = useState(false);
  // Reload on a live hint; a 404 means it was hidden or I lost access.
  const liveLoad = useCallback(async () => {
    try {
      setData(await api.activity(id));
      setGone(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setGone(true);
    }
  }, [id, setData]);
  useLiveReload(liveLoad, (e) => e.feed || e.activities.includes(id));
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // What is being reported: the activity, its organizer, or nothing.
  const [reporting, setReporting] = useState<'activity' | 'user' | null>(null);

  // Runs an action, then reloads (or runs `after`).
  const act = async (key: string, fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      after ? after() : await reload();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
      await reload();
    } finally {
      setBusy(null);
    }
  };

  if (gone) return <Screen><Banner tone="info">This activity is no longer available.</Banner></Screen>;
  if (loading && !a) return <Screen><Loading /></Screen>;
  if (!a) return <Screen><ErrorText text={error ?? 'Activity not found'} /></Screen>;

  // Exact pin for participants, approximate area for others.
  const point = a.exactLocation ?? a.approxLocation;
  const color = viaColor(a.via);

  return (
    <Screen>
      <Stack.Screen options={{ title: categoryLabel(a.category) }} />
      <View style={[styles.row, { gap: 14, marginBottom: 12 }]}>
        <View style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 30 }}>{categoryIcon(a.category)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { fontSize: 22 }]}>{a.title}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
            <JoinStateTag state={a.joinState} />
            <VisibilityTag visibility={a.visibility} />
            <ViaTag via={a.via} />
          </View>
        </View>
      </View>

      <ErrorText text={actionError} />
      {a.status === 'cancelled' ? <Banner tone="danger">This activity was cancelled by the organizer.</Banner> : null}
      {a.hidden ? <Banner tone="danger">Hidden by moderators. Only you can see it.</Banner> : null}
      {a.reachNote ? <Banner tone="warn">{a.reachNote}</Banner> : null}

      <Card>
        <Info label="When" value={`${formatWhen(a.startTime)} \u00B7 ${a.durationMinutes} min`} />
        <Info label="Where" value={`${a.areaName}${a.distanceKm != null ? ` \u00B7 ${a.distanceKm} km away` : ''}`} />
        <Info label="Going" value={`${a.participantCount}/${a.capacity} \u00B7 ${a.spotsLeft} spot${a.spotsLeft === 1 ? '' : 's'} left`} />
        <SpotsBar count={a.participantCount} capacity={a.capacity} color={joinStateMeta(a.joinState).color} />
        <Info label="Joining" value={`${joinStateMeta(a.joinState).label} - ${joinStateMeta(a.joinState).hint}`} />
        <Info label="Organizer" value={`${a.owner.avatar} ${a.owner.nickname}`} />
        {a.description ? <Text style={[styles.muted, { marginTop: 8 }]}>{a.description}</Text> : null}
      </Card>

      <View style={{ height: 180, borderRadius: 16, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: colors.line }}>
        <OrbyMap center={point} zoom={14} items={[{ kind: 'pin', key: a.id, lat: point.lat, lng: point.lng, emoji: categoryIcon(a.category), color }]} />
      </View>
      {a.exactLocation
        ? <Banner tone="success">Meeting point: {a.meetingPoint || 'see map pin'}</Banner>
        : <Banner tone="info">The map shows an approximate area. The exact meeting point appears after you join.</Banner>}

      <SectionTitle>Who is going</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
        {a.participants.map((p) => (
          <View key={p.uid} style={{ alignItems: 'center', width: 60 }}>
            <Avatar emoji={p.avatar} size={44} />
            <Text style={[styles.hint, { textAlign: 'center' }]} numberOfLines={1}>{p.nickname}</Text>
          </View>
        ))}
      </View>

      {a.isOwner ? (
        <Card>
          <Text style={styles.body}>Organizer tools</Text>
          <Text style={[styles.hint, { marginBottom: 10 }]}>Each activity has its own visibility. Public never exposes your live location.</Text>
          <View style={{ flexDirection: 'row', marginBottom: 6 }}>
            <Chip label="Friends Only" active={a.visibility === 'friends_only'} color={colors.friend} onPress={() => act('vis', () => api.updateActivity(a.id, { visibility: 'friends_only' }))} />
            <Chip label="Public" active={a.visibility === 'public'} onPress={() => act('vis', () => api.updateActivity(a.id, { visibility: 'public' }))} />
          </View>
          <Text style={[styles.hint, { marginBottom: 6 }]}>How people join</Text>
          <View style={{ flexDirection: 'row', marginBottom: 6 }}>
            <Chip label="Open to Join" active={a.joinPolicy === 'open'} color={joinStateMeta('open').color} onPress={() => act('policy', () => api.updateActivity(a.id, { joinPolicy: 'open' }))} />
            <Chip label="Ask to Join" active={a.joinPolicy === 'approval'} color={joinStateMeta('ask').color} onPress={() => act('policy', () => api.updateActivity(a.id, { joinPolicy: 'approval' }))} />
          </View>
          {a.status !== 'cancelled' ? (
            <Button variant="secondary" label={a.closed ? 'Reopen to new people' : 'Stop accepting new people'} loading={busy === 'close'} style={{ marginBottom: 8 }}
              onPress={() => act('close', () => api.updateActivity(a.id, { closed: !a.closed }))} />
          ) : null}
          {a.pendingRequests.length ? (
            <>
              <SectionTitle>Join requests</SectionTitle>
              {a.pendingRequests.map((r) => (
                <View key={r.user.uid} style={[styles.row, { gap: 10, paddingVertical: 6 }]}>
                  <Avatar emoji={r.user.avatar} size={36} />
                  <Text style={[styles.body, { flex: 1 }]}>{r.user.nickname}</Text>
                  <Button small label="Approve" loading={busy === `ok-${r.user.uid}`} onPress={() => act(`ok-${r.user.uid}`, () => api.respondJoinRequest(a.id, r.user.uid, 'approve'))} />
                  <Button small variant="ghost" label="Decline" onPress={() => act(`no-${r.user.uid}`, () => api.respondJoinRequest(a.id, r.user.uid, 'decline'))} />
                </View>
              ))}
            </>
          ) : null}
          {a.status !== 'cancelled' ? (
            <Button variant="danger" label="Cancel activity" loading={busy === 'cancel'} onPress={async () => {
              if (await confirm('Cancel activity?', 'Participants will see it as cancelled.', 'Cancel activity')) act('cancel', () => api.cancelActivity(a.id));
            }} />
          ) : null}
        </Card>
      ) : (
        <>
          <JoinControls a={a} onChanged={reload} />

          <SectionTitle>Safety</SectionTitle>
          {reporting ? (
            <Card>
              <Text style={[styles.body, { marginBottom: 8 }]}>
                {reporting === 'user' ? `Why are you reporting ${a.owner.nickname}?` : 'Why are you reporting this activity?'}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {REASONS.map((r) => (
                  <Chip key={r} label={r} onPress={() => act('report',
                    () => (reporting === 'user' ? api.report('user', a.owner.uid, r) : api.report('activity', a.id, r)),
                    () => { setReporting(null); notify('Report sent', 'Thanks. A moderator will review it.'); })} />
                ))}
              </View>
              <Button variant="ghost" small label="Never mind" onPress={() => setReporting(null)} />
            </Card>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button variant="secondary" small label="Report activity" onPress={() => setReporting('activity')} style={{ flex: 1 }} />
                <Button variant="secondary" small label={`Report ${a.owner.nickname}`} onPress={() => setReporting('user')} style={{ flex: 1 }} />
              </View>
              <Button variant="danger" small label={`Block ${a.owner.nickname}`} loading={busy === 'block'} onPress={async () => {
                if (await confirm(`Block ${a.owner.nickname}?`, 'You will no longer see each other or each other\'s activities. This also removes the friendship.', 'Block')) {
                  act('block', () => api.block(a.owner.uid), () => router.back());
                }
              }} />
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

// One label/value row.
function Info({ label, value }: { label: string; value: string }) {
  return (
    <View style={[styles.row, { paddingVertical: 4 }]}>
      <Text style={{ width: 90, color: colors.muted, fontWeight: '600' }}>{label}</Text>
      <Text style={{ flex: 1, color: colors.ink, fontSize: 15 }}>{value}</Text>
    </View>
  );
}
