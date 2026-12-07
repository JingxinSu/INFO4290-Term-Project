// mobile/src/lib/location.ts
// Device location helpers.
import * as Location from 'expo-location';
import { Platform } from 'react-native';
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

// Last known position (fast, no GPS wait), or null without permission or a recent fix.
export async function lastKnownPosition(): Promise<LatLng | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const pos = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
  } catch {
    return null;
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

// Result of the "my location" button: a position, or why there is none.
// openSettings: the user must change it in the phone's Settings (the app cannot ask again).
export type LocateResult = { position: LatLng } | { problem: string; openSettings: boolean };

// For the "my location" button: asks for permission if the user was never asked (or may be
// asked again), then gets the position. Says what is wrong instead of a generic error.
export async function locateDevice(): Promise<LocateResult> {
  const native = Platform.OS !== 'web';
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== 'granted' && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') {
      return native
        ? { problem: 'Location access is off for this app. Turn it on in Settings (in Expo Go: Settings > Expo Go > Location > While Using the App).', openSettings: true }
        : { problem: 'Location access is blocked for this site. Allow it in the browser\'s site settings, then try again.', openSettings: false };
    }
    if (native && !(await Location.hasServicesEnabledAsync())) {
      return { problem: 'Location Services are turned off on this device (Settings > Privacy & Security > Location Services).', openSettings: true };
    }
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      .catch(() => Location.getLastKnownPositionAsync());
    if (pos) return { position: { lat: pos.coords.latitude, lng: pos.coords.longitude } };
  } catch { /* handled below */ }
  return { problem: 'Could not get your location right now. Check the signal and try again.', openSettings: false };
}
