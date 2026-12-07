// mobile/src/components/ActivityCard.tsx
// Activity card for lists, plus status tags.
import { Pressable, Text, View } from 'react-native';
import { formatWhen } from '../lib/format';
import { categoryIcon, colors, joinStateMeta, viaColor } from '../lib/theme';
import type { ActivitySummary } from '../lib/types';
import { Tag, styles } from './ui';

// Friends Only / Public tag.
export function VisibilityTag({ visibility }: { visibility: string }) {
  return visibility === 'public'
    ? <Tag label="Public" color={colors.primary} bg={colors.primarySoft} />
    : <Tag label="Friends Only" color="#0B7A66" bg={colors.friendSoft} />;
}

// Open / Ask / Full / Closed tag.
export function JoinStateTag({ state }: { state: string }) {
  const st = joinStateMeta(state);
  return <Tag label={st.label} color={st.color} bg={st.soft} />;
}

// "New people" or "Yours" tag.
export function ViaTag({ via }: { via: string }) {
  if (via === 'stranger') return <Tag label="New people" color={colors.stranger} bg={colors.strangerSoft} />;
  if (via === 'owner') return <Tag label="Yours" color={colors.primary} bg={colors.primarySoft} />;
  return null;
}

// Tappable activity summary.
export function ActivityCard({ activity, onPress }: { activity: ActivitySummary; onPress: () => void }) {
  const a = activity;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.card, { flexDirection: 'row', gap: 12, opacity: pressed ? 0.85 : 1 }]}>
      <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: viaColor(a.via), opacity: a.joinState === 'cancelled' || a.joinState === 'ended' ? 0.45 : 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 24 }}>{categoryIcon(a.category)}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.body} numberOfLines={1}>{a.title}</Text>
        <Text style={styles.hint}>{formatWhen(a.startTime)} {'\u00B7'} {a.areaName}{a.distanceKm != null ? ` \u00B7 ${a.distanceKm} km` : ''}</Text>
        <Text style={styles.hint}>{a.owner.avatar} {a.owner.nickname} {'\u00B7'} {a.participantCount}/{a.capacity} going{a.spotsLeft > 0 && (a.joinState === 'open' || a.joinState === 'ask') ? ` \u00B7 need ${a.spotsLeft}` : ''}</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <JoinStateTag state={a.joinState} />
          <VisibilityTag visibility={a.visibility} />
          <ViaTag via={a.via} />
          {a.joined && !a.isOwner ? <Tag label="Joined" color="#0B7A66" bg={colors.friendSoft} /> : null}
          {a.isOwner && a.pendingRequestCount ? <Tag label={`${a.pendingRequestCount} request${a.pendingRequestCount === 1 ? '' : 's'}`} color="#9A5B00" bg={colors.warnSoft} /> : null}
          {a.hidden ? <Tag label="Hidden by moderators" color={colors.danger} bg="#FDECEC" /> : null}
        </View>
      </View>
    </Pressable>
  );
}
