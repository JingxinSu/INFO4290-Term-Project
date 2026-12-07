// mobile/src/components/MapSheet.tsx
// Bottom sheet shown when a map avatar is tapped.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { api } from '../lib/api';
import { durationSince, formatWhen } from '../lib/format';
import type { HostItem, PresenceItem } from '../lib/mapModel';
import { useAsync } from '../lib/session';
import { categoryIcon, colors, joinStateMeta, presenceMeta } from '../lib/theme';
import { JoinStateTag, VisibilityTag } from './ActivityCard';
import { JoinControls } from './JoinControls';
import { Avatar, Button, Loading, Tag, styles } from './ui';

// Sheet frame with a close button.
function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <View style={{ backgroundColor: '#fff', borderRadius: 22, padding: 16, maxHeight: 460, borderWidth: 1, borderColor: colors.line, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, elevation: 8 }}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: 'absolute', right: 12, top: 10, zIndex: 2, padding: 6 }}>
        <Text style={{ fontSize: 18, color: colors.muted }}>{'\u2715'}</Text>
      </Pressable>
      {children}
    </View>
  );
}

// Bar showing how many spots are taken.
export function SpotsBar({ count, capacity, color }: { count: number; capacity: number; color: string }) {
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'hidden', marginVertical: 6 }}>
      <View style={{ width: `${Math.min(100, (count / capacity) * 100)}%`, height: 8, backgroundColor: color }} />
    </View>
  );
}


// Sheet for a friend (or me) with no activity.
export function PresenceSheet({ item, onClose }: { item: PresenceItem; onClose: () => void }) {
  const p = 'presence' in item.user ? item.user.presence : null;
  const m = p ? presenceMeta(p.category) : null;
  return (
    <Shell onClose={onClose}>
      <View style={[styles.row, { gap: 12, paddingRight: 28 }]}>
        <Avatar emoji={item.user.avatar} size={48} ring={item.isMe ? colors.primary : colors.friend} />
        <View style={{ flex: 1 }}>
          <Text style={styles.body}>{item.isMe ? 'You' : item.user.nickname}</Text>
          {p && m ? <Text style={styles.muted}>{m.icon} {m.label} at {p.placeName} {'\u00B7'} {durationSince(p.since)}</Text> : null}
          <Text style={styles.hint}>{item.isMe ? 'Only friends you share with can see this.' : 'No open activities right now.'}</Text>
        </View>
      </View>
    </Shell>
  );
}

// Sheet for an organizer. Switch between their activities.
export function HostSheet({ host, onClose, onChanged }: { host: HostItem; onClose: () => void; onChanged: () => void }) {
  const [selectedId, setSelectedId] = useState(host.primary.id);
  // Reset when a different organizer is opened.
  useEffect(() => setSelectedId(host.primary.id), [host.key, host.primary.id]);
  // Full details of the selected activity.
  const { data: a, loading, reload } = useAsync(() => api.activity(selectedId), [selectedId]);
  const summary = host.activities.find((x) => x.id === selectedId) ?? host.primary;
  const st = joinStateMeta(a?.joinState ?? summary.joinState);

  return (
    <Shell onClose={onClose}>
      <View style={[styles.row, { gap: 10, marginBottom: 8, paddingRight: 28 }]}>
        <Avatar emoji={host.owner.avatar} size={36} ring={st.color} />
        <View style={{ flex: 1 }}>
          <Text style={styles.hint}>{host.isMe ? 'You are organizing' : `Organized by ${host.owner.nickname}`}</Text>
          {host.activities.length > 1 ? <Text style={[styles.hint, { marginTop: 0 }]}>{host.activities.length} activities</Text> : null}
        </View>
      </View>

      {host.activities.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8, flexGrow: 0 }}>
          {host.activities.map((x) => {
            const s = joinStateMeta(x.joinState);
            const active = x.id === selectedId;
            return (
              <Pressable key={x.id} onPress={() => setSelectedId(x.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1.5, borderColor: active ? colors.primary : colors.line, backgroundColor: active ? colors.primarySoft : '#fff', paddingHorizontal: 10, paddingVertical: 6, marginRight: 8 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.color }} />
                <Text style={{ fontWeight: '700', color: colors.ink, fontSize: 13 }}>{categoryIcon(x.category)} {x.title}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {!a && loading ? <Loading /> : null}
      {a ? (
        <ScrollView style={{ flexGrow: 0 }}>
          <Text style={[styles.title, { fontSize: 20 }]}>{categoryIcon(a.category)} {a.title}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
            <JoinStateTag state={a.joinState} />
            <VisibilityTag visibility={a.visibility} />
            {a.via === 'stranger' ? <Tag label="New people" color={colors.stranger} bg={colors.strangerSoft} /> : null}
          </View>
          <Text style={[styles.muted, { marginTop: 8 }]}>{formatWhen(a.startTime)} {'\u00B7'} {a.durationMinutes} min</Text>
          <Text style={styles.muted}>{a.areaName}{a.distanceKm != null ? ` \u00B7 ${a.distanceKm} km away` : ''}</Text>
          <SpotsBar count={a.participantCount} capacity={a.capacity} color={st.color} />
          <Text style={[styles.body, { fontSize: 14 }]}>
            {a.participantCount}/{a.capacity} going {'\u00B7'} {a.spotsLeft === 0 ? 'no spots left' : `${a.spotsLeft} spot${a.spotsLeft === 1 ? '' : 's'} left`}
          </Text>
          <Text style={[styles.hint, { marginBottom: 6 }]}>
            {st.hint} {a.visibility === 'public' ? 'Public: friends, plus new people who are also open.' : `Friends Only: visible to ${host.isMe ? 'your' : `${a.owner.nickname}'s`} friends.`}
          </Text>
          {a.description ? <Text style={[styles.muted, { marginBottom: 10 }]} numberOfLines={3}>{a.description}</Text> : null}
          <JoinControls a={a} onChanged={async () => { await reload(); onChanged(); }} />
          <Button variant="ghost" small label={a.isOwner ? 'Manage activity' : 'View full details'} onPress={() => router.push(`/activity/${a.id}`)} />
        </ScrollView>
      ) : null}
    </Shell>
  );
}
