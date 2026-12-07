// mobile/src/components/OrbyMap.tsx
// Native map (react-native-maps). The web version is OrbyMap.web.tsx.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import { layoutItems, type PlacedItem } from '../lib/mapModel';
import { categoryIcon, colors, joinStateMeta } from '../lib/theme';
import { hostCard, hostPill, presenceText } from './markerContent';
import type { OrbyMapProps } from './mapTypes';

// Zoom level -> map span in degrees.
const zoomToDelta = (zoom: number) => 360 / 2 ** zoom;
// Shared marker styles.
const shadow = { shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 };
const labelBox = { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, marginHorizontal: -4, ...shadow };

// Avatar with a coloured ring.
function Avatar({ emoji, ring, selected, faded }: { emoji: string; ring: string; selected: boolean; faded?: boolean }) {
  return (
    <View style={[{ width: 56, height: 56, borderRadius: 28, backgroundColor: '#fff', borderWidth: 5, borderColor: ring, alignItems: 'center', justifyContent: 'center' }, selected && { borderColor: colors.primary }, shadow]}>
      <Text style={{ fontSize: 24, opacity: faded ? 0.5 : 1 }}>{emoji}</Text>
    </View>
  );
}

// How one marker looks at its label level.
export function MarkerView({ placed, selected }: { placed: PlacedItem; selected: boolean }) {
  const { item, level, side } = placed;
  const dir = side === 'left' ? 'row-reverse' as const : 'row' as const;
  if (item.kind === 'pin') return <Text style={{ fontSize: 34 }}>{'\u{1F4CD}'}</Text>;
  if (item.kind === 'me') return <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: colors.primary, borderWidth: 3, borderColor: '#fff' }} />;

  if (item.kind === 'presence') {
    const t = presenceText(item);
    return (
      <View style={{ flexDirection: dir, alignItems: 'center' }}>
        <Avatar emoji={item.user.avatar} ring={item.isMe ? colors.primary : colors.friend} selected={selected} />
        {level !== 'dot' ? (
          <View style={[labelBox, { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }]}>
            {level === 'card' ? <Text style={{ fontWeight: '800', color: colors.ink, fontSize: 12 }}>{t.name}</Text> : null}
            <Text style={{ fontSize: 12, color: level === 'card' ? colors.muted : colors.ink, fontWeight: '600' }}>{level === 'card' && !t.icon ? 'Nothing planned right now' : t.line}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  const a = item.primary;
  const st = joinStateMeta(a.joinState);
  const c = hostCard(item);
  return (
    <View style={{ flexDirection: dir, alignItems: 'center' }}>
      <View>
        <Avatar emoji={item.owner.avatar} ring={st.color} selected={selected} faded={a.joinState === 'closed'} />
        <View style={{ position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff', borderWidth: 2, borderColor: st.color, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 11 }}>{categoryIcon(a.category)}</Text>
        </View>
        {item.activities.length > 1 ? (
          <View style={{ position: 'absolute', right: -6, top: -6, backgroundColor: colors.primary, borderRadius: 10, borderWidth: 2, borderColor: '#fff', paddingHorizontal: 5 }}>
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>+{item.activities.length - 1}</Text>
          </View>
        ) : null}
      </View>
      {level === 'pill' ? (
        <View style={[labelBox, { borderRadius: 13, paddingHorizontal: 10, paddingVertical: 4, flexDirection: 'row', alignItems: 'center' }]}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: st.color, marginRight: 6 }} />
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.ink }}>{hostPill(item)}</Text>
        </View>
      ) : null}
      {level === 'card' ? (
        <View style={[labelBox, { width: 180, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 6, borderLeftWidth: 4, borderLeftColor: c.color }]}>
          <Text numberOfLines={1} style={{ fontWeight: '800', fontSize: 13, color: colors.ink }}>{c.title}</Text>
          <Text style={{ fontSize: 12, color: colors.ink }}><Text style={{ color: c.color, fontWeight: '800' }}>{c.status}</Text> {'\u00B7'} {c.counts}</Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.muted }}>{c.meta}</Text>
        </View>
      ) : null}
    </View>
  );
}

// Map with all markers.
export function OrbyMap({ center, items, zoom = 13, selectedKey, fitKey, onItemPress, onMapPress }: OrbyMapProps) {
  const ref = useRef<MapView>(null);
  const [width, setWidth] = useState(390);
  const [viewZoom, setViewZoom] = useState(zoom);

  useEffect(() => {
    // Move when the center or zoom changes.
    ref.current?.animateToRegion({ latitude: center.lat, longitude: center.lng, latitudeDelta: zoomToDelta(zoom), longitudeDelta: zoomToDelta(zoom) }, 400);
  }, [center.lat, center.lng, zoom]);

  useEffect(() => {
    // Zoom to fit all avatars.
    if (!fitKey) return;
    const coords = items.filter((i) => i.kind === 'host' || i.kind === 'presence').map((i) => ({ latitude: i.lat, longitude: i.lng }));
    if (coords.length) ref.current?.fitToCoordinates(coords, { edgePadding: { top: 200, right: 60, bottom: 180, left: 60 }, animated: true });
    // Only when fitKey changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Track the zoom so labels can change.
  const onRegion = (r: Region) => setViewZoom(Math.log2((360 * (width / 256)) / r.longitudeDelta));
  // Marker positions for this zoom.
  const placed = useMemo(() => layoutItems(items, viewZoom), [items, viewZoom]);

  return (
    <MapView
      ref={ref}
      style={{ flex: 1 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      initialRegion={{ latitude: center.lat, longitude: center.lng, latitudeDelta: zoomToDelta(zoom), longitudeDelta: zoomToDelta(zoom) }}
      onRegionChangeComplete={onRegion}
      onPress={(e) => onMapPress?.({ lat: e.nativeEvent.coordinate.latitude, lng: e.nativeEvent.coordinate.longitude })}
    >
      {placed.map((p) => (
        <Marker
          key={`${p.item.key}-${p.level}-${p.item.key === selectedKey}`}
          coordinate={{ latitude: p.lat, longitude: p.lng }}
          // Anchor on the avatar.
          anchor={{ x: p.level === 'dot' || p.item.kind === 'me' || p.item.kind === 'pin' ? 0.5 : p.side === 'left' ? 0.88 : 0.12, y: 0.5 }}
          zIndex={p.item.key === selectedKey ? 5000 : p.item.kind === 'host' ? 1000 : 500}
          onPress={(e) => { e.stopPropagation(); onItemPress?.(p.item); }}
          tracksViewChanges={false}
        >
          <MarkerView placed={p} selected={p.item.key === selectedKey} />
        </Marker>
      ))}
    </MapView>
  );
}
