// mobile/src/components/mapTypes.ts
// Props shared by the web and native maps.
import type { MapItem } from '../lib/mapModel';
import type { LatLng } from '../lib/types';

export type OrbyMapProps = {
  center: LatLng;
  items: MapItem[];
  zoom?: number;
  selectedKey?: string | null;
  // Fit all markers when this changes.
  fitKey?: string | null;
  onItemPress?: (item: MapItem) => void;
  onMapPress?: (p: LatLng) => void;
};
