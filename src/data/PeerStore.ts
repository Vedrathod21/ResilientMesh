import { createPeer, type Peer } from '../models/Peer';

const STORAGE_KEY = 'resilientmesh_trusted_peers';

interface StoredPeerRecord {
  endpointId: string;
  name: string;
  lastSeen: number;
  isTrusted: boolean;
  publicKey?: string;
  keyFingerprint?: string;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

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

/**
 * Lightweight persistent store for trusted peers (Phase 2 + Priority 3 public-key pinning).
 * Uses localStorage + JSON, matching SharedPreferences semantics from Android PeerStore.
 */
export class PeerStore {
  private readonly storage: KeyValueStorage;
  private readonly storageKey: string;

  constructor(storage?: KeyValueStorage, scope?: string) {
    if (storage) {
      this.storage = storage;
    } else if (typeof localStorage !== 'undefined') {
      this.storage = localStorage;
    } else {
      this.storage = createMemoryStorage();
    }
    this.storageKey = scope?.trim() ? `${STORAGE_KEY}:${scope.trim()}` : STORAGE_KEY;
  }

  getTrustedPeers(): Peer[] {
    try {
      const raw = this.storage.getItem(this.storageKey) ?? '[]';
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item): item is StoredPeerRecord => typeof item === 'object' && item !== null)
        .map((obj) =>
          createPeer({
            endpointId: typeof obj.endpointId === 'string' ? obj.endpointId : '',
            name: typeof obj.name === 'string' && obj.name ? obj.name : 'Unknown',
            isConnected: false,
            lastSeen: typeof obj.lastSeen === 'number' ? obj.lastSeen : 0,
            isTrusted: true,
            publicKey: typeof obj.publicKey === 'string' ? obj.publicKey : undefined,
            keyFingerprint:
              typeof obj.keyFingerprint === 'string' ? obj.keyFingerprint : undefined,
          })
        )
        .filter((p) => p.endpointId.trim().length > 0 || p.name.trim().length > 0);
    } catch {
      return [];
    }
  }

  getTrustedPeer(name: string): Peer | null {
    return this.getTrustedPeers().find((p) => p.name === name) ?? null;
  }

  saveTrustedPeer(peer: Peer): void {
    const current = this.getTrustedPeers();
    // Prefer matching by name for persistence across endpointId changes
    const idx = current.findIndex((p) => p.name === peer.name);
    const toSave: Peer = {
      ...peer,
      isTrusted: true,
      lastSeen: Date.now(),
    };
    if (idx >= 0) {
      current[idx] = toSave;
    } else {
      current.push(toSave);
    }
    this.write(current);
  }

  removeTrustedPeer(name: string): void {
    const current = this.getTrustedPeers().filter((p) => p.name !== name);
    this.write(current);
  }

  isTrusted(name: string): boolean {
    return this.getTrustedPeers().some((p) => p.name === name);
  }

  clearAll(): void {
    this.storage.removeItem(this.storageKey);
  }

  private write(peers: Peer[]): void {
    const serialized: StoredPeerRecord[] = peers.map((p) => ({
      endpointId: p.endpointId,
      name: p.name,
      lastSeen: p.lastSeen,
      isTrusted: true,
      publicKey: p.publicKey,
      keyFingerprint: p.keyFingerprint,
    }));
    this.storage.setItem(this.storageKey, JSON.stringify(serialized));
  }
}
