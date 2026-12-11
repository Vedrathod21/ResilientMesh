import { afterEach, describe, expect, it } from 'vitest';
import { LocalStorageMeshStore } from '../data/MeshStore';
import { PeerStore, type KeyValueStorage } from '../data/PeerStore';
import { createMessage, messageToPayloadBytes, MessageType, MESSAGE_CONSTANTS } from '../models/Message';
import {
  MeshConnectionManager,
  type PacketTransport,
  type WirePacket,
} from '../network/MeshConnectionManager';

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

function createSharedStorage(): KeyValueStorage {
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

describe('Priority 2 — Durable message, queue, and dedup persistence across process death', () => {
  const managers: MeshConnectionManager[] = [];

  afterEach(() => {
    for (const m of managers) {
      m.stop();
    }
    managers.length = 0;
  });

  it('survives process death for messages and pending store-and-forward queue, then flushes once on reconnect', () => {
    const bus = new InMemoryMeshBus();
    const diskA = createSharedStorage();
    const diskB = createSharedStorage();
    let clock = 1_700_000_000_000;

    // Session 1: Phone-A queues directed message while Phone-B is offline
    const phoneA1 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA1);
    phoneA1.start();

    phoneA1.sendMessage('Deliver after reboot', false, 'Phone-B');
    expect(phoneA1.getSnapshot().pendingStoreSize).toBe(1);
    expect(phoneA1.getSnapshot().messages.length).toBe(1);

    // Simulate abrupt process death on Phone-A
    phoneA1.stop();

    // Session 2: Brand-new Phone-A instance hydrated from same storage
    clock += 10_000; // 10s later
    const phoneA2 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA2);

    const hydratedSnap = phoneA2.getSnapshot();
    expect(hydratedSnap.messages.length).toBe(1);
    expect(hydratedSnap.pendingStoreSize).toBe(1);
    expect(hydratedSnap.durableStatus.restoredMessages).toBe(1);
    expect(hydratedSnap.durableStatus.restoredQueued).toBe(1);

    phoneA2.start();

    const phoneB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskB, 'Phone-B'),
      meshStore: new LocalStorageMeshStore('Phone-B', { storage: diskB }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneB);
    phoneB.start();

    const bOnA = phoneA2.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA2.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    // Phone-B received the queued message after Phone-A rebooted
    expect(
      phoneB.getSnapshot().messages.some((m) => m.content === 'Deliver after reboot')
    ).toBe(true);
    expect(phoneA2.getSnapshot().pendingStoreSize).toBe(0);

    // Session 3: Second restart on Phone-A must NOT re-queue or double-flush already flushed message
    phoneA2.stop();
    const phoneA3 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA3);
    expect(phoneA3.getSnapshot().pendingStoreSize).toBe(0);
    expect(phoneA3.getSnapshot().durableStatus.restoredQueued).toBe(0);
  });

  it('prunes expired 5m TEXT queued messages on wake while preserving 30m SOS queued messages', () => {
    const bus = new InMemoryMeshBus();
    const diskA = createSharedStorage();
    const diskB = createSharedStorage();
    let clock = 1_700_000_000_000;

    const phoneA1 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA1);
    phoneA1.start();

    phoneA1.sendMessage('Routine check-in (5m TTL)', false, 'Phone-B');
    phoneA1.sendMessage('SOS medical emergency (30m TTL)', true, 'Phone-B');
    expect(phoneA1.getSnapshot().pendingStoreSize).toBe(2);
    phoneA1.stop();

    // Advance clock by 10 minutes (TEXT expired, SOS still has 20m left)
    clock += 10 * 60 * 1000;

    const phoneA2 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA2);

    const wakeSnap = phoneA2.getSnapshot();
    expect(wakeSnap.pendingStoreSize).toBe(1);
    expect(wakeSnap.durableStatus.prunedOnWake).toBeGreaterThanOrEqual(1);

    phoneA2.start();
    const phoneB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskB, 'Phone-B'),
      meshStore: new LocalStorageMeshStore('Phone-B', { storage: diskB }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneB);
    phoneB.start();

    const bOnA = phoneA2.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA2.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    const bMsgs = phoneB.getSnapshot().messages;
    expect(bMsgs.some((m) => m.content === 'SOS medical emergency (30m TTL)')).toBe(true);
    expect(bMsgs.some((m) => m.content === 'Routine check-in (5m TTL)')).toBe(false);
  });

  it('retains seen-ID dedup cache across process death so re-transmitted packets are suppressed', () => {
    const bus = new InMemoryMeshBus();
    const diskA = createSharedStorage();
    const diskB = createSharedStorage();
    let clock = 1_700_000_000_000;

    const phoneA1 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    const phoneB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskB, 'Phone-B'),
      meshStore: new LocalStorageMeshStore('Phone-B', { storage: diskB }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA1, phoneB);

    phoneA1.start();
    phoneB.start();
    const bOnA = phoneA1.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA1.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    // Phone-B sends a message with fixed ID
    const packetMsg = createMessage({
      id: 'persist-dedup-id-1',
      senderId: 'Phone-B',
      senderName: 'Phone-B',
      content: 'Original delivery before crash',
      type: MessageType.TEXT,
      ttlMs: MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
      timestamp: clock,
    });
    const busTransport = bus.createTransport();
    const aOnB = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-A')!;
    const bPeerOnA = phoneA1.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;

    busTransport.post({
      kind: 'PAYLOAD',
      fromId: bPeerOnA.endpointId,
      targetIds: [aOnB.endpointId],
      bytes: Array.from(messageToPayloadBytes(packetMsg)),
    });
    expect(phoneA1.getSnapshot().messages.length).toBe(1);

    // Crash & restart Phone-A
    phoneA1.stop();
    clock += 15_000;
    const phoneA2 = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(diskA, 'Phone-A'),
      meshStore: new LocalStorageMeshStore('Phone-A', { storage: diskA }),
      nowProvider: () => clock,
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA2);
    expect(phoneA2.getSnapshot().durableStatus.restoredSeenIds).toBeGreaterThanOrEqual(1);

    phoneA2.start();
    const bOnA2 = phoneA2.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA2.requestConnectionTo(bOnA2.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    const a2OnB = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-A')!;
    const bOnA2Peer = phoneA2.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;

    // Re-transmit exact same packet ID after Phone-A restarted -> must be deduplicated
    busTransport.post({
      kind: 'PAYLOAD',
      fromId: bOnA2Peer.endpointId,
      targetIds: [a2OnB.endpointId],
      bytes: Array.from(messageToPayloadBytes(packetMsg)),
    });
    busTransport.close();

    expect(phoneA2.getSnapshot().messages.length).toBe(1);
    expect(phoneA2.getSnapshot().metrics.duplicatesSuppressed).toBe(1);
  });

  it('recovers gracefully from corrupt storage JSON and QuotaExceededError writes', () => {
    const corruptStorage = createSharedStorage();
    corruptStorage.setItem('resilientmesh_durable_v1:Phone-A', '{not-valid-json');

    const store = new LocalStorageMeshStore('Phone-A', { storage: corruptStorage });
    const loaded = store.load(1_700_000_000_000);
    expect(loaded.corruptRecovered).toBe(true);
    expect(loaded.messages).toEqual([]);

    // Simulate QuotaExceededError on first write, succeeding after compaction
    let writeAttempts = 0;
    const quotaStorage: KeyValueStorage = {
      getItem: () => null,
      setItem: () => {
        writeAttempts++;
        if (writeAttempts === 1) {
          throw new Error('QuotaExceededError');
        }
      },
      removeItem: () => {},
    };
    const quotaStore = new LocalStorageMeshStore('Phone-A', { storage: quotaStorage });
    const msgs = Array.from({ length: 60 }, (_, idx) =>
      createMessage({
        senderId: 'Phone-A',
        senderName: 'Phone-A',
        content: `Msg ${idx}`,
        timestamp: 1_700_000_000_000 + idx,
      })
    );
    const res = quotaStore.save(msgs, new Map(), new Map(), 1_700_000_000_100);
    expect(res.ok).toBe(true);
    expect(writeAttempts).toBe(2);
  });
});
