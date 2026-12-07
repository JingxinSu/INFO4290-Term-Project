// mobile/src/components/OrbyMap.web.tsx
// Web map (Leaflet + OpenStreetMap).
import { useEffect, useMemo, useRef, useState } from 'react';
import { layoutItems, type PlacedItem } from '../lib/mapModel';
import { categoryIcon, colors, joinStateMeta } from '../lib/theme';
import { hostCard, hostPill, presenceText } from './markerContent';
import type { OrbyMapProps } from './mapTypes';

// Leaflet needs its CSS on the page.
const CSS_ID = 'leaflet-css';
// Adds the Leaflet CSS once.
function ensureCss() {
  if (typeof document === 'undefined' || document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
  document.head.appendChild(link);
}

// Escapes text for HTML.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Shared marker styles.
const SHADOW = 'box-shadow:0 2px 8px rgba(28,25,54,.22);';
const LABEL_BASE = `position:absolute;background:#fff;border:1px solid ${colors.line};${SHADOW}white-space:nowrap;font:600 12px system-ui,sans-serif;color:${colors.ink};`;

// HTML for a round avatar with a ring.
function avatarHtml(emoji: string, ringCss: string, selected: boolean, faded = false) {
  const sel = selected ? `outline:3px solid ${colors.primary};outline-offset:2px;` : '';
  return `<div style="position:absolute;left:-28px;top:-28px;width:56px;height:56px;border-radius:50%;${ringCss}display:flex;align-items:center;justify-content:center;${SHADOW}${sel}">
    <div style="width:44px;height:44px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;font-size:24px;${faded ? 'filter:grayscale(1);opacity:.65;' : ''}">${esc(emoji)}</div></div>`;
}

// HTML for one marker at its label level.
function markerHtml({ item, level, side }: PlacedItem, selected: boolean) {
  const LABEL = `${LABEL_BASE}${side === 'left' ? 'right:28px;' : 'left:28px;'}`;
  if (item.kind === 'pin') return `<div style="position:absolute;left:-14px;top:-34px;font-size:32px;line-height:32px">\u{1F4CD}</div>`;
  if (item.kind === 'me') {
    return `<div style="position:absolute;left:-9px;top:-9px;width:18px;height:18px;border-radius:50%;background:${colors.primary};border:3px solid #fff;box-shadow:0 0 0 6px ${colors.primary}33"></div>`;
  }
  if (item.kind === 'presence') {
    const t = presenceText(item);
    const ring = `background:${item.isMe ? colors.primary : '#fff'};border:3px solid ${item.isMe ? colors.primary : colors.friend};width:50px;height:50px;`;
    let label = '';
    if (level === 'pill') label = `<div style="${LABEL}top:-12px;height:24px;line-height:24px;padding:0 10px;border-radius:12px">${esc(t.line)}</div>`;
    if (level === 'card') {
      label = `<div style="${LABEL}top:-24px;padding:6px 10px;border-radius:12px"><div style="font-weight:800">${esc(t.name)}</div><div style="color:${colors.muted};font-weight:500">${esc(t.icon ? t.line : 'Nothing planned right now')}</div></div>`;
    }
    return avatarHtml(item.user.avatar, ring, selected) + label;
  }

  const a = item.primary;
  const st = joinStateMeta(a.joinState);
  const pct = Math.min(1, a.participantCount / a.capacity) * 360;
  // Ring colour = status, filled part = spots taken.
  const ring = `background:conic-gradient(${st.color} ${pct}deg, ${st.soft} 0);`;
  const faded = a.joinState === 'closed';
  const extra = item.activities.length > 1
    ? `<div style="position:absolute;left:12px;top:-34px;background:${colors.primary};color:#fff;font:800 11px system-ui;border:2px solid #fff;border-radius:10px;padding:1px 6px">+${item.activities.length - 1}</div>` : '';
  const badge = `<div style="position:absolute;left:8px;top:8px;width:22px;height:22px;border-radius:50%;background:#fff;border:2px solid ${st.color};display:flex;align-items:center;justify-content:center;font-size:12px">${categoryIcon(a.category)}</div>`;
  let label = '';
  if (level === 'pill') {
    label = `<div style="${LABEL}top:-13px;height:26px;line-height:26px;padding:0 10px 0 8px;border-radius:13px"><span style="display:inline-block;width:8px;height:8px;border-radius:4px;background:${st.color};margin-right:6px"></span>${esc(hostPill(item))}</div>`;
  }
  if (level === 'card') {
    const c = hostCard(item);
    label = `<div style="${LABEL}top:-35px;width:180px;padding:7px 10px;border-radius:14px;border-left:4px solid ${c.color}">
      <div style="font-weight:800;font-size:13px;overflow:hidden;text-overflow:ellipsis">${esc(c.title)}</div>
      <div style="margin-top:2px"><span style="color:${c.color};font-weight:800">${esc(c.status)}</span> \u00B7 ${esc(c.counts)}</div>
      <div style="color:${colors.muted};font-weight:500;overflow:hidden;text-overflow:ellipsis">${esc(c.meta)}</div></div>`;
  }
  return avatarHtml(item.owner.avatar, ring, selected, faded) + badge + extra + label;
}

// Map with all markers.
export function OrbyMap({ center, items, zoom = 13, selectedKey, fitKey, onItemPress, onMapPress }: OrbyMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<{ map: any; L: any; layer: any; ro: ResizeObserver } | null>(null);
  // Latest callbacks, so Leaflet handlers stay current.
  const cb = useRef({ onItemPress, onMapPress });
  cb.current = { onItemPress, onMapPress };
  const [ready, setReady] = useState(false);
  const [viewZoom, setViewZoom] = useState(zoom);

  useEffect(() => {
    let cancelled = false;
    ensureCss();
    // Create the Leaflet map once.
    import('leaflet').then((mod) => {
      const L = (mod as any).default ?? mod;
      if (cancelled || !el.current) return;
      const map = L.map(el.current, { zoomControl: false, attributionControl: true, zoomSnap: 0.5 }).setView([center.lat, center.lng], zoom);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
      map.on('click', (e: any) => cb.current.onMapPress?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.on('zoomend', () => setViewZoom(map.getZoom()));
      // Resize the map when its box changes.
      const ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(el.current);
      inst.current = { map, L, layer: L.layerGroup().addTo(map), ro };
      setReady(true);
    });
    return () => { cancelled = true; inst.current?.ro.disconnect(); inst.current?.map.remove(); inst.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !inst.current) return;
    inst.current.map.invalidateSize();
    // Move when the center or zoom changes.
    inst.current.map.setView([center.lat, center.lng], zoom, { animate: true });
  }, [ready, center.lat, center.lng, zoom]);

  useEffect(() => {
    if (!ready || !inst.current || !fitKey) return;
    const pts = items.filter((i) => i.kind === 'host' || i.kind === 'presence').map((i) => [i.lat, i.lng]);
    if (pts.length === 0) return;
    // Leave room for the top and bottom controls.
    inst.current.map.fitBounds(inst.current.L.latLngBounds(pts), { paddingTopLeft: [60, 190], paddingBottomRight: [60, 170], maxZoom: 14 });
    // Only when fitKey changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fitKey]);

  // Re-layout when items or zoom change.
  const placed = useMemo(() => layoutItems(items, viewZoom), [items, viewZoom]);

  useEffect(() => {
    if (!ready || !inst.current) return;
    const { L, layer } = inst.current;
    // Redraw all markers.
    layer.clearLayers();
    for (const p of placed) {
      const selected = p.item.key === selectedKey;
      const icon = L.divIcon({ className: '', html: markerHtml(p, selected), iconSize: [0, 0] });
      const z = p.item.kind === 'host' ? 1000 : p.item.kind === 'presence' ? 500 : 0;
      L.marker([p.lat, p.lng], { icon, zIndexOffset: selected ? 5000 : z, keyboard: false })
        .on('click', (e: any) => { L.DomEvent.stopPropagation(e); cb.current.onItemPress?.(p.item); })
        .addTo(layer);
    }
  }, [ready, placed, selectedKey]);

  // isolation keeps Leaflet's z-index inside this box.
  return <div ref={el} style={{ width: '100%', height: '100%', background: '#e8e6f3', position: 'relative', zIndex: 0, isolation: 'isolate' }} />;
}
