import { afterEach, describe, expect, it } from 'vitest';
import { PeerStore } from '../data/PeerStore';
import {
  createMessage,
  messageToPayloadBytes,
  MessageType,
  MESSAGE_CONSTANTS,
} from '../models/Message';
import {
  MESH_LIMITS,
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

function createMemoryPeerStore(): PeerStore {
  const store = new Map<string, string>();
  return new PeerStore({
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  });
}

describe('MeshConnectionManager — 2-node, 3-node & hardening trials', () => {
  const managers: MeshConnectionManager[] = [];

  afterEach(() => {
    for (const m of managers) {
      m.stop();
    }
    managers.length = 0;
  });

  function spawnNode(name: string, bus: InMemoryMeshBus, peerStore = createMemoryPeerStore()) {
    const mgr = new MeshConnectionManager(name, {
      transportFactory: () => bus.createTransport(),
      peerStore,
      advertiseIntervalMs: 60_000,
    });
    managers.push(mgr);
    return mgr;
  }

  it('completes 2-node discovery, trust pairing, auto-reconnect, and untrust', () => {
    const bus = new InMemoryMeshBus();
    const storeA = createMemoryPeerStore();
    const storeB = createMemoryPeerStore();

    const phoneA = spawnNode('Phone-A', bus, storeA);
    const phoneB = spawnNode('Phone-B', bus, storeB);

    phoneA.start();
    phoneB.start();

    const peerBOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B');
    expect(peerBOnA).toBeDefined();

    phoneA.requestConnectionTo(peerBOnA!.endpointId);
    const pendingOnB = phoneB.getSnapshot().pendingRequest;
    expect(pendingOnB?.name).toBe('Phone-A');

    // Phone-B trusts & accepts Phone-A
    phoneB.trustAndAccept(pendingOnB!.endpointId, pendingOnB!.name);
    expect(phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')?.isConnected).toBe(true);
    expect(phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-A')?.isTrusted).toBe(true);

    // Send message A -> B
    phoneA.sendMessage('Check-in 2-phone');
    expect(phoneB.getSnapshot().messages.some((m) => m.content === 'Check-in 2-phone')).toBe(true);

    // Simulate process restart on Phone-B with persisted PeerStore
    phoneB.stop();
    const phoneBRestarted = spawnNode('Phone-B', bus, storeB);
    phoneBRestarted.start();

    // Phone-A initiates connection to restarted Phone-B; Phone-B must auto-accept without pendingRequest
    const bRestartedOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bRestartedOnA.endpointId);
    expect(phoneBRestarted.getSnapshot().pendingRequest).toBeNull();
    expect(
      phoneBRestarted.getSnapshot().peers.find((p) => p.name === 'Phone-A')?.isConnected
    ).toBe(true);

    // Untrust stops auto-trust status
    phoneBRestarted.untrust('Phone-A');
    expect(
      phoneBRestarted.getSnapshot().peers.find((p) => p.name === 'Phone-A')?.isTrusted
    ).toBe(false);
  });

  it('routes 3-node A — B — C multi-hop with blocked direct A<->C link and hides directed transit from B', () => {
    const bus = new InMemoryMeshBus();
    const phoneA = spawnNode('Phone-A', bus);
    const phoneB = spawnNode('Phone-B', bus);
    const phoneC = spawnNode('Phone-C', bus);

    // Simulate physical separation between A and C
    phoneA.setPeerBlocked('Phone-C', true);
    phoneC.setPeerBlocked('Phone-A', true);

    phoneA.start();
    phoneB.start();
    phoneC.start();

    // Connect A <-> B
    const bOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    // Connect B <-> C
    const cOnB = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-C')!;
    phoneB.requestConnectionTo(cOnB.endpointId);
    phoneC.acceptConnection(phoneC.getSnapshot().pendingRequest!.endpointId);

    // Verify A and C are NOT directly connected
    expect(phoneA.getSnapshot().peers.some((p) => p.name === 'Phone-C' && p.isConnected)).toBe(false);
    expect(phoneC.getSnapshot().peers.some((p) => p.name === 'Phone-A' && p.isConnected)).toBe(false);

    // 1) Broadcast from A arrives at C with hopCount === 1 via relay B
    phoneA.sendMessage('Broadcast along chain');
    const cMsg = phoneC
      .getSnapshot()
      .messages.find((m) => m.content === 'Broadcast along chain');
    expect(cMsg).toBeDefined();
    expect(cMsg?.hopCount).toBe(1);
    expect(phoneB.getSnapshot().metrics.messagesRelayed).toBeGreaterThanOrEqual(1);

    // 2) Directed message A -> C transits through B without showing in B's chat feed
    phoneA.sendMessage('Directed for C only', false, 'Phone-C');
    const cDirected = phoneC
      .getSnapshot()
      .messages.find((m) => m.content === 'Directed for C only');
    const bDirected = phoneB
      .getSnapshot()
      .messages.find((m) => m.content === 'Directed for C only');
    expect(cDirected).toBeDefined();
    expect(cDirected?.hopCount).toBe(1);
    expect(bDirected).toBeUndefined();
  });

  it('suppresses duplicate storms and bounds seenMessageIds cache', () => {
    const bus = new InMemoryMeshBus();
    const node = spawnNode('Phone-A', bus);
    node.start();

    node.simulateDuplicateStorm(8);
    const snap = node.getSnapshot();
    expect(snap.messages.length).toBe(1);
    expect(snap.metrics.messagesReceived).toBe(1);
    expect(snap.metrics.duplicatesSuppressed).toBe(7);

    // Verify seenMessageIds stays bounded at MAX_SEEN_IDS
    for (let i = 0; i < MESH_LIMITS.MAX_SEEN_IDS + 50; i++) {
      node.sendMessage(`Flood ${i}`);
    }
    expect(node.getSeenCount()).toBe(MESH_LIMITS.MAX_SEEN_IDS);
  });

  it('preserves SOS messages over standard TEXT when store-and-forward queue overflows and flushes on reconnect', () => {
    const bus = new InMemoryMeshBus();
    const phoneA = spawnNode('Phone-A', bus);
    const phoneB = spawnNode('Phone-B', bus);

    phoneA.start();

    // Queue an SOS first, then fill remaining capacity + overflow with normal TEXT messages
    const sosMsg = createMessage({
      id: 'sos-priority-1',
      senderId: 'Phone-A',
      senderName: 'Phone-A',
      content: 'SOS trapped in stairwell',
      type: MessageType.SOS,
      isEmergency: true,
      ttlMs: MESSAGE_CONSTANTS.EMERGENCY_TTL_MS,
      targetName: 'Phone-B',
    });
    // Use sendMessage with SOS prefix + targetName to hit originSend queue
    phoneA.sendMessage('SOS trapped in stairwell', true, 'Phone-B');
    for (let i = 0; i < MESH_LIMITS.MAX_STORE + 5; i++) {
      phoneA.sendMessage(`Routine ping ${i}`, false, 'Phone-B');
    }

    const snapBefore = phoneA.getSnapshot();
    expect(snapBefore.pendingStoreSize).toBe(MESH_LIMITS.MAX_STORE);
    expect(snapBefore.metrics.queueOverflows).toBe(6);

    // Connect Phone-B and verify SOS survived eviction and is delivered on flush
    phoneB.start();
    const bOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    const bMessages = phoneB.getSnapshot().messages;
    expect(bMessages.some((m) => m.content === 'SOS trapped in stairwell' && m.isEmergency)).toBe(
      true
    );
    expect(phoneA.getSnapshot().pendingStoreSize).toBe(0);
    // Keep reference to unused sosMsg import check clean
    expect(messageToPayloadBytes(sosMsg).length).toBeGreaterThan(0);
  });

  it('drops malformed inbound packets and prunes stale peers after timeout', () => {
    const bus = new InMemoryMeshBus();
    const phoneA = spawnNode('Phone-A', bus);
    const phoneB = spawnNode('Phone-B', bus);

    phoneA.start();
    phoneB.start();

    const bOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    // Inject malformed payload directly onto transport targeting Phone-A
    const rawTransport = bus.createTransport();
    const bOnATarget = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-A')!;
    // Simulate malformed payload from Phone-B's endpointId
    rawTransport.post({
      kind: 'PAYLOAD',
      fromId: bOnA.endpointId,
      targetIds: [bOnATarget.endpointId],
      bytes: Array.from(new TextEncoder().encode('corrupt|frame')),
    });
    rawTransport.close();
    expect(phoneA.getSnapshot().metrics.malformedDropped).toBe(1);

    // Simulate stale peer pruning directly
    const futureNow = Date.now() + MESH_LIMITS.PEER_STALE_TIMEOUT_MS + 1000;
    const pruned = phoneA.pruneStalePeers(futureNow);
    expect(pruned).toBe(1);
    expect(phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')).toBeUndefined();
  });
});
