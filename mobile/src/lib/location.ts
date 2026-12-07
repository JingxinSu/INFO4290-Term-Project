// mobile/src/lib/location.ts
// Device location helpers.
import * as Location from 'expo-location';
import type { LatLng } from './types';

// Asks for OS location permission. This does not share anything.
export async function requestDeviceLocation(): Promise<'granted' | 'denied'> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    return status === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

// Current position, or null without permission.
export async function currentPosition(): Promise<LatLng | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}
