// mobile/src/app/(tabs)/map.tsx
// Map Home: map or list, Friends/Explore, filters and sheets.
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActivityCard } from '../../components/ActivityCard';
import { HostSheet, PresenceSheet } from '../../components/MapSheet';
import { OrbyMap } from '../../components/OrbyMap';
import { Banner, Chip, Empty, ErrorText, FriendProgress, styles } from '../../components/ui';
import { api } from '../../lib/api';
import { currentPosition, lastKnownPosition, locateDevice } from '../../lib/location';
import { buildMapItems, type MapItem } from '../../lib/mapModel';
import { realtime, shouldPoll, useLiveReload } from '../../lib/realtime';
import { useSession } from '../../lib/session';
import { CATEGORIES, DEFAULT_CENTER, JOIN_STATES, colors } from '../../lib/theme';
import type { Feed, FriendLocation, LatLng } from '../../lib/types';

// Without live updates (stream down), refresh the map every 60 s while the app is on screen.
// Each refresh costs Firestore reads, and the Spark plan allows 50,000 reads per day.
const POLL_MS = 60_000;
// With live updates, still refresh every 5 min: catches activities that end with time
// and friends' live locations, which the stream does not announce.
const LIVE_SAFETY_MS = 5 * 60_000;

// Map Home screen.
export default function MapHome() {
  const { me, refreshMe, status } = useSession();
  const [mode, setMode] = useState<'friends' | 'explore'>('friends');
  const [category, setCategory] = useState<string | undefined>();
  const [view, setView] = useState<'map' | 'list'>('map');
  const [feed, setFeed] = useState<Feed | null>(null);
  const [friends, setFriends] = useState<FriendLocation[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [center, setCenter] = useState<LatLng>(me?.location ?? DEFAULT_CENTER);
  const [error, setError] = useState<string | null>(null);
  // Fit the map once per mode/category, not on every poll.
  const [fitKey, setFitKey] = useState<string | null>(null);
  // My position, sent with the feed for distances (even with sharing OFF; not saved).
  // A ref, so a new position does not reload the feed by itself.
  const origin = useRef<LatLng | null>(null);
  // When the screen opened, to time the first feed (NFR-01).
  const openedAt = useRef(Date.now());
  const timed = useRef(false);
  // When the last refresh finished (for the 5-minute safety refresh).
  const loadedAt = useRef(0);

  // Loads the feed and friend locations.
  const load = useCallback(async () => {
    // Wait until the saved login is restored.
    if (status !== 'signedIn') return;
    try {
      const [f, locs] = await Promise.all([api.feed(mode, { category, ...(origin.current ?? {}) }), api.friendLocations()]);
      setFeed(f);
      setFriends(locs);
      setError(null);
      setFitKey(`${mode}-${category ?? 'all'}`);
      loadedAt.current = Date.now();
      // Dev builds only: log how long the first activities took to arrive.
      if (__DEV__ && !timed.current) {
        timed.current = true;
        console.log(`[perf] first feed: ${Date.now() - openedAt.current} ms, ${f.activities.length} activities`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [mode, category, status]);
  // One refresh at a time; hints that arrive during a refresh cause one more, never overlapping requests.
  // Reload on a live hint (activity, friendship, block, privacy...), one load at a time.
  const refresh = useLiveReload(load, (e) => e.feed || e.activities.length > 0);

  // Load when the screen is shown, then poll.
  useFocusEffect(useCallback(() => {
    let active = true;
    (async () => {
      // Use the last known position (fast). If there is none, ask the GPS in the
      // background; the next refresh uses it. No permission prompt here.
      if (!origin.current) {
        origin.current = await lastKnownPosition();
        if (!origin.current) currentPosition().then((p) => { if (p) origin.current = p; });
      }
      if (active) refresh();
    })();
    // Skip refreshes while the app (or browser tab) is in the background.
    // Poll every 60 s only when live updates are not connected (fallback).
    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (shouldPoll({ connected: realtime.isConnected(), lastLoadedAt: loadedAt.current, now: Date.now(), safetyMs: LIVE_SAFETY_MS })) refresh();
    }, POLL_MS);
    return () => { active = false; clearInterval(timer); };
  }, [refresh]));

  // Markers built from the feed.
  const items = useMemo(
    () => buildMapItems({ activities: feed?.activities ?? [], friends, me, mode }),
    [feed, friends, me, mode],
  );
  // The marker whose sheet is open.
  const selected = items.find((i) => i.key === selectedKey) ?? null;

  // Switch Friends/Explore and close the sheet.
  const switchMode = (m: 'friends' | 'explore') => { setMode(m); setSelectedKey(null); };

  // Center on my location (asks for permission the first time); upload it if sharing is on.
  const locateMe = async () => {
    const result = await locateDevice();
    if (!('position' in result)) {
      if (Platform.OS === 'web') { setError(result.problem); return; }
      // On a phone: say why, with a shortcut to Settings when only Settings can fix it.
      Alert.alert('Location unavailable', `${result.problem} The map shows the default area until then.`, result.openSettings
        ? [{ text: 'Not now', style: 'cancel' }, { text: 'Open Settings', onPress: () => { Linking.openSettings().catch(() => {}); } }]
        : [{ text: 'OK' }]);
      return;
    }
    const p = result.position;
    setError(null);
    setCenter(p);
    origin.current = p;
    refresh();
    if (me?.privacy.locationSharingEnabled) { await api.updateLocation(p).catch(() => {}); refreshMe(); }
  };

  // Open the sheet for a tapped avatar.
  const onItem = (item: MapItem) => {
    if (item.kind === 'host' || item.kind === 'presence') setSelectedKey(item.key);
  };

  // Numbers for the info line.
  const d = feed?.discovery ?? me?.discovery;
  const hosts = items.filter((i) => i.kind === 'host').length;
  const joinable = (feed?.activities ?? []).filter((a) => (a.joinState === 'open' || a.joinState === 'ask') && !a.isOwner && !a.joined).length;
  // True when Explore is locked for this user.
  const locked = mode === 'explore' && !!feed?.exploreLocked;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {view === 'map' ? (
        <View style={{ flex: 1 }}>
          <OrbyMap center={center} zoom={12.5} items={items} selectedKey={selectedKey} fitKey={fitKey} onItemPress={onItem} onMapPress={() => setSelectedKey(null)} />
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: 150, paddingHorizontal: 16, paddingBottom: 100 }}>
          {(feed?.activities ?? []).map((a) => <ActivityCard key={a.id} activity={a} onPress={() => router.push(`/activity/${a.id}`)} />)}
          {feed && feed.activities.length === 0 && !locked ? <Empty text="No activities here yet. Create one!" /> : null}
        </ScrollView>
      )}

      <SafeAreaView edges={['top']} style={{ position: 'absolute', top: 0, left: 0, right: 0 }} pointerEvents="box-none">
        <View style={{ paddingHorizontal: 14, paddingTop: 8 }} pointerEvents="box-none">
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderRadius: 999, padding: 4, borderWidth: 1, borderColor: colors.line }}>
              {(['friends', 'explore'] as const).map((m) => (
                <Pressable key={m} onPress={() => switchMode(m)} style={{ paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999, backgroundColor: mode === m ? (m === 'explore' ? colors.stranger : colors.friend) : 'transparent' }}>
                  <Text style={{ fontWeight: '800', color: mode === m ? '#fff' : colors.ink }}>{m === 'friends' ? 'Friends' : `Explore${d?.active ? '' : ' \u{1F512}'}`}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={() => setView(view === 'map' ? 'list' : 'map')} style={{ backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: colors.line }}>
              <Text style={{ fontWeight: '700', color: colors.primary }}>{view === 'map' ? 'List' : 'Map'}</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
            <Chip label="All" active={!category} onPress={() => setCategory(undefined)} />
            {CATEGORIES.map((c) => <Chip key={c.key} label={`${c.icon} ${c.label}`} active={category === c.key} onPress={() => setCategory(category === c.key ? undefined : c.key)} />)}
          </ScrollView>
          {feed && !locked ? (
            <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 6 }}>
              <Text style={{ fontSize: 13, color: colors.ink, fontWeight: '600' }}>
                {mode === 'friends'
                  ? `${hosts} organizing \u00B7 ${joinable} you can join`
                  : `${feed.activities.length} public activit${feed.activities.length === 1 ? 'y' : 'ies'} from new people nearby`}
              </Text>
            </View>
          ) : null}
          {locked && d ? (
            <View style={[styles.card, { marginTop: 4 }]}>
              <Text style={styles.body}>{'\u{1F512}'} Explore is locked</Text>
              {d.eligible ? (
                <>
                  <Text style={[styles.hint, { marginBottom: 8 }]}>Turn on Open to New People in Profile. Discovery is two-way: you only see new people who are open too, and they see your Public activities.</Text>
                  <Chip label="Open Profile" active onPress={() => router.push('/profile')} />
                </>
              ) : (
                <>
                  <Text style={[styles.hint, { marginBottom: 8 }]}>Explore unlocks at {d.threshold} confirmed friends. Pending requests do not count.</Text>
                  <FriendProgress count={d.friendCount} threshold={d.threshold} />
                  <View style={{ marginTop: 8 }}><Chip label="Find friends" active onPress={() => router.push('/friends')} /></View>
                </>
              )}
            </View>
          ) : null}
          <ErrorText text={error} />
        </View>
      </SafeAreaView>

      <View style={{ position: 'absolute', left: 14, right: 14, bottom: 16 }} pointerEvents="box-none">
        {view === 'map' && selected?.kind === 'host' ? (
          <HostSheet host={selected} onClose={() => setSelectedKey(null)} onChanged={refresh} />
        ) : null}
        {view === 'map' && selected?.kind === 'presence' ? <PresenceSheet item={selected} onClose={() => setSelectedKey(null)} /> : null}
        {!selected || view === 'list' ? (
          <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'flex-end' }]} pointerEvents="box-none">
            {view === 'map' ? (
              <View style={{ backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', flexWrap: 'wrap', gap: 10, maxWidth: 230 }}>
                {(['open', 'ask', 'full', 'closed'] as const).map((s) => <Legend key={s} color={JOIN_STATES[s].color} label={JOIN_STATES[s].label} />)}
              </View>
            ) : <View />}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {view === 'map' ? <RoundButton label={'\u{1F4CD}'} onPress={locateMe} light /> : null}
              <RoundButton label="+" onPress={() => router.push({ pathname: '/create', params: { lat: String(center.lat), lng: String(center.lng) } })} />
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

// One status colour in the legend.
function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={[styles.row, { gap: 4 }]}>
      <View style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 3, borderColor: color }} />
      <Text style={{ fontSize: 12, color: colors.ink }}>{label}</Text>
    </View>
  );
}

// Round floating button.
function RoundButton({ label, onPress, light }: { label: string; onPress: () => void; light?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: light ? '#fff' : colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: light ? 1 : 0, borderColor: colors.line, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 6, elevation: 5 }}>
      <Text style={{ fontSize: light ? 22 : 30, color: '#fff', fontWeight: '700', marginTop: light ? 0 : -2 }}>{label}</Text>
    </Pressable>
  );
}
