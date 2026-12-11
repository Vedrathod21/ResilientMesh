import {
  canForwardMessage,
  isMessageExpired,
  isValidMessage,
  type Message,
  MessageType,
} from '../models/Message';
import type { KeyValueStorage } from './PeerStore';

const DURABLE_KEY_PREFIX = 'resilientmesh_durable_v1';
const SCHEMA_VERSION = 1;

export interface PersistedSeenEntry {
  id: string;
  expiresAt: number;
}

export interface PersistedMeshState {
  schemaVersion: number;
  messages: Message[];
  pendingQueue: Record<string, Message[]>;
  seenIds: PersistedSeenEntry[];
  updatedAt: number;
}

export interface HydratedMeshResult {
  messages: Message[];
  pendingQueue: Map<string, Message[]>;
  seenIds: Map<string, number>;
  prunedExpiredPending: number;
  prunedExpiredSeen: number;
  corruptRecovered: boolean;
}

export interface DurableStoreStatus {
  restoredMessages: number;
  restoredQueued: number;
  restoredSeenIds: number;
  prunedOnWake: number;
  corruptRecovered: boolean;
  lastSavedAt: number | null;
  lastError: string | null;
}

export interface DurableMeshStore {
  load(now?: number): HydratedMeshResult;
  save(
    messages: Message[],
    pendingQueue: Map<string, Message[]>,
    seenIds: Map<string, number>,
    now?: number
  ): { ok: boolean; error?: string };
  clear(): void;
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
 * Priority 2 — Durable local persistence for message history, Store-and-Forward
 * pending queue, and seen-ID dedup cache across tab reloads / process death.
 *
 * Mirrors the planned Android Room entities (MessageEntity, PendingPacketEntity, SeenIdEntity).
 */
export class LocalStorageMeshStore implements DurableMeshStore {
  private readonly storage: KeyValueStorage;
  private readonly storageKey: string;
  private readonly maxMessages: number;
  private readonly maxStorePerTarget: number;
  private readonly maxSeenIds: number;

  constructor(
    scope: string,
    options: {
      storage?: KeyValueStorage;
      maxMessages?: number;
      maxStorePerTarget?: number;
      maxSeenIds?: number;
    } = {}
  ) {
    if (options.storage) {
      this.storage = options.storage;
    } else if (typeof localStorage !== 'undefined') {
      this.storage = localStorage;
    } else {
      this.storage = createMemoryStorage();
    }
    const cleanScope = scope.trim() || 'default';
    this.storageKey = `${DURABLE_KEY_PREFIX}:${cleanScope}`;
    this.maxMessages = options.maxMessages ?? 200;
    this.maxStorePerTarget = options.maxStorePerTarget ?? 100;
    this.maxSeenIds = options.maxSeenIds ?? 1000;
  }

  load(now: number = Date.now()): HydratedMeshResult {
    const empty: HydratedMeshResult = {
      messages: [],
      pendingQueue: new Map(),
      seenIds: new Map(),
      prunedExpiredPending: 0,
      prunedExpiredSeen: 0,
      corruptRecovered: false,
    };

    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return empty;

      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        return { ...empty, corruptRecovered: true };
      }

      const record = parsed as Partial<PersistedMeshState>;
      if (record.schemaVersion !== SCHEMA_VERSION) {
        return { ...empty, corruptRecovered: true };
      }

      // 1. Hydrate message history
      const messages: Message[] = [];
      if (Array.isArray(record.messages)) {
        for (const item of record.messages) {
          if (item && typeof item === 'object' && isValidMessage(item as Message)) {
            messages.push(item as Message);
          }
        }
      }
      const trimmedMessages = messages
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-this.maxMessages);

      // 2. Hydrate Store-and-Forward pending queue (prune expired on wake; preserve SOS)
      const pendingQueue = new Map<string, Message[]>();
      let prunedExpiredPending = 0;

