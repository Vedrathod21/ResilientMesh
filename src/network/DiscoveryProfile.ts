import type { KeyValueStorage } from '../data/PeerStore';

export type DiscoveryProfileId = 'aggressive' | 'balanced' | 'power-saver';

export type DiscoveryPhase = 'stopped' | 'active' | 'duty-sleep' | 'sos-boost';

export interface DiscoveryProfileSpec {
  id: DiscoveryProfileId;
  label: string;
  shortLabel: string;
  advertiseIntervalMs: number;
  stalePeerTimeoutMs: number;
  activeWindowMs: number;
  dutyCyclePercent: number;
  summary: string;
  androidStrategyNote: string;
}

export const DISCOVERY_PROFILES: Record<DiscoveryProfileId, DiscoveryProfileSpec> = {
  aggressive: {
    id: 'aggressive',
    label: 'Emergency / Aggressive',
    shortLabel: 'Aggressive (3s)',
    advertiseIntervalMs: 3_000,
    stalePeerTimeoutMs: 15_000,
    activeWindowMs: 3_000,
    dutyCyclePercent: 100,
    summary: 'Continuous 3s discovery & heartbeats. Fastest peer pickup; highest battery use.',
    androidStrategyNote:
      'Android target: continuous Foreground Service with Nearby P2P_CLUSTER advertising + discovery.',
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced (10s)',
    advertiseIntervalMs: 10_000,
    stalePeerTimeoutMs: 35_000,
    activeWindowMs: 5_000,
    dutyCyclePercent: 50,
    summary: '10s heartbeat cadence with 50% duty window. Good for active coordination.',
    androidStrategyNote:
      'Android target: 5s scan / 5s pause duty cycle via handler scheduler while holding connected sockets.',
  },
  'power-saver': {
    id: 'power-saver',
    label: 'Power-Saver',
    shortLabel: 'Power-Saver (30s)',
    advertiseIntervalMs: 30_000,
    stalePeerTimeoutMs: 90_000,
    activeWindowMs: 5_000,
    dutyCyclePercent: 17,
    summary: '30s duty-cycled bursts (~17% active). Extends multi-hour outage battery; SOS auto-boosts.',
    androidStrategyNote:
      'Android target: 5s BLE/Nearby discovery burst every 30s via WorkManager/AlarmManager; connected links remain open.',
  },
};

export const DISCOVERY_PROFILE_ORDER: DiscoveryProfileId[] = [
  'aggressive',
  'balanced',
  'power-saver',
];

export const DEFAULT_SOS_BOOST_DURATION_MS = 3 * 60 * 1000;

const PROFILE_STORAGE_PREFIX = 'resilientmesh_profile_v1';

function resolveStorage(storage?: KeyValueStorage): KeyValueStorage | null {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function isDiscoveryProfileId(value: unknown): value is DiscoveryProfileId {
  return value === 'aggressive' || value === 'balanced' || value === 'power-saver';
}

export function loadDiscoveryProfile(
  scope = 'default',
  storage?: KeyValueStorage
): DiscoveryProfileId {
  const resolved = resolveStorage(storage);
  if (!resolved) return 'aggressive';
  try {
    const raw = resolved.getItem(`${PROFILE_STORAGE_PREFIX}:${scope.trim() || 'default'}`);
    return isDiscoveryProfileId(raw) ? raw : 'aggressive';
  } catch {
    return 'aggressive';
  }
}

export function saveDiscoveryProfile(
  profile: DiscoveryProfileId,
  scope = 'default',
  storage?: KeyValueStorage
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) return;
  try {
    resolved.setItem(`${PROFILE_STORAGE_PREFIX}:${scope.trim() || 'default'}`, profile);
  } catch {
    // Non-fatal if storage quota is full or disabled
  }
}
