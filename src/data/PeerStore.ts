import { createPeer, type Peer } from '../models/Peer';

const STORAGE_KEY = 'resilientmesh_trusted_peers';

interface StoredPeerRecord {
  endpointId: string;
  name: string;
  lastSeen: number;
  isTrusted: boolean;
}

/**
 * Lightweight persistent store for trusted peers (Phase 2).
 * Uses localStorage + JSON, matching SharedPreferences semantics from Android PeerStore.
 */
export class PeerStore {
  getTrustedPeers(): Peer[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? '[]';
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
          })
        )
        .filter((p) => p.endpointId.trim().length > 0 || p.name.trim().length > 0);
    } catch {
      return [];
    }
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
    localStorage.removeItem(STORAGE_KEY);
  }

  private write(peers: Peer[]): void {
    const serialized: StoredPeerRecord[] = peers.map((p) => ({
      endpointId: p.endpointId,
      name: p.name,
      lastSeen: p.lastSeen,
      isTrusted: true,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(serialized));
  }
}
