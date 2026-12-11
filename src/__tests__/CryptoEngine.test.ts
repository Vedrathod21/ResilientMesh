import { afterEach, describe, expect, it } from 'vitest';
import {
  buildMessageAad,
  computePairwiseSafetyCode,
  isE2EContent,
  NoopCryptoEngine,
  X25519CryptoEngine,
} from '../crypto/CryptoEngine';
import { LocalStorageMeshStore } from '../data/MeshStore';
import { PeerStore, type KeyValueStorage } from '../data/PeerStore';
import { createMessage, messageFromPayloadBytes, MessageType } from '../models/Message';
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
  public capturedPayloads: WirePacket[] = [];

  createTransport(): PacketTransport {
    let closed = false;
    let localHandler: ((packet: WirePacket) => void) | null = null;
    return {
      post: (packet: WirePacket) => {
        if (closed) return false;
        if (packet.kind === 'PAYLOAD') {
          this.capturedPayloads.push(packet);
        }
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

describe('Priority 3 — X25519CryptoEngine primitives & failure paths', () => {
  it('persists identity keys, matches pairwise safety codes, and round-trips AEAD with AAD', () => {
    const storeA = createMemoryStorage();
    const storeB = createMemoryStorage();

    const alice1 = new X25519CryptoEngine('Alice', storeA);
    const alice2 = new X25519CryptoEngine('Alice', storeA);
    const bob = new X25519CryptoEngine('Bob', storeB);

    expect(alice1.isEnabled()).toBe(true);
    expect(alice1.publicIdentityBase64()).toBe(alice2.publicIdentityBase64());
    expect(new NoopCryptoEngine().isEnabled()).toBe(false);

    // Pairwise safety code must match identically on both ends
    expect(computePairwiseSafetyCode(alice1.publicIdentity(), bob.publicIdentity())).toBe(
      computePairwiseSafetyCode(bob.publicIdentity(), alice1.publicIdentity())
    );

    const aad = buildMessageAad(
      createMessage({
        id: 'm1',
        senderId: 'Alice',
        senderName: 'Alice',
        targetName: 'Bob',
        content: 'ignored',
        type: MessageType.SOS,
        isEmergency: true,
        timestamp: 1_700_000_000_000,
      })
    );

    const plaintext = new TextEncoder().encode('Medical supplies at checkpoint 4');
    const envelope = alice1.encrypt(plaintext, bob.publicIdentity(), aad);
    expect(envelope).not.toBeNull();

    const decrypted = bob.decrypt(envelope!, alice1.publicIdentity(), aad);
    expect(decrypted).not.toBeNull();
    expect(new TextDecoder().decode(decrypted!)).toBe('Medical supplies at checkpoint 4');
  });

  it('rejects tampered ciphertext, altered AAD, wrong recipient, spoofed sender, and invalid sizes', () => {
    const alice = new X25519CryptoEngine('Alice', createMemoryStorage());
    const bob = new X25519CryptoEngine('Bob', createMemoryStorage());
    const eve = new X25519CryptoEngine('Eve', createMemoryStorage());

    const aad = new TextEncoder().encode('m1|Alice|Bob|TEXT|0|100');
    const alteredAad = new TextEncoder().encode('m1|Alice|Bob|SOS|1|100');

    const envelope = alice.encrypt(new TextEncoder().encode('Secret payload'), bob.publicIdentity(), aad)!;

    // 1. Tamper ciphertext byte
    const tampered = new Uint8Array(envelope);
    tampered[tampered.length - 1] ^= 0xff;
    expect(bob.decrypt(tampered, alice.publicIdentity(), aad)).toBeNull();

    // 2. Altered AAD (e.g. relay modified emergency/target metadata)
    expect(bob.decrypt(envelope, alice.publicIdentity(), alteredAad)).toBeNull();

    // 3. Wrong recipient (Eve cannot decrypt Alice -> Bob)
    expect(eve.decrypt(envelope, alice.publicIdentity(), aad)).toBeNull();

    // 4. Sender key mismatch (Bob expects Eve's key, envelope came from Alice)
    expect(bob.decrypt(envelope, eve.publicIdentity(), aad)).toBeNull();

    // 5. Truncated / bad version / bad key length
    expect(bob.decrypt(envelope.subarray(0, 10), alice.publicIdentity(), aad)).toBeNull();
    const badVer = new Uint8Array(envelope);
    badVer[0] = 0x99;
    expect(bob.decrypt(badVer, alice.publicIdentity(), aad)).toBeNull();
    expect(alice.encrypt(new Uint8Array([1, 2]), new Uint8Array(16))).toBeNull();
  });
});

describe('Priority 3 — Multi-hop E2E Policy A & Key-Pinning Integration', () => {
  const managers: MeshConnectionManager[] = [];

  afterEach(() => {
    for (const m of managers) {
      m.stop();
    }
    managers.length = 0;
  });

  function spawnNode(name: string, bus: InMemoryMeshBus, storage = createMemoryStorage()) {
    const mgr = new MeshConnectionManager(name, {
      transportFactory: () => bus.createTransport(),
      peerStore: new PeerStore(storage, name),
      meshStore: new LocalStorageMeshStore(name, { storage }),
      cryptoEngine: new X25519CryptoEngine(name, storage),
      advertiseIntervalMs: 60_000,
    });
    managers.push(mgr);
    return mgr;
  }

  it('encrypts directed SOS body end-to-end across relay B while keeping SOS type visible (Policy A)', () => {
    const bus = new InMemoryMeshBus();
    const phoneA = spawnNode('Phone-A', bus);
    const phoneB = spawnNode('Phone-B', bus);
    const phoneC = spawnNode('Phone-C', bus);

    phoneA.start();
    phoneB.start();
    phoneC.start();

    // Pair & trust A <-> C first (pins public keys in each PeerStore, e.g. at staging)
    const cOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-C')!;
    phoneA.requestConnectionTo(cOnA.endpointId);
    const reqOnC = phoneC.getSnapshot().pendingRequest!;
    expect(reqOnC.pairwiseSafetyCode).toBeTruthy();
    phoneC.trustAndAccept(reqOnC.endpointId, reqOnC.name);
    const cPeerOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-C')!;
    phoneA.trustAndAccept(cPeerOnA.endpointId, 'Phone-C');

    // Now move A & C out of direct range (block direct RF link), leaving A <-> B <-> C
    phoneA.setPeerBlocked('Phone-C', true);
    phoneC.setPeerBlocked('Phone-A', true);

    const bOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    const cOnB = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-C')!;
    phoneB.requestConnectionTo(cOnB.endpointId);
    phoneC.acceptConnection(phoneC.getSnapshot().pendingRequest!.endpointId);

    bus.capturedPayloads = [];
    phoneA.sendMessage('SOS water leak in basement sector 2', true, 'Phone-C');

    // Wire payload observed by relay B must be encrypted ciphertext, with SOS flag visible
    expect(bus.capturedPayloads.length).toBeGreaterThanOrEqual(2);
    for (const pkt of bus.capturedPayloads) {
      if (pkt.kind === 'PAYLOAD') {
        const decodedWire = messageFromPayloadBytes(new Uint8Array(pkt.bytes))!;
        expect(isE2EContent(decodedWire.content)).toBe(true);
        expect(decodedWire.content).not.toContain('basement sector 2');
        expect(decodedWire.type).toBe(MessageType.SOS);
        expect(decodedWire.isEmergency).toBe(true);
      }
    }

    // Relay B did not display C's directed message
    expect(
      phoneB.getSnapshot().messages.some((m) => m.content.includes('basement sector 2'))
    ).toBe(false);
    expect(phoneB.getSnapshot().metrics.messagesRelayed).toBeGreaterThanOrEqual(1);

    // Recipient C decrypted plaintext at hop 1 with E2E verification
    const cMsg = phoneC
      .getSnapshot()
      .messages.find((m) => m.content === 'SOS water leak in basement sector 2');
    expect(cMsg).toBeDefined();
    expect(cMsg?.hopCount).toBe(1);
    expect(cMsg?.encryptionStatus).toBe('e2e');
    expect(phoneC.getSnapshot().metrics.cryptoDecrypted).toBe(1);
    expect(phoneC.getSnapshot().metrics.cryptoFailures).toBe(0);
  });

  it('blocks silent auto-accept and raises keyChangedWarning if a trusted peer key changes', () => {
    const bus = new InMemoryMeshBus();
    const storeA1 = createMemoryStorage();
    const storeB = createMemoryStorage();

    const phoneA = spawnNode('Phone-A', bus, storeA1);
    const phoneB = spawnNode('Phone-B', bus, storeB);

    phoneA.start();
    phoneB.start();

    const aOnB = phoneB.getSnapshot().peers.find((p) => p.name === 'Phone-A')!;
    phoneB.trustAndAccept(aOnB.endpointId, 'Phone-A');
    phoneA.stop();

    // Impostor joins using name "Phone-A" with a fresh/different X25519 keypair
    const impostor = spawnNode('Phone-A', bus, createMemoryStorage());
    impostor.start();

    const bOnImpostor = impostor.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    impostor.requestConnectionTo(bOnImpostor.endpointId);

    const bSnap = phoneB.getSnapshot();
    const flaggedPeer = bSnap.peers.find((p) => p.name === 'Phone-A');
    expect(flaggedPeer?.keyMismatch).toBe(true);
    expect(bSnap.pendingRequest?.keyChangedWarning).toBe(true);
    expect(flaggedPeer?.isConnected).toBe(false);
  });
});
