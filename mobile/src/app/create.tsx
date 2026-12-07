// mobile/src/app/create.tsx
// Create activity form.
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { OrbyMap } from '../components/OrbyMap';
import { Banner, Button, Card, Chip, ErrorText, Field, SectionTitle, Screen, styles } from '../components/ui';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { CATEGORIES, DEFAULT_CENTER, JOIN_STATES, categoryIcon, colors } from '../lib/theme';
import type { LatLng } from '../lib/types';

// Choices shown in the form.
const DAYS = [{ label: 'Today', add: 0 }, { label: 'Tomorrow', add: 1 }, { label: 'In 2 days', add: 2 }, { label: 'In 3 days', add: 3 }, { label: 'Next week', add: 7 }];
const DURATIONS = [30, 60, 90, 120, 180];
const RADII = [2, 5, 10, 20];

// Next full hour, e.g. "18:00".
function nextHour() {
  const d = new Date(Date.now() + 3_600_000);
  return `${String(d.getHours()).padStart(2, '0')}:00`;
}

// Create activity screen.
export default function CreateActivity() {
  const { me } = useSession();
  const params = useLocalSearchParams<{ lat?: string; lng?: string }>();
  // First pin position: from the map, my location, or the default.
  const start = useMemo<LatLng>(() => {
    const lat = Number(params.lat); const lng = Number(params.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : me?.location ?? DEFAULT_CENTER;
  }, [params.lat, params.lng, me?.location]);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('sports');
  const [description, setDescription] = useState('');
  const [day, setDay] = useState(0);
  const [time, setTime] = useState(nextHour());
  const [duration, setDuration] = useState(60);
  const [areaName, setAreaName] = useState('');
  const [location, setLocation] = useState<LatLng>(start);
  const [radiusKm, setRadiusKm] = useState(5);
  const [capacity, setCapacity] = useState(4);
  const [visibility, setVisibility] = useState<'friends_only' | 'public'>('friends_only');
  const [joinPolicy, setJoinPolicy] = useState<'open' | 'approval'>('open');
  const [meetingPoint, setMeetingPoint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start date from the chosen day and the "HH:MM" time.
  const startTime = useMemo(() => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    const d = new Date();
    d.setDate(d.getDate() + DAYS[day].add);
    d.setHours(Number(m[1]), Number(m[2]), 0, 0);
    return d;
  }, [day, time]);

  // Form errors, checked before sending.
  const problems = [
    title.trim().length < 3 && 'Title needs at least 3 characters',
    areaName.trim().length < 2 && 'Add an approximate area name',
    !startTime && 'Time must look like 18:30',
    startTime && startTime.getTime() < Date.now() - 5 * 60_000 && 'Start time is in the past',
  ].filter(Boolean) as string[];

  // Sends the form, then opens the new activity.
  const submit = async () => {
    if (problems.length || !startTime) { setError(problems.join('. ')); return; }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createActivity({
        title: title.trim(), category, description: description.trim(), startTime: startTime.toISOString(), durationMinutes: duration,
        areaName: areaName.trim(), radiusKm, capacity, visibility, joinPolicy, location, meetingPoint: meetingPoint.trim(),
      });
      router.replace(`/activity/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const d = me?.discovery;
  return (
    <Screen>
      <ErrorText text={error} />
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Badminton after class" maxLength={60} />
      <Text style={styles.label}>Category</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
        {CATEGORIES.map((c) => <Chip key={c.key} label={`${c.icon} ${c.label}`} active={category === c.key} onPress={() => setCategory(c.key)} />)}
      </View>
      <Field label="Description" value={description} onChangeText={setDescription} multiline placeholder="What should people know?" maxLength={500} />

      <SectionTitle>When</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {DAYS.map((x, i) => <Chip key={x.label} label={x.label} active={day === i} onPress={() => setDay(i)} />)}
      </View>
      <Field label="Start time (24h)" value={time} onChangeText={setTime} placeholder="18:30" keyboardType="numbers-and-punctuation" />
      <Text style={styles.label}>Duration</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {DURATIONS.map((m) => <Chip key={m} label={m < 60 ? `${m} min` : `${m / 60} h`} active={duration === m} onPress={() => setDuration(m)} />)}
      </View>

      <SectionTitle>Where</SectionTitle>
      <Field label="Approximate area (shown publicly)" value={areaName} onChangeText={setAreaName} placeholder="e.g. KPU Surrey" maxLength={60} />
      <Text style={[styles.hint, { marginBottom: 6 }]}>Tap the map to place the pin. Others see a rounded location; the exact pin and meeting point are only shown to people who join.</Text>
      <View style={{ height: 220, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: colors.line, marginBottom: 12 }}>
        <OrbyMap center={start} zoom={14} onMapPress={setLocation}
          items={[{ kind: 'pin', key: 'pick', lat: location.lat, lng: location.lng, emoji: categoryIcon(category), color: colors.primary }]} />
      </View>
      <Field label="Meeting point (private, for participants)" value={meetingPoint} onChangeText={setMeetingPoint} placeholder="e.g. Library 2nd floor" maxLength={120} />
      <Text style={styles.label}>Visible radius for new people</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {RADII.map((r) => <Chip key={r} label={`${r} km`} active={radiusKm === r} onPress={() => setRadiusKm(r)} />)}
      </View>

      <SectionTitle>Group size</SectionTitle>
      <Card style={[styles.row, { justifyContent: 'space-between' }]}>
        <Text style={styles.body}>Capacity (including you)</Text>
        <View style={[styles.row, { gap: 14 }]}>
          <Stepper label="-" onPress={() => setCapacity(Math.max(2, capacity - 1))} />
          <Text style={[styles.body, { fontSize: 20, minWidth: 28, textAlign: 'center' }]}>{capacity}</Text>
          <Stepper label="+" onPress={() => setCapacity(Math.min(50, capacity + 1))} />
        </View>
      </Card>

      <SectionTitle>Who can see it</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
        <VisOption title="Friends Only" body="Only your confirmed friends." active={visibility === 'friends_only'} color={colors.friend} onPress={() => setVisibility('friends_only')} />
        <VisOption title="Public" body="Friends, plus new people when both of you are open." active={visibility === 'public'} color={colors.primary} onPress={() => setVisibility('public')} />
      </View>
      {visibility === 'public' && d && !d.active ? (
        <Banner tone="warn">
          {d.eligible
            ? 'Marked Public, but new people cannot discover it until you turn on Open to New People.'
            : `Marked Public, but not yet open to new people: you need ${d.threshold} confirmed friends (${d.friendCount}/${d.threshold}). Friends can still see it.`}
        </Banner>
      ) : null}

      <SectionTitle>How people join</SectionTitle>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
        <VisOption title="Open to Join" body="People who can see it join instantly." active={joinPolicy === 'open'} color={JOIN_STATES.open.color} onPress={() => setJoinPolicy('open')} />
        <VisOption title="Ask to Join" body="You approve each request first." active={joinPolicy === 'approval'} color={JOIN_STATES.ask.color} onPress={() => setJoinPolicy('approval')} />
      </View>

      <Button label="Create activity" loading={busy} onPress={submit} style={{ marginTop: 8 }} />
    </Screen>
  );
}

// Round +/- button.
function Stepper({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 20, color: colors.primary, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
}

// Selectable option card.
function VisOption({ title, body, active, color, onPress }: { title: string; body: string; active: boolean; color: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ flex: 1, padding: 14, borderRadius: 16, borderWidth: 2, borderColor: active ? color : colors.line, backgroundColor: active ? `${color}14` : '#fff' }}>
      <Text style={[styles.body, { color: active ? color : colors.ink }]}>{title}</Text>
      <Text style={styles.hint}>{body}</Text>
    </Pressable>
  );
}
