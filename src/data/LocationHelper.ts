export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  provider: string;
  time: number;
}

export type LocationPermissionState = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unavailable';
export type LocationErrorReason = 'none' | 'denied' | 'unavailable' | 'timeout' | 'unsupported';

/**
 * Phase 4 + Field Hardening — lightweight last-known location helper using browser Geolocation API.
 * Distinguishes permission denial from GPS timeout/unavailability so SOS never fails closed.
 */
class LocationHelperImpl {
  private cachedFix: LocationFix | null = null;
  private permissionState: LocationPermissionState = 'unknown';
  private lastErrorReason: LocationErrorReason = 'none';

  lastKnown(): LocationFix | null {
    return this.cachedFix;
  }

  getPermissionState(): LocationPermissionState {
    return this.permissionState;
  }

  getLastErrorReason(): LocationErrorReason {
    return this.lastErrorReason;
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'geolocation' in navigator;
  }

  async checkPermissionStatus(): Promise<LocationPermissionState> {
    if (!this.isSupported()) {
      this.permissionState = 'unavailable';
      return this.permissionState;
    }
    try {
      if (typeof navigator.permissions?.query === 'function') {
        const result = await navigator.permissions.query({ name: 'geolocation' });
        if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
          this.permissionState = result.state;
        }
      }
    } catch {
      // Some browsers reject geolocation permission query; keep existing state
    }
    return this.permissionState;
  }

  async refreshLocation(timeoutMs = 8000): Promise<LocationFix | null> {
    if (!this.isSupported()) {
      this.permissionState = 'unavailable';
      this.lastErrorReason = 'unsupported';
      return this.cachedFix;
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          this.permissionState = 'granted';
          this.lastErrorReason = 'none';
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
            this.lastErrorReason = 'denied';
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            this.lastErrorReason = 'unavailable';
          } else if (err.code === err.TIMEOUT) {
            this.lastErrorReason = 'timeout';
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