      if (record.pendingQueue && typeof record.pendingQueue === 'object') {
        for (const [target, list] of Object.entries(record.pendingQueue)) {
          if (!target.trim() || !Array.isArray(list)) continue;
          const validForTarget: Message[] = [];
          for (const rawMsg of list) {
            if (!rawMsg || typeof rawMsg !== 'object') continue;
            const msg = rawMsg as Message;
            if (!isValidMessage(msg)) continue;
            if (isMessageExpired(msg, now) || !canForwardMessage(msg, undefined, now)) {
              prunedExpiredPending++;
              continue;
            }
            if (!validForTarget.some((m) => m.id === msg.id)) {
              validForTarget.push(msg);
            }
          }
          // Enforce per-target cap preserving SOS messages
          while (validForTarget.length > this.maxStorePerTarget) {
            const evictIdx = validForTarget.findIndex(
              (m) => !m.isEmergency && m.type !== MessageType.SOS
            );
            validForTarget.splice(evictIdx >= 0 ? evictIdx : 0, 1);
          }
          if (validForTarget.length > 0) {
            pendingQueue.set(target, validForTarget);
          }
        }
      }

      // 3. Hydrate seen-ID dedup cache (prune expired IDs on wake)
      const seenIds = new Map<string, number>();
      let prunedExpiredSeen = 0;
      if (Array.isArray(record.seenIds)) {
        for (const entry of record.seenIds) {
          if (!entry || typeof entry !== 'object') continue;
          const { id, expiresAt } = entry as Partial<PersistedSeenEntry>;
          if (typeof id !== 'string' || !id.trim() || typeof expiresAt !== 'number') continue;
          if (!Number.isFinite(expiresAt) || expiresAt <= now) {
            prunedExpiredSeen++;
            continue;
          }
          seenIds.set(id, expiresAt);
        }
      }
      while (seenIds.size > this.maxSeenIds) {
        const oldest = seenIds.keys().next().value;
        if (oldest === undefined) break;
        seenIds.delete(oldest);
      }

      return {
        messages: trimmedMessages,
        pendingQueue,
        seenIds,
        prunedExpiredPending,
        prunedExpiredSeen,
        corruptRecovered: false,
      };
    } catch {
      return { ...empty, corruptRecovered: true };
    }
  }

  save(
    messages: Message[],
    pendingQueue: Map<string, Message[]>,
    seenIds: Map<string, number>,
    now: number = Date.now()
  ): { ok: boolean; error?: string } {
    const serializedPending: Record<string, Message[]> = {};
    for (const [target, list] of pendingQueue.entries()) {
      if (list.length > 0) {
        serializedPending[target] = list;
      }
    }

    const serializedSeen: PersistedSeenEntry[] = [];
    for (const [id, expiresAt] of seenIds.entries()) {
      if (expiresAt > now) {
        serializedSeen.push({ id, expiresAt });
      }
    }

    const payload: PersistedMeshState = {
      schemaVersion: SCHEMA_VERSION,
      messages: messages.slice(-this.maxMessages),
      pendingQueue: serializedPending,
      seenIds: serializedSeen.slice(-this.maxSeenIds),
      updatedAt: now,
    };

    try {
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
      return { ok: true };
    } catch (err) {
      // QuotaExceededError recovery: keep SOS + recent 40 messages + pending queue, retry once
      try {
        const emergencyMsgs = payload.messages.filter(
          (m) => m.isEmergency || m.type === MessageType.SOS
        );
        const recentNonEmergency = payload.messages
          .filter((m) => !m.isEmergency && m.type !== MessageType.SOS)
          .slice(-40);
        const compacted: PersistedMeshState = {
          ...payload,
          messages: [...emergencyMsgs, ...recentNonEmergency]
            .sort((a, b) => a.timestamp - b.timestamp)
            .slice(-this.maxMessages),
          seenIds: payload.seenIds.slice(-250),
        };
        this.storage.setItem(this.storageKey, JSON.stringify(compacted));
        return { ok: true };
      } catch {
        const msg = err instanceof Error ? err.message : 'Storage write failed';
        return { ok: false, error: msg };
      }
    }
  }

  clear(): void {
    this.storage.removeItem(this.storageKey);
  }
}
