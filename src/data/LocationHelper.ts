export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  provider: string;
  time: number;
}

export type LocationPermissionState = 'unknown' | 'granted' | 'denied' | 'unavailable';

/**
 * Phase 4 — lightweight last-known location helper using browser Geolocation API.
 */
class LocationHelperImpl {
  private cachedFix: LocationFix | null = null;
  private permissionState: LocationPermissionState = 'unknown';

  lastKnown(): LocationFix | null {
    return this.cachedFix;
  }

  getPermissionState(): LocationPermissionState {
    return this.permissionState;
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator;
  }

  async refreshLocation(timeoutMs = 8000): Promise<LocationFix | null> {
    if (!this.isSupported()) {
      this.permissionState = 'unavailable';
      return this.cachedFix;
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.permissionState = 'granted';
          const fix: LocationFix = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
            provider: 'browser-geolocation',
            time: pos.timestamp || Date.now(),
          };
          this.cachedFix = fix;
          resolve(fix);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            this.permissionState = 'denied';
          }
          resolve(this.cachedFix);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 60_000,
        }
      );
    });
  }

  /** OpenStreetMap / geo URI for offline-map handoff or external map apps */
  geoUri(lat: number, lon: number): string {
    return `geo:${lat},${lon}?q=${lat},${lon}`;
  }

  osmLink(lat: number, lon: number, zoom = 16): string {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=${zoom}/${lat}/${lon}`;
  }
}

export const LocationHelper = new LocationHelperImpl();
