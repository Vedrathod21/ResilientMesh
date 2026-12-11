import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStorageMeshStore } from '../data/MeshStore';
import { PeerStore, type KeyValueStorage } from '../data/PeerStore';
import { DISCOVERY_PROFILES, loadDiscoveryProfile } from '../network/DiscoveryProfile';
import {
  MeshConnectionManager,
  type PacketTransport,
  type WirePacket,
} from '../network/MeshConnectionManager';

function createMemoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

class InMemoryMeshBus {
  private handlers = new Set<(packet: WirePacket) => void>();

  createTransport(): PacketTransport {
    let closed = false;
    let localHandler: ((packet: WirePacket) => void) | null = null;
    return {
      post: (packet: WirePacket) => {
        if (closed) return false;
        for (const handler of Array.from(this.handlers)) {
          handler(packet);
        }
        return true;
      },
      onPacket: (handler: (packet: WirePacket) => void) => {
        localHandler = handler;
        this.handlers.add(handler);
        return () => {
          if (localHandler) {
            this.handlers.delete(localHandler);
          }
        };
      },
      close: () => {
        closed = true;
        if (localHandler) {
          this.handlers.delete(localHandler);
        }
      },
    };
  }
}

describe('Priority 4 — Battery-aware discovery profiles & SOS Auto-Boost', () => {
  const managers: MeshConnectionManager[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    for (const m of managers) {
      m.stop();
    }
    managers.length = 0;
    vi.useRealTimers();
  });

  it('defaults to aggressive, persists chosen profile per node, and emits fewer heartbeats in power-saver', () => {
    const bus = new InMemoryMeshBus();
    const storageA = createMemoryStorage();
    const storageB = createMemoryStorage();

    const aggressiveNode = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(storageA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: storageA }),
      profileStorage: storageA,
    });
    const powerSaverNode = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(storageB, 'Phone-B'),
      meshStore: new LocalStorageMeshStore('Phone-B', { storage: storageB }),
      profileStorage: storageB,
    });
    managers.push(aggressiveNode, powerSaverNode);

    expect(aggressiveNode.getSnapshot().discoveryProfile).toBe('aggressive');

    powerSaverNode.setDiscoveryProfile('power-saver');
    expect(loadDiscoveryProfile('Phone-B', storageB)).toBe('power-saver');
    expect(powerSaverNode.getSnapshot().discoverySpec.advertiseIntervalMs).toBe(
      DISCOVERY_PROFILES['power-saver'].advertiseIntervalMs
    );

    aggressiveNode.start();
    powerSaverNode.start();

    // Advance past 5s active window -> powerSaver enters duty-sleep while staying connected
    vi.advanceTimersByTime(6_000);
    expect(powerSaverNode.getSnapshot().discoveryPhase).toBe('duty-sleep');
    expect(aggressiveNode.getSnapshot().discoveryPhase).toBe('active');

    // Advance 60 more seconds (total 66s) and compare heartbeat rates
    vi.advanceTimersByTime(60_000);
    const aggHb = aggressiveNode.getSnapshot().metrics.heartbeatsEmitted;
    const psHb = powerSaverNode.getSnapshot().metrics.heartbeatsEmitted;
    expect(aggHb).toBeGreaterThanOrEqual(20);
    expect(psHb).toBeLessThanOrEqual(4);
    expect(psHb).toBeLessThan(aggHb);

    // Reload Phone-B and verify profile preference survived
    powerSaverNode.stop();
    const reloadedB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(storageB, 'Phone-B'),
      meshStore: new LocalStorageMeshStore('Phone-B', { storage: storageB }),
      profileStorage: storageB,
    });
    managers.push(reloadedB);
    expect(reloadedB.getSnapshot().discoveryProfile).toBe('power-saver');
  });

  it('auto-starts and elevates power-saver to aggressive SOS Boost on sendSos, then restores power-saver after boost expires', () => {
    const bus = new InMemoryMeshBus();
    const storage = createMemoryStorage();
    let clock = 1_700_000_000_000;

    const phoneA = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(storage, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage }),
      profileStorage: storage,
      nowProvider: () => clock,
      sosBoostDurationMs: 12_000,
    });
    const phoneB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      nowProvider: () => clock,
    });
    managers.push(phoneA, phoneB);

    phoneB.start();
    phoneA.setDiscoveryProfile('power-saver');
    expect(phoneA.getSnapshot().isDiscovering).toBe(false);

    // Sending SOS from stopped + power-saver auto-starts discovery AND activates SOS Boost
    const sosMsg = phoneA.sendSos('SOS — medical emergency', null);
    expect(sosMsg.isEmergency).toBe(true);

    const boostedSnap = phoneA.getSnapshot();
    expect(boostedSnap.isDiscovering).toBe(true);
    expect(boostedSnap.discoveryProfile).toBe('power-saver');
    expect(boostedSnap.effectiveProfile).toBe('aggressive');
    expect(boostedSnap.discoveryPhase).toBe('sos-boost');
    expect(boostedSnap.metrics.sosBoostsTriggered).toBe(1);

    // Manual burst in balanced/power-saver preserves saved profile
    phoneA.clearSosBoost();
    expect(phoneA.getSnapshot().discoveryPhase).toBe('active');
    const beforeBurstHb = phoneA.getSnapshot().metrics.heartbeatsEmitted;
    phoneA.triggerDiscoveryBurst();
    expect(phoneA.getSnapshot().metrics.heartbeatsEmitted).toBe(beforeBurstHb + 1);
    expect(phoneA.getSnapshot().discoveryProfile).toBe('power-saver');

    // Trigger SOS Boost again and verify automatic expiration back to power-saver
    phoneA.sendSos('SOS — water critical', null);
    expect(phoneA.getSnapshot().discoveryPhase).toBe('sos-boost');

    clock += 13_000;
    vi.advanceTimersByTime(3_500);
    const afterExpiry = phoneA.getSnapshot();
    expect(afterExpiry.effectiveProfile).toBe('power-saver');
    expect(afterExpiry.discoveryPhase).not.toBe('sos-boost');
  });
});
