import { x25519 } from '@noble/curves/ed25519.js';
import {
  base64ToBytes,
  buildMessageAad,
  bytesToBase64,
  computeKeyFingerprint,
  computePairwiseSafetyCode,
  type CryptoEngine,
  decodeE2EContent,
  encodeE2EContent,
  isE2EContent,
  X25519CryptoEngine,
} from '../crypto/CryptoEngine';
import { LocationHelper, type LocationFix } from '../data/LocationHelper';
import {
  type DurableMeshStore,
  type DurableStoreStatus,
  LocalStorageMeshStore,
} from '../data/MeshStore';
import { PeerStore, type KeyValueStorage } from '../data/PeerStore';
import {
  DEFAULT_SOS_BOOST_DURATION_MS,
  DISCOVERY_PROFILES,
  type DiscoveryPhase,
  type DiscoveryProfileId,
  type DiscoveryProfileSpec,
  loadDiscoveryProfile,
  saveDiscoveryProfile,
} from './DiscoveryProfile';
import {
  canForwardMessage,
  createMessage,
  getExpiresAt,
  isMessageExpired,
  isValidMessage,
  type Message,
  messageFromPayloadBytes,
  messageToPayloadBytes,
  MessageType,
  MESSAGE_CONSTANTS,
  nextHopMessage,
} from '../models/Message';
import { createPeer, type Peer } from '../models/Peer';

export interface PendingConnectionRequest {
  endpointId: string;
  name: string;
  authToken: string;
  publicKey?: string;
  keyFingerprint?: string;
  pairwiseSafetyCode?: string;
  keyChangedWarning?: boolean;
}

export interface MeshMetrics {
  messagesSent: number;
  messagesReceived: number;
  messagesRelayed: number;
  duplicatesSuppressed: number;
  expiredDropped: number;
  queueOverflows: number;
  malformedDropped: number;
  midSendFailures: number;
  cryptoEncrypted: number;
  cryptoDecrypted: number;
  cryptoFailures: number;
  heartbeatsEmitted: number;
  sosBoostsTriggered: number;
}

export type DiagnosticEventKind =
  | 'TX'
  | 'RX'
  | 'FWD'
  | 'DEDUP'
  | 'EXPIRE'
  | 'QUEUE'
  | 'FLUSH'
  | 'DROP'
  | 'CONN'
  | 'ERR';

export interface DiagnosticEvent {
  id: string;
  timestamp: number;
  kind: DiagnosticEventKind;
  detail: string;
  messageId?: string;
  hopCount?: number;
  type?: MessageType;
  isEmergency?: boolean;
}

export interface MeshSnapshot {
  localName: string;
  isDiscovering: boolean;
  peers: Peer[];
  messages: Message[];
  status: string;
  pendingRequest: PendingConnectionRequest | null;
  autoAcceptTrusted: boolean;
  seenCount: number;
  pendingStoreSize: number;
  metrics: MeshMetrics;
  diagnosticLogs: DiagnosticEvent[];
  blockedPeers: string[];
  durableStatus: DurableStoreStatus;
  cryptoEnabled: boolean;
  localPublicKey: string;
  localKeyFingerprint: string;
  discoveryProfile: DiscoveryProfileId;
  effectiveProfile: DiscoveryProfileId;
  discoverySpec: DiscoveryProfileSpec;
  discoveryPhase: DiscoveryPhase;
  sosBoostUntil: number | null;
}

export type WirePacket =
  | { kind: 'DISCOVER'; fromId: string; fromName: string; publicKey?: string }
  | { kind: 'ADVERTISE'; fromId: string; fromName: string; publicKey?: string }
  | {
      kind: 'CONN_REQUEST';
      fromId: string;
      fromName: string;
      targetId: string;
      authToken: string;
      publicKey?: string;
    }
  | { kind: 'CONN_ACCEPT'; fromId: string; fromName: string; targetId: string; publicKey?: string }
  | { kind: 'CONN_REJECT'; fromId: string; targetId: string }
  | { kind: 'DISCONNECT'; fromId: string; targetId: string }
  | { kind: 'PAYLOAD'; fromId: string; targetIds: string[]; bytes: number[] };

export interface PacketTransport {
  post(packet: WirePacket): boolean;
  onPacket(handler: (packet: WirePacket) => void): () => void;
  close(): void;
}

class BroadcastPacketTransport implements PacketTransport {
  private readonly channel: BroadcastChannel;

  constructor(channelName: string) {
    this.channel = new BroadcastChannel(channelName);
  }

  post(packet: WirePacket): boolean {
    try {
      this.channel.postMessage(packet);
      return true;
    } catch {
      return false;
    }
  }

  onPacket(handler: (packet: WirePacket) => void): () => void {
    const listener = (event: MessageEvent<WirePacket>) => {
      handler(event.data);
    };
    this.channel.addEventListener('message', listener);
    return () => {
      this.channel.removeEventListener('message', listener);
    };
  }

  close(): void {
    this.channel.close();
  }
}

export interface MeshManagerOptions {
  channelName?: string;
  transportFactory?: () => PacketTransport;
  peerStore?: PeerStore;
  meshStore?: DurableMeshStore;
  cryptoEngine?: CryptoEngine;
  nowProvider?: () => number;
  advertiseIntervalMs?: number;
  stalePeerTimeoutMs?: number;
  initialProfile?: DiscoveryProfileId;
  profileStorage?: KeyValueStorage;
  sosBoostDurationMs?: number;
}

export const MESH_LIMITS = {
  MAX_STORE: 100,
  MAX_SEEN_IDS: 1000,
  MAX_DIAGNOSTIC_LOGS: 120,
  MAX_MESSAGES: 200,
  ADVERTISE_INTERVAL_MS: 3000,
  PEER_STALE_TIMEOUT_MS: 15_000,
} as const;

const DEFAULT_CHANNEL_NAME = 'resilientmesh_mvp_p2p';

/**
 * Phase 4 + Field-Test Hardened MeshConnectionManager
 * - Cross-tab P2P mesh discovery & payload exchange via BroadcastChannel (or injected PacketTransport)
 * - Bounded seen-ID dedup cache (duplicate storm protection)
 * - Emergency-preserving store-and-forward queue overflow eviction + mid-send disconnect protection
 * - Stale peer timeout pruning & pagehide disconnect cleanup
 * - Lab link-isolation filter (blockedPeerNames) for deterministic 3-node A—B—C multi-hop trials
 * - Live protocol metrics & diagnostic event log ring buffer
 */
export class MeshConnectionManager {
  private readonly localName: string;
  private readonly localEndpointId: string;
  private readonly peerStore: PeerStore;
  private readonly meshStore: DurableMeshStore;
  private readonly cryptoEngine: CryptoEngine;
  private readonly now: () => number;
  private readonly channelName: string;
  private readonly transportFactory?: () => PacketTransport;
  private readonly explicitAdvertiseIntervalMs?: number;
  private readonly explicitStalePeerTimeoutMs?: number;
  private readonly profileStorage?: KeyValueStorage;
  private readonly sosBoostDurationMs: number;

  private peersMap = new Map<string, Peer>();
  private messagesList: Message[] = [];
  private statusText = 'Ready — Offline Mode';
  private pendingRequestState: PendingConnectionRequest | null = null;
  private discovering = false;
  private hasStartedOnce = false;
  private discoveryProfile: DiscoveryProfileId;
  private dutySleeping = false;
  private sosBoostUntil: number | null = null;
  private useProfileTiming = false;

  private connectedEndpoints = new Map<string, string>();
  private pendingEndpoints = new Map<string, string>();
  private autoAcceptTrusted = true;

  private seenMessageIds = new Map<string, number>();
  private pendingStore = new Map<string, Message[]>();
  private blockedPeerNames = new Set<string>();

  private metrics: MeshMetrics = {
    messagesSent: 0,
    messagesReceived: 0,
    messagesRelayed: 0,
    duplicatesSuppressed: 0,
    expiredDropped: 0,
    queueOverflows: 0,
    malformedDropped: 0,
    midSendFailures: 0,
    cryptoEncrypted: 0,
    cryptoDecrypted: 0,
    cryptoFailures: 0,
    heartbeatsEmitted: 0,
    sosBoostsTriggered: 0,
  };
  private durableStatus: DurableStoreStatus = {
    restoredMessages: 0,
    restoredQueued: 0,
    restoredSeenIds: 0,
    prunedOnWake: 0,
    corruptRecovered: false,
    lastSavedAt: null,
    lastError: null,
  };
  private diagnosticLogs: DiagnosticEvent[] = [];

  private transport: PacketTransport | null = null;
  private unsubTransport: (() => void) | null = null;
  private advertiseTimer: ReturnType<typeof setInterval> | null = null;
  private dutyWindowTimer: ReturnType<typeof setTimeout> | null = null;
  private pageHideHandler: (() => void) | null = null;
  private listeners = new Set<(snapshot: MeshSnapshot) => void>();

  constructor(localName: string, options: MeshManagerOptions = {}) {
    this.localName = localName;
    this.localEndpointId = `ep-${Math.random().toString(36).slice(2, 10)}`;
    this.now = options.nowProvider ?? (() => Date.now());
    this.peerStore = options.peerStore ?? new PeerStore(undefined, localName);
    this.meshStore =
      options.meshStore ??
      new LocalStorageMeshStore(localName, {
        maxMessages: MESH_LIMITS.MAX_MESSAGES,
        maxStorePerTarget: MESH_LIMITS.MAX_STORE,
        maxSeenIds: MESH_LIMITS.MAX_SEEN_IDS,
      });
    this.cryptoEngine = options.cryptoEngine ?? new X25519CryptoEngine(localName);
    this.channelName = options.channelName ?? DEFAULT_CHANNEL_NAME;
    this.transportFactory = options.transportFactory;
    this.explicitAdvertiseIntervalMs = options.advertiseIntervalMs;
    this.explicitStalePeerTimeoutMs = options.stalePeerTimeoutMs;
    this.profileStorage = options.profileStorage;
    this.sosBoostDurationMs = options.sosBoostDurationMs ?? DEFAULT_SOS_BOOST_DURATION_MS;
    this.discoveryProfile =
      options.initialProfile ?? loadDiscoveryProfile(localName, options.profileStorage);

    this.hydrateFromStore();
    this.loadTrustedPeersIntoMap();
    this.updateStatus(false);
  }

  private hydrateFromStore(): void {
    const currentNow = this.now();
    const hydrated = this.meshStore.load(currentNow);
    this.messagesList = hydrated.messages;
    this.pendingStore = hydrated.pendingQueue;
    this.seenMessageIds = hydrated.seenIds;
    this.metrics.expiredDropped += hydrated.prunedExpiredPending;

    const restoredQueued = this.getPendingStoreSize();
    const prunedOnWake = hydrated.prunedExpiredPending + hydrated.prunedExpiredSeen;
    this.durableStatus = {
      restoredMessages: hydrated.messages.length,
      restoredQueued,
      restoredSeenIds: hydrated.seenIds.size,
      prunedOnWake,
      corruptRecovered: hydrated.corruptRecovered,
      lastSavedAt: null,
      lastError: null,
    };

    if (hydrated.corruptRecovered) {
      this.addDiagnostic('ERR', 'Recovered from corrupt durable store payload');
    }
    if (
      hydrated.messages.length > 0 ||
      restoredQueued > 0 ||
      hydrated.seenIds.size > 0 ||
      prunedOnWake > 0
    ) {
      this.addDiagnostic(
        'CONN',
        `Hydrated durable state: ${hydrated.messages.length} msg(s), ${restoredQueued} queued, ${hydrated.seenIds.size} seen ID(s)${prunedOnWake > 0 ? ` (${prunedOnWake} expired pruned)` : ''}`
      );
    }
  }

  private persistState(): void {
    const currentNow = this.now();
    const result = this.meshStore.save(
      this.messagesList,
      this.pendingStore,
      this.seenMessageIds,
      currentNow
    );
    if (result.ok) {
      this.durableStatus = {
        ...this.durableStatus,
        lastSavedAt: currentNow,
        lastError: null,
      };
    } else {
      this.durableStatus = {
        ...this.durableStatus,
        lastError: result.error ?? 'Storage write failed',
      };
      this.addDiagnostic('ERR', `Durable store write failed: ${this.durableStatus.lastError}`);
    }
  }

  subscribe(listener: (snapshot: MeshSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): MeshSnapshot {
    const effective = this.getEffectiveProfileId();
    const spec = DISCOVERY_PROFILES[effective];
    return {
      localName: this.localName,
      isDiscovering: this.discovering,
      peers: Array.from(this.peersMap.values()).sort((a, b) => {
        if (a.isConnected !== b.isConnected) return a.isConnected ? -1 : 1;
        if (a.isTrusted !== b.isTrusted) return a.isTrusted ? -1 : 1;
        return b.lastSeen - a.lastSeen;
      }),
      messages: [...this.messagesList],
      status: this.statusText,
      pendingRequest: this.pendingRequestState,
      autoAcceptTrusted: this.autoAcceptTrusted,
      seenCount: this.seenMessageIds.size,
      pendingStoreSize: this.getPendingStoreSize(),
      metrics: { ...this.metrics },
      diagnosticLogs: [...this.diagnosticLogs],
      blockedPeers: Array.from(this.blockedPeerNames).sort(),
      durableStatus: { ...this.durableStatus },
      cryptoEnabled: this.cryptoEngine.isEnabled(),
      localPublicKey: this.cryptoEngine.publicIdentityBase64(),
      localKeyFingerprint: this.cryptoEngine.fingerprint(),
      discoveryProfile: this.discoveryProfile,
      effectiveProfile: effective,
      discoverySpec: spec,
      discoveryPhase: this.resolveDiscoveryPhase(effective),
      sosBoostUntil: this.isSosBoostActive() ? this.sosBoostUntil : null,
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private addDiagnostic(
    kind: DiagnosticEventKind,
    detail: string,
    msg?: Pick<Message, 'id' | 'hopCount' | 'type' | 'isEmergency'>
  ): void {
    const entry: DiagnosticEvent = {
      id: `diag-${this.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: this.now(),
      kind,
      detail,
      messageId: msg?.id,
      hopCount: msg?.hopCount,
      type: msg?.type,
      isEmergency: msg?.isEmergency,
    };
    this.diagnosticLogs = [entry, ...this.diagnosticLogs].slice(0, MESH_LIMITS.MAX_DIAGNOSTIC_LOGS);
  }

  private loadTrustedPeersIntoMap(): void {
    const trusted = this.peerStore.getTrustedPeers();
    for (const p of trusted) {
      const key = p.endpointId.trim() ? p.endpointId : `trusted-${p.name}`;
      this.peersMap.set(key, p);
    }
  }

  private isSosBoostActive(now: number = this.now()): boolean {
    return this.sosBoostUntil !== null && now < this.sosBoostUntil;
  }

  private getEffectiveProfileId(now: number = this.now()): DiscoveryProfileId {
    return this.isSosBoostActive(now) ? 'aggressive' : this.discoveryProfile;
  }

  private resolveDiscoveryPhase(effective: DiscoveryProfileId): DiscoveryPhase {
    if (!this.discovering) return 'stopped';
    if (this.isSosBoostActive()) return 'sos-boost';
    if (effective === 'aggressive') return 'active';
    return this.dutySleeping ? 'duty-sleep' : 'active';
  }

  private resolveAdvertiseIntervalMs(): number {
    if (!this.useProfileTiming && this.explicitAdvertiseIntervalMs !== undefined && !this.isSosBoostActive()) {
      return this.explicitAdvertiseIntervalMs;
    }
    return DISCOVERY_PROFILES[this.getEffectiveProfileId()].advertiseIntervalMs;
  }

  private resolveStalePeerTimeoutMs(): number {
    if (!this.useProfileTiming && this.explicitStalePeerTimeoutMs !== undefined && !this.isSosBoostActive()) {
      return this.explicitStalePeerTimeoutMs;
    }
    return DISCOVERY_PROFILES[this.getEffectiveProfileId()].stalePeerTimeoutMs;
  }

  private clearDiscoveryTimers(): void {
    if (this.advertiseTimer !== null) {
      clearInterval(this.advertiseTimer);
      this.advertiseTimer = null;
    }
    if (this.dutyWindowTimer !== null) {
      clearTimeout(this.dutyWindowTimer);
      this.dutyWindowTimer = null;
    }
  }

  private emitDiscoveryBeacon(includeDiscover: boolean): void {
    if (!this.transport || !this.discovering) return;
    const localPub = this.cryptoEngine.publicIdentityBase64() || undefined;
    this.postPacket({
      kind: 'ADVERTISE',
      fromId: this.localEndpointId,
      fromName: this.localName,
      publicKey: localPub,
    });
    this.metrics.heartbeatsEmitted++;
    if (includeDiscover) {
      this.postPacket({
        kind: 'DISCOVER',
        fromId: this.localEndpointId,
        fromName: this.localName,
        publicKey: localPub,
      });
    }
    this.scheduleDutyWindow();
  }

  private scheduleDutyWindow(): void {
    if (this.dutyWindowTimer !== null) {
      clearTimeout(this.dutyWindowTimer);
      this.dutyWindowTimer = null;
    }
    const effective = this.getEffectiveProfileId();
    const spec = DISCOVERY_PROFILES[effective];
    if (!this.discovering || effective === 'aggressive') {
      this.dutySleeping = false;
      return;
    }
    this.dutySleeping = false;
    this.dutyWindowTimer = setTimeout(() => {
      if (this.discovering && this.getEffectiveProfileId() !== 'aggressive') {
        this.dutySleeping = true;
        this.emit();
      }
    }, spec.activeWindowMs);
  }

  private armAdvertiseTimer(): void {
    if (this.advertiseTimer !== null) {
      clearInterval(this.advertiseTimer);
      this.advertiseTimer = null;
    }
    if (!this.discovering || !this.transport) return;

    const intervalMs = this.resolveAdvertiseIntervalMs();
    this.advertiseTimer = setInterval(() => {
      if (!this.discovering) return;
      if (this.sosBoostUntil !== null && this.now() >= this.sosBoostUntil) {
        this.sosBoostUntil = null;
        this.addDiagnostic(
          'CONN',
          `SOS Boost window ended — returning to ${DISCOVERY_PROFILES[this.discoveryProfile].label}`
        );
        this.armAdvertiseTimer();
        this.updateStatus();
        return;
      }
      this.pruneStalePeers();
      const effective = this.getEffectiveProfileId();
      this.emitDiscoveryBeacon(effective !== 'aggressive');
      this.emit();
    }, intervalMs);
  }

  start(): void {
    if (this.discovering) return;
    this.discovering = true;
    this.hasStartedOnce = true;
    this.dutySleeping = false;
    this.loadTrustedPeersIntoMap();

    if (this.transportFactory) {
      this.transport = this.transportFactory();
    } else if (typeof BroadcastChannel !== 'undefined') {
      this.transport = new BroadcastPacketTransport(this.channelName);
    }

    if (this.transport) {
      this.unsubTransport = this.transport.onPacket((packet) => {
        this.handleWirePacket(packet);
      });
      this.emitDiscoveryBeacon(true);
      this.armAdvertiseTimer();
    }

    if (typeof window !== 'undefined' && !this.pageHideHandler) {
      this.pageHideHandler = () => {
        this.sendDisconnectAll();
      };
      window.addEventListener('pagehide', this.pageHideHandler);
    }

    const spec = DISCOVERY_PROFILES[this.getEffectiveProfileId()];
    this.addDiagnostic('CONN', `Discovery started as ${this.localName} (${spec.shortLabel})`);
    this.updateStatus();
  }

  stop(): void {
    this.discovering = false;
    this.dutySleeping = false;
    this.sosBoostUntil = null;
    this.clearDiscoveryTimers();
    if (typeof window !== 'undefined' && this.pageHideHandler) {
      window.removeEventListener('pagehide', this.pageHideHandler);
      this.pageHideHandler = null;
    }
    if (this.unsubTransport) {
      this.unsubTransport();
      this.unsubTransport = null;
    }
    if (this.transport) {
      this.sendDisconnectAll();
      this.transport.close();
      this.transport = null;
    }
    this.connectedEndpoints.clear();
    this.pendingEndpoints.clear();
    this.pendingRequestState = null;

    this.peersMap.clear();
    this.loadTrustedPeersIntoMap();
    this.addDiagnostic('CONN', 'Discovery stopped');
    this.statusText = 'Stopped';
    this.emit();
  }

  setDiscoveryProfile(profile: DiscoveryProfileId): void {
    this.discoveryProfile = profile;
    this.useProfileTiming = true;
    saveDiscoveryProfile(profile, this.localName, this.profileStorage);
    if (profile === 'aggressive') {
      this.sosBoostUntil = null;
    }
    const spec = DISCOVERY_PROFILES[profile];
    this.addDiagnostic('CONN', `Discovery profile set to ${spec.label} (${spec.shortLabel})`);
    if (this.discovering) {
      this.emitDiscoveryBeacon(true);
      this.armAdvertiseTimer();
    }
    this.updateStatus();
  }

  triggerDiscoveryBurst(): void {
    if (!this.discovering) {
      this.start();
      return;
    }
    this.dutySleeping = false;
    this.emitDiscoveryBeacon(true);
    this.addDiagnostic('CONN', 'Manual discovery scan burst triggered');
    this.emit();
  }

  clearSosBoost(): void {
    if (this.sosBoostUntil === null) return;
    this.sosBoostUntil = null;
    this.addDiagnostic(
      'CONN',
      `SOS Boost cleared — returning to ${DISCOVERY_PROFILES[this.discoveryProfile].label}`
    );
    if (this.discovering) {
      this.armAdvertiseTimer();
      this.scheduleDutyWindow();
    }
    this.updateStatus();
  }

  private sendDisconnectAll(): void {
    for (const endpointId of this.connectedEndpoints.keys()) {
      this.postPacket({
        kind: 'DISCONNECT',
        fromId: this.localEndpointId,
        targetId: endpointId,
      });
    }
  }

  private postPacket(packet: WirePacket): boolean {
    if (!this.transport) return false;
    return this.transport.post(packet);
  }

  private isNameBlocked(name: string | undefined): boolean {
    if (!name) return false;
    return this.blockedPeerNames.has(name);
  }

  private handleWirePacket(packet: WirePacket): void {
    if (!packet || typeof packet !== 'object') return;
    if ('fromId' in packet && packet.fromId === this.localEndpointId) return;

    const senderName =
      'fromName' in packet ? packet.fromName : this.peersMap.get(packet.fromId)?.name;
    if (this.isNameBlocked(senderName)) {
      return;
    }

    switch (packet.kind) {
      case 'DISCOVER': {
        this.postPacket({
          kind: 'ADVERTISE',
          fromId: this.localEndpointId,
          fromName: this.localName,
          publicKey: this.cryptoEngine.publicIdentityBase64() || undefined,
        });
        this.onEndpointFound(packet.fromId, packet.fromName, packet.publicKey);
        break;
      }
      case 'ADVERTISE': {
        this.onEndpointFound(packet.fromId, packet.fromName, packet.publicKey);
        break;
      }
      case 'CONN_REQUEST': {
        if (packet.targetId !== this.localEndpointId) return;
        this.onConnectionInitiated(
          packet.fromId,
          packet.fromName,
          packet.authToken,
          packet.publicKey
        );
        break;
      }
      case 'CONN_ACCEPT': {
        if (packet.targetId !== this.localEndpointId) return;
        this.onConnectionAccepted(packet.fromId, packet.fromName, packet.publicKey);
        break;
      }
      case 'CONN_REJECT': {
        if (packet.targetId !== this.localEndpointId) return;
        this.pendingEndpoints.delete(packet.fromId);
        if (this.pendingRequestState?.endpointId === packet.fromId) {
          this.pendingRequestState = null;
        }
        this.addDiagnostic('CONN', `Connection rejected by ${this.peersMap.get(packet.fromId)?.name ?? packet.fromId}`);
        this.updateStatus();
        break;
      }
      case 'DISCONNECT': {
        if (packet.targetId !== this.localEndpointId) return;
        this.onDisconnected(packet.fromId);
        break;
      }
      case 'PAYLOAD': {
        if (!packet.targetIds.includes(this.localEndpointId)) return;
        if (!this.connectedEndpoints.has(packet.fromId)) return;
        this.onPayloadReceived(packet.fromId, new Uint8Array(packet.bytes));
        break;
      }
    }
  }

  private computeFingerprintForB64(publicKeyB64: string | undefined): string | undefined {
    if (!publicKeyB64) return undefined;
    const raw = base64ToBytes(publicKeyB64);
    if (!raw || raw.length === 0) return undefined;
    return computeKeyFingerprint(raw);
  }

  private onEndpointFound(endpointId: string, name: string, publicKey?: string): void {
    // Remove placeholder trusted entry when real endpointId appears
    const placeholderKey = `trusted-${name}`;
    if (this.peersMap.has(placeholderKey)) {
      this.peersMap.delete(placeholderKey);
    }

    // Prune stale disconnected endpoints with the same peer name (e.g. after remote tab reload)
    for (const [existingId, existingPeer] of this.peersMap.entries()) {
      if (
        existingId !== endpointId &&
        existingPeer.name === name &&
        !existingPeer.isSimulated &&
        !this.connectedEndpoints.has(existingId)
      ) {
        this.peersMap.delete(existingId);
      }
    }

    const existing = this.peersMap.get(endpointId);
    const trustedRecord = this.peerStore.getTrustedPeer(name);
    const trusted = trustedRecord !== null;
    const isAlreadyConnected = this.connectedEndpoints.has(endpointId);

    const pinnedKey = trustedRecord?.publicKey;
    const keyMismatch = Boolean(pinnedKey && publicKey && pinnedKey !== publicKey);
    const resolvedPubKey = publicKey ?? existing?.publicKey ?? pinnedKey;
    const resolvedFp =
      this.computeFingerprintForB64(resolvedPubKey) ??
      existing?.keyFingerprint ??
      trustedRecord?.keyFingerprint;

    this.updatePeer(endpointId, name, isAlreadyConnected, trusted, existing?.isSimulated ?? false, {
      publicKey: resolvedPubKey,
      keyFingerprint: resolvedFp,
      keyMismatch,
    });

    if (keyMismatch) {
      this.addDiagnostic(
        'ERR',
        `Public key mismatch detected for trusted peer ${name} — auto-connect blocked`
      );
      return;
    }

    if (trusted && !isAlreadyConnected && !this.pendingEndpoints.has(endpointId)) {
      this.requestConnectionTo(endpointId);
    }
  }

  private onConnectionInitiated(
    endpointId: string,
    name: string,
    authToken: string,
    publicKey?: string
  ): void {
    const existing = this.peersMap.get(endpointId);
    const trustedRecord = this.peerStore.getTrustedPeer(name);
    const trusted = trustedRecord !== null;

    const resolvedPubKey = publicKey ?? existing?.publicKey ?? trustedRecord?.publicKey;
    const keyChangedWarning = Boolean(
      trustedRecord?.publicKey && resolvedPubKey && trustedRecord.publicKey !== resolvedPubKey
    );
    const keyFingerprint =
      this.computeFingerprintForB64(resolvedPubKey) ??
      existing?.keyFingerprint ??
      trustedRecord?.keyFingerprint;

    if (existing || resolvedPubKey) {
      this.updatePeer(
        endpointId,
        name,
        this.connectedEndpoints.has(endpointId),
        trusted,
        existing?.isSimulated ?? false,
        {
          publicKey: resolvedPubKey,
          keyFingerprint,
          keyMismatch: keyChangedWarning,
        }
      );
    }

    if (this.autoAcceptTrusted && trusted && !keyChangedWarning) {
      this.acceptConnection(endpointId, name);
    } else {
      const localPub = this.cryptoEngine.publicIdentity();
      const peerPub = resolvedPubKey ? base64ToBytes(resolvedPubKey) : null;
      const pairwiseSafetyCode =
        localPub.length === 32 && peerPub && peerPub.length === 32
          ? computePairwiseSafetyCode(localPub, peerPub)
          : undefined;

      this.pendingEndpoints.set(endpointId, name);
      this.pendingRequestState = {
        endpointId,
        name,
        authToken,
        publicKey: resolvedPubKey,
        keyFingerprint,
        pairwiseSafetyCode,
        keyChangedWarning,
      };
      this.addDiagnostic(
        keyChangedWarning ? 'ERR' : 'CONN',
        keyChangedWarning
          ? `Key changed for trusted peer ${name} — manual verification required`
          : `Incoming connection request from ${name} (${authToken})`
      );
      this.emit();
    }
  }

  private onConnectionAccepted(endpointId: string, name: string, publicKey?: string): void {
    this.pendingEndpoints.delete(endpointId);
    if (this.pendingRequestState?.endpointId === endpointId) {
      this.pendingRequestState = null;
    }
    const existing = this.peersMap.get(endpointId);
    const resolvedName = name || existing?.name || 'Peer';
    const trustedRecord = this.peerStore.getTrustedPeer(resolvedName);
    const resolvedPubKey = publicKey ?? existing?.publicKey ?? trustedRecord?.publicKey;
    const keyMismatch = Boolean(
      trustedRecord?.publicKey && resolvedPubKey && trustedRecord.publicKey !== resolvedPubKey
    );
    const keyFingerprint =
      this.computeFingerprintForB64(resolvedPubKey) ??
      existing?.keyFingerprint ??
      trustedRecord?.keyFingerprint;

    this.connectedEndpoints.set(endpointId, resolvedName);
    this.updatePeer(
      endpointId,
      resolvedName,
      true,
      trustedRecord !== null,
      existing?.isSimulated ?? false,
      {
        publicKey: resolvedPubKey,
        keyFingerprint,
        keyMismatch,
      }
    );
    this.addDiagnostic('CONN', `Connected to ${resolvedName}`);
    this.updateStatus();
    this.flushStoreFor(resolvedName, endpointId);
  }

  private onDisconnected(endpointId: string): void {
    const name = this.connectedEndpoints.get(endpointId);
    this.connectedEndpoints.delete(endpointId);
    const existing = this.peersMap.get(endpointId);
    if (name) {
      this.updatePeer(
        endpointId,
        name,
        false,
        this.peerStore.isTrusted(name),
        existing?.isSimulated ?? false
      );
      this.addDiagnostic('CONN', `Disconnected from ${name}`);
    }
    this.updateStatus();
  }

  /**
   * Prunes non-simulated peers whose advertise heartbeat has exceeded stalePeerTimeoutMs.
   * Returns number of peers transitioned/removed.
   */
  pruneStalePeers(now: number = this.now()): number {
    let changed = 0;
    const timeoutMs = this.resolveStalePeerTimeoutMs();
    for (const [endpointId, peer] of Array.from(this.peersMap.entries())) {
      if (peer.isSimulated || endpointId.startsWith('trusted-')) continue;
      if (now - peer.lastSeen <= timeoutMs) continue;

      if (this.connectedEndpoints.has(endpointId)) {
        this.connectedEndpoints.delete(endpointId);
        this.addDiagnostic('CONN', `Heartbeat timeout: marked ${peer.name} offline`);
        if (peer.isTrusted) {
          this.peersMap.set(endpointId, { ...peer, isConnected: false });
        } else {
          this.peersMap.delete(endpointId);
        }
        changed++;
      } else if (!peer.isTrusted) {
        this.peersMap.delete(endpointId);
        changed++;
      }
    }
    if (changed > 0) {
      this.updateStatus();
    }
    return changed;
  }

  acceptConnection(endpointId: string, knownName?: string): void {
    const name =
      knownName ??
      this.pendingEndpoints.get(endpointId) ??
      this.peersMap.get(endpointId)?.name ??
      'Peer';
    const existing = this.peersMap.get(endpointId);

    this.pendingEndpoints.delete(endpointId);
    if (this.pendingRequestState?.endpointId === endpointId) {
      this.pendingRequestState = null;
    }

    this.connectedEndpoints.set(endpointId, name);
    this.updatePeer(
      endpointId,
      name,
      true,
      this.peerStore.isTrusted(name),
      existing?.isSimulated ?? false
    );

    if (!existing?.isSimulated) {
      this.postPacket({
        kind: 'CONN_ACCEPT',
        fromId: this.localEndpointId,
        fromName: this.localName,
        targetId: endpointId,
        publicKey: this.cryptoEngine.publicIdentityBase64() || undefined,
      });
    }

    this.addDiagnostic('CONN', `Accepted connection with ${name}`);
    this.updateStatus();
    this.flushStoreFor(name, endpointId);
  }

  rejectConnection(endpointId: string): void {
    const existing = this.peersMap.get(endpointId);
    if (!existing?.isSimulated) {
      this.postPacket({
        kind: 'CONN_REJECT',
        fromId: this.localEndpointId,
        targetId: endpointId,
      });
    }
    this.pendingEndpoints.delete(endpointId);
    if (this.pendingRequestState?.endpointId === endpointId) {
      this.pendingRequestState = null;
    }
    this.addDiagnostic('CONN', `Rejected connection from ${existing?.name ?? endpointId}`);
    this.emit();
  }

  trustAndAccept(endpointId: string, name: string): void {
    const existing = this.peersMap.get(endpointId);
    const publicKey = existing?.publicKey ?? this.pendingRequestState?.publicKey;
    const keyFingerprint =
      existing?.keyFingerprint ??
      this.pendingRequestState?.keyFingerprint ??
      this.computeFingerprintForB64(publicKey);

    this.peerStore.saveTrustedPeer(
      createPeer({
        endpointId,
        name,
        isTrusted: true,
        isSimulated: existing?.isSimulated ?? false,
        publicKey,
        keyFingerprint,
      })
    );
    this.acceptConnection(endpointId, name);
    this.updatePeer(endpointId, name, true, true, existing?.isSimulated ?? false, {
      publicKey,
      keyFingerprint,
      keyMismatch: false,
    });
  }

  untrust(name: string): void {
    this.peerStore.removeTrustedPeer(name);
    for (const [id, peer] of this.peersMap.entries()) {
      if (peer.name === name) {
        this.peersMap.set(id, { ...peer, isTrusted: false, keyMismatch: false });
      }
    }
    this.addDiagnostic('CONN', `Removed ${name} from trusted peers`);
    this.updateStatus();
  }

  requestConnectionTo(endpointId: string): void {
    const peer = this.peersMap.get(endpointId);
    if (!peer || this.isNameBlocked(peer.name)) return;

    const authToken = generateAuthToken();
    if (peer.isSimulated) {
      if (this.autoAcceptTrusted && this.peerStore.isTrusted(peer.name) && !peer.keyMismatch) {
        this.acceptConnection(endpointId, peer.name);
      } else {
        const localPub = this.cryptoEngine.publicIdentity();
        const peerPub = peer.publicKey ? base64ToBytes(peer.publicKey) : null;
        const pairwiseSafetyCode =
          localPub.length === 32 && peerPub && peerPub.length === 32
            ? computePairwiseSafetyCode(localPub, peerPub)
            : undefined;
        this.pendingEndpoints.set(endpointId, peer.name);
        this.pendingRequestState = {
          endpointId,
          name: peer.name,
          authToken,
          publicKey: peer.publicKey,
          keyFingerprint: peer.keyFingerprint,
          pairwiseSafetyCode,
          keyChangedWarning: peer.keyMismatch,
        };
        this.emit();
      }
      return;
    }

    this.pendingEndpoints.set(endpointId, peer.name);
    this.postPacket({
      kind: 'CONN_REQUEST',
      fromId: this.localEndpointId,
      fromName: this.localName,
      targetId: endpointId,
      authToken,
      publicKey: this.cryptoEngine.publicIdentityBase64() || undefined,
    });
  }

  disconnectPeer(endpointId: string): void {
    const peer = this.peersMap.get(endpointId);
    if (peer && !peer.isSimulated) {
      this.postPacket({
        kind: 'DISCONNECT',
        fromId: this.localEndpointId,
        targetId: endpointId,
      });
    }
    this.onDisconnected(endpointId);
  }

  /**
   * Lab topology filter: blocks direct link packets from `name` so 3-tab tests
   * can enforce A — B — C multi-hop relaying without physical RF separation.
   */
  setPeerBlocked(name: string, blocked: boolean): void {
    if (blocked) {
      this.blockedPeerNames.add(name);
      for (const [epId, epName] of Array.from(this.connectedEndpoints.entries())) {
        if (epName === name) {
          this.disconnectPeer(epId);
        }
      }
      this.addDiagnostic('CONN', `Lab topology filter: blocked direct link to ${name}`);
    } else {
      this.blockedPeerNames.delete(name);
      this.addDiagnostic('CONN', `Lab topology filter: unblocked direct link to ${name}`);
    }
    this.emit();
  }

  simulateNearbyPeerRequest(customName?: string): void {
    if (!this.discovering) {
      this.start();
    }
    const index =
      Array.from(this.peersMap.values()).filter((p) => p.isSimulated).length + 1;
    const name = customName?.trim() || `RM-Field-${index}`;
    const endpointId = `sim-ep-${index}-${Date.now().toString().slice(-4)}`;
    const trustedRecord = this.peerStore.getTrustedPeer(name);
    const trusted = trustedRecord !== null;

    const simPubBytes = x25519.keygen().publicKey;
    const simPubB64 = trustedRecord?.publicKey ?? bytesToBase64(simPubBytes);
    const simFp = this.computeFingerprintForB64(simPubB64);

    this.updatePeer(endpointId, name, false, trusted, true, {
      publicKey: simPubB64,
      keyFingerprint: simFp,
    });
    this.onConnectionInitiated(endpointId, name, generateAuthToken(), simPubB64);
  }

  simulateInboundHopMessage(
    fromPeerName: string,
    content: string,
    hopCount = 2,
    isEmergency = false
  ): void {
    const senderEndpoint =
      Array.from(this.connectedEndpoints.entries()).find(([, n]) => n === fromPeerName)?.[0] ??
      'sim-relay';
    const msg = createMessage({
      senderId: `remote-${fromPeerName}`,
      senderName: fromPeerName,
      content,
      type: isEmergency ? MessageType.SOS : MessageType.TEXT,
      hopCount,
      isEmergency,
      ttlMs: isEmergency ? MESSAGE_CONSTANTS.EMERGENCY_TTL_MS : MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
      timestamp: this.now(),
    });
    this.onPayloadReceived(senderEndpoint, messageToPayloadBytes(msg));
  }

  /**
   * Sends `count` identical copies of a single message ID through the inbound receive path
   * to verify duplicate storm suppression in field/lab evaluations.
   */
  simulateDuplicateStorm(count = 5): void {
    const msg = createMessage({
      senderId: 'sim-storm-node',
      senderName: 'RM-Storm-Test',
      content: `Duplicate storm test packet (${count}x burst)`,
      type: MessageType.TEXT,
      hopCount: 1,
      timestamp: this.now(),
    });
    const bytes = messageToPayloadBytes(msg);
    for (let i = 0; i < count; i++) {
      this.onPayloadReceived('sim-storm', bytes);
    }
  }

  // ─── Phase 4 public API ───────────────────────────────────────────

  sendMessage(content: string, isEmergency = false, targetName = ''): Message {
    const type = isEmergency ? MessageType.SOS : MessageType.TEXT;
    const ttlMs = isEmergency ? MESSAGE_CONSTANTS.EMERGENCY_TTL_MS : MESSAGE_CONSTANTS.DEFAULT_TTL_MS;
    const msg = createMessage({
      senderId: this.localName,
      senderName: this.localName,
      content,
      type,
      isEmergency,
      ttlMs,
      targetName,
      timestamp: this.now(),
    });
    this.originSend(msg);
    return msg;
  }

  sendSos(note = 'SOS — need help', overrideFix?: LocationFix | null): Message {
    if (!this.discovering) {
      this.start();
    }
    if (this.discoveryProfile !== 'aggressive') {
      this.sosBoostUntil = this.now() + this.sosBoostDurationMs;
      this.dutySleeping = false;
      this.metrics.sosBoostsTriggered++;
      this.addDiagnostic(
        'CONN',
        `SOS Boost activated: temporarily elevated ${DISCOVERY_PROFILES[this.discoveryProfile].label} → Aggressive (3s)`
      );
      this.emitDiscoveryBeacon(true);
      this.armAdvertiseTimer();
    }

    const fix = overrideFix !== undefined ? overrideFix : LocationHelper.lastKnown();
    const content = fix
      ? `${note} | loc=${fix.latitude.toFixed(5)},${fix.longitude.toFixed(5)} ±${Math.round(fix.accuracyMeters)}m`
      : `${note} | location unavailable`;

    const msg = createMessage({
      senderId: this.localName,
      senderName: this.localName,
      content,
      type: MessageType.SOS,
      isEmergency: true,
      ttlMs: MESSAGE_CONSTANTS.EMERGENCY_TTL_MS,
      latitude: fix?.latitude ?? null,
      longitude: fix?.longitude ?? null,
      accuracyMeters: fix?.accuracyMeters ?? null,
      timestamp: this.now(),
    });
    this.originSend(msg);
    return msg;
  }

  sendLocation(note = 'My location', overrideFix?: LocationFix | null): Message | null {
    const fix = overrideFix !== undefined ? overrideFix : LocationHelper.lastKnown();
    if (!fix) return null;
    const msg = createMessage({
      senderId: this.localName,
      senderName: this.localName,
      content: note,
      type: MessageType.LOCATION,
      isEmergency: false,
      ttlMs: MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracyMeters: fix.accuracyMeters,
      timestamp: this.now(),
    });
    this.originSend(msg);
    return msg;
  }

  getLastKnownLocation(): LocationFix | null {
    return LocationHelper.lastKnown();
  }

  // ─── Internal send / receive / forward ────────────────────────────

  private recordSeenId(id: string, expiresAt: number): boolean {
    const currentNow = this.now();
    const existingExpiry = this.seenMessageIds.get(id);
    if (existingExpiry !== undefined && existingExpiry > currentNow) {
      return false;
    }
    if (this.seenMessageIds.size >= MESH_LIMITS.MAX_SEEN_IDS) {
      // Evict expired seen IDs first before dropping oldest active ID
      for (const [k, exp] of this.seenMessageIds.entries()) {
        if (exp <= currentNow) {
          this.seenMessageIds.delete(k);
        }
      }
      if (this.seenMessageIds.size >= MESH_LIMITS.MAX_SEEN_IDS) {
        const oldest = this.seenMessageIds.keys().next().value;
        if (oldest !== undefined) {
          this.seenMessageIds.delete(oldest);
        }
      }
    }
    this.seenMessageIds.set(id, expiresAt);
    return true;
  }

  private resolvePeerPublicKey(peerName: string): Uint8Array | null {
    const trusted = this.peerStore.getTrustedPeer(peerName);
    if (trusted?.publicKey) {
      const bytes = base64ToBytes(trusted.publicKey);
      if (bytes && bytes.length === 32) return bytes;
    }
    for (const peer of this.peersMap.values()) {
      if (peer.name === peerName && peer.publicKey) {
        const bytes = base64ToBytes(peer.publicKey);
        if (bytes && bytes.length === 32) return bytes;
      }
    }
    return null;
  }

  private originSend(message: Message): void {
    this.recordSeenId(message.id, getExpiresAt(message));
    this.metrics.messagesSent++;

    let wireMessage: Message = message;
    let localMessage: Message = { ...message, encryptionStatus: 'transport' };

    if (this.cryptoEngine.isEnabled() && message.targetName.trim() !== '') {
      const recipientPub = this.resolvePeerPublicKey(message.targetName);
      if (recipientPub) {
        const aad = buildMessageAad(message);
        const encrypted = this.cryptoEngine.encrypt(
          new TextEncoder().encode(message.content),
          recipientPub,
          aad
        );
        if (encrypted) {
          wireMessage = {
            ...message,
            content: encodeE2EContent(encrypted),
            encryptionStatus: 'e2e',
          };
          localMessage = { ...message, encryptionStatus: 'e2e' };
          this.metrics.cryptoEncrypted++;
        } else {
          this.metrics.cryptoFailures++;
          this.addDiagnostic('ERR', `E2E encrypt failed for ${message.targetName}`, message);
        }
      }
    }

    this.addDiagnostic(
      'TX',
      `Origin ${message.type}${message.targetName ? ` → ${message.targetName}` : ' (broadcast)'}${localMessage.encryptionStatus === 'e2e' ? ' [E2E]' : ''}`,
      message
    );
    this.addMessage(localMessage, false);

    const endpoints = Array.from(this.connectedEndpoints.keys());
    if (endpoints.length > 0) {
      this.sendRaw(wireMessage, endpoints);
    }

    const connectedNames = new Set(this.connectedEndpoints.values());
    if (message.targetName.trim() !== '' && !connectedNames.has(message.targetName)) {
      this.storeFor(message.targetName, wireMessage);
    }

    this.persistState();
    this.updateStatus();
  }

  private onPayloadReceived(fromEndpointId: string, bytes: Uint8Array): void {
    const currentNow = this.now();
    const message = messageFromPayloadBytes(bytes);
    if (!message || !isValidMessage(message)) {
      this.metrics.malformedDropped++;
      this.addDiagnostic('DROP', `Dropped malformed payload (${bytes.length}B) from ${fromEndpointId}`);
      this.emit();
      return;
    }

    if (!this.recordSeenId(message.id, getExpiresAt(message))) {
      this.metrics.duplicatesSuppressed++;
      this.addDiagnostic('DEDUP', `Suppressed duplicate ${message.id.slice(0, 8)}`, message);
      this.emit();
      return;
    }

    if (isMessageExpired(message, currentNow)) {
      this.metrics.expiredDropped++;
      this.addDiagnostic('EXPIRE', `Dropped expired ${message.id.slice(0, 8)}`, message);
      this.persistState();
      this.emit();
      return;
    }

    this.metrics.messagesReceived++;
    const forUs =
      message.targetName.trim() === '' ||
      message.targetName.toLowerCase() === this.localName.toLowerCase() ||
      message.senderName.toLowerCase() === this.localName.toLowerCase();

    if (forUs) {
      let displayMessage: Message = { ...message, encryptionStatus: 'transport' };
      if (isE2EContent(message.content)) {
        const envelope = decodeE2EContent(message.content);
        const senderPub = this.resolvePeerPublicKey(message.senderName);
        if (!this.cryptoEngine.isEnabled() || !envelope || !senderPub) {
          this.metrics.cryptoFailures++;
          displayMessage = {
            ...message,
            content: '[Encrypted E2E message — missing or untrusted sender public key]',
            encryptionStatus: 'decrypt-failed',
          };
          this.addDiagnostic(
            'ERR',
            `Cannot decrypt E2E packet from ${message.senderName}: missing sender key`,
            message
          );
        } else {
          const aad = buildMessageAad(message);
          const decrypted = this.cryptoEngine.decrypt(envelope, senderPub, aad);
          if (!decrypted) {
            this.metrics.cryptoFailures++;
            displayMessage = {
              ...message,
              content: '[Encrypted E2E message — authentication failed or tampered]',
              encryptionStatus: 'decrypt-failed',
            };
            this.addDiagnostic(
              'ERR',
              `E2E AEAD decryption failed for ${message.id.slice(0, 8)} from ${message.senderName}`,
              message
            );
          } else {
            this.metrics.cryptoDecrypted++;
            displayMessage = {
              ...message,
              content: new TextDecoder().decode(decrypted),
              encryptionStatus: 'e2e',
            };
          }
        }
      }
      this.addDiagnostic(
        'RX',
        `Received from ${message.senderName} (hop ${message.hopCount})${displayMessage.encryptionStatus === 'e2e' ? ' [E2E]' : ''}`,
        message
      );
      this.addMessage(displayMessage, false);
    } else {
      // Policy A: intermediate relays forward ciphertext intact while keeping type/SOS/hop visible
      this.addDiagnostic(
        'RX',
        `Transit packet ${message.senderName} → ${message.targetName} (hop ${message.hopCount})${isE2EContent(message.content) ? ' [E2E ciphertext]' : ''}`,
        message
      );
    }

    this.persistState();

    if (canForwardMessage(message, undefined, currentNow)) {
      this.forwardMessage(message, fromEndpointId);
    } else {
      this.emit();
    }
  }

  private forwardMessage(message: Message, excludeEndpointId: string): void {
    const next = nextHopMessage(message);
    const targets = Array.from(this.connectedEndpoints.keys()).filter(
      (id) => id !== excludeEndpointId
    );
    if (targets.length === 0) {
      this.emit();
      return;
    }
    const ok = this.sendRaw(next, targets);
    if (ok) {
      this.metrics.messagesRelayed++;
      this.addDiagnostic('FWD', `Relayed to ${targets.length} peer(s) at hop ${next.hopCount}`, next);
    }
    this.emit();
  }

  private sendRaw(message: Message, endpointIds: string[]): boolean {
    const activeIds = endpointIds.filter((id) => this.connectedEndpoints.has(id));
    if (activeIds.length === 0) {
      this.metrics.midSendFailures++;
      this.addDiagnostic('ERR', `Mid-send failure: target disconnected before write`, message);
      return false;
    }

    const realTargets = activeIds.filter((id) => !this.peersMap.get(id)?.isSimulated);
    if (realTargets.length === 0) {
      // Only simulated targets were passed — simulated delivery succeeds locally
      return true;
    }

    const bytes = Array.from(messageToPayloadBytes(message));
    const posted = this.postPacket({
      kind: 'PAYLOAD',
      fromId: this.localEndpointId,
      targetIds: realTargets,
      bytes,
    });
    if (!posted) {
      this.metrics.midSendFailures++;
      this.addDiagnostic('ERR', `Transport write failed for ${message.id.slice(0, 8)}`, message);
    }
    return posted;
  }

  private storeFor(targetName: string, message: Message): void {
    const currentNow = this.now();
    const existingList = this.pendingStore.get(targetName) ?? [];
    const list: Message[] = [];
    for (const item of existingList) {
      if (isMessageExpired(item, currentNow)) {
        this.metrics.expiredDropped++;
        this.addDiagnostic('EXPIRE', `Pruned expired queued msg for ${targetName}`, item);
      } else {
        list.push(item);
      }
    }

    if (list.some((m) => m.id === message.id)) {
      this.pendingStore.set(targetName, list);
      return;
    }

    if (list.length >= MESH_LIMITS.MAX_STORE) {
      // Preserve SOS/emergency packets by evicting oldest non-emergency message first
      const evictIdx = list.findIndex((m) => !m.isEmergency && m.type !== MessageType.SOS);
      const evicted = list.splice(evictIdx >= 0 ? evictIdx : 0, 1)[0];
      this.metrics.queueOverflows++;
      this.addDiagnostic(
        'QUEUE',
        `Queue overflow for ${targetName}: evicted ${evicted?.type ?? 'MSG'} (${evicted?.id.slice(0, 8) ?? ''})`,
        message
      );
    }

    list.push(message);
    this.pendingStore.set(targetName, list);
    this.addDiagnostic('QUEUE', `Queued for offline peer ${targetName} (${list.length}/${MESH_LIMITS.MAX_STORE})`, message);
  }

  private flushStoreFor(name: string, endpointId: string): void {
    const currentNow = this.now();
    const list = this.pendingStore.get(name);
    if (!list) return;
    if (!this.connectedEndpoints.has(endpointId)) return;

    this.pendingStore.delete(name);
    const valid: Message[] = [];
    let expiredCount = 0;

    for (const msg of list) {
      if (isMessageExpired(msg, currentNow) || !canForwardMessage(msg, undefined, currentNow)) {
        expiredCount++;
        this.metrics.expiredDropped++;
      } else {
        valid.push(msg);
      }
    }

    if (valid.length === 0) {
      if (expiredCount > 0) {
        this.addDiagnostic('EXPIRE', `Dropped ${expiredCount} expired queued msg(s) for ${name}`);
      }
      this.persistState();
      this.updateStatus();
      return;
    }

    const failedToFlush: Message[] = [];
    let flushedCount = 0;

    for (const msg of valid) {
      if (!this.connectedEndpoints.has(endpointId)) {
        failedToFlush.push(msg);
        continue;
      }
      const forwarded = nextHopMessage(msg);
      const sent = this.sendRaw(forwarded, [endpointId]);
      if (!sent) {
        failedToFlush.push(msg);
        continue;
      }
      flushedCount++;
      if (this.peersMap.get(endpointId)?.isSimulated) {
        this.addMessage(
          createMessage({
            senderId: 'mesh-store',
            senderName: 'Store-and-Forward',
            content: `Flushed queued message to ${name} (hop ${forwarded.hopCount}): "${msg.content}"`,
            type: MessageType.SYSTEM,
            hopCount: forwarded.hopCount,
            timestamp: currentNow,
          }),
          false
        );
      }
    }

    if (failedToFlush.length > 0) {
      this.pendingStore.set(name, failedToFlush);
    }
    this.addDiagnostic(
      'FLUSH',
      `Flushed ${flushedCount} queued msg(s) to ${name}${failedToFlush.length ? `, ${failedToFlush.length} retained after disconnect` : ''}`
    );
    this.persistState();
    this.updateStatus();
  }

  clearDurableState(): void {
    this.messagesList = [];
    this.pendingStore.clear();
    this.seenMessageIds.clear();
    this.meshStore.clear();
    this.durableStatus = {
      restoredMessages: 0,
      restoredQueued: 0,
      restoredSeenIds: 0,
      prunedOnWake: 0,
      corruptRecovered: false,
      lastSavedAt: null,
      lastError: null,
    };
    this.addDiagnostic('CONN', 'Cleared durable messages, queue & dedup cache');
    this.updateStatus();
  }

  clearDiagnosticLogs(): void {
    this.diagnosticLogs = [];
    this.emit();
  }

  getDiagnosticReport(): Record<string, unknown> {
    const snap = this.getSnapshot();
    return {
      generatedAt: new Date().toISOString(),
      localName: snap.localName,
      status: snap.status,
      discoveryProfile: snap.discoveryProfile,
      effectiveProfile: snap.effectiveProfile,
      discoveryPhase: snap.discoveryPhase,
      activePeers: snap.peers.filter((p) => p.isConnected).map((p) => p.name),
      knownPeers: snap.peers.map((p) => ({
        name: p.name,
        connected: p.isConnected,
        trusted: p.isTrusted,
        simulated: Boolean(p.isSimulated),
      })),
      blockedPeers: snap.blockedPeers,
      metrics: snap.metrics,
      seenCount: snap.seenCount,
      pendingStoreSize: snap.pendingStoreSize,
      durableStatus: snap.durableStatus,
      recentEvents: snap.diagnosticLogs.slice(0, 40),
    };
  }

  getTrustedPeers(): Peer[] {
    return this.peerStore.getTrustedPeers();
  }

  setAutoAcceptTrusted(enabled: boolean): void {
    this.autoAcceptTrusted = enabled;
    this.emit();
  }

  getLocalName(): string {
    return this.localName;
  }

  getSeenCount(): number {
    return this.seenMessageIds.size;
  }

  getPendingStoreSize(): number {
    let total = 0;
    for (const list of this.pendingStore.values()) {
      total += list.length;
    }
    return total;
  }

  private addMessage(message: Message, shouldEmit = true): void {
    if (this.messagesList.some((m) => m.id === message.id)) return;
    const next = [...this.messagesList, message]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-MESH_LIMITS.MAX_MESSAGES);
    this.messagesList = next;
    if (shouldEmit) {
      this.emit();
    }
  }

  private updatePeer(
    endpointId: string,
    name: string,
    isConnected: boolean,
    isTrusted: boolean,
    isSimulated = false,
    extras?: {
      publicKey?: string;
      keyFingerprint?: string;
      keyMismatch?: boolean;
    }
  ): void {
    const prev = this.peersMap.get(endpointId);
    this.peersMap.set(
      endpointId,
      createPeer({
        endpointId,
        name,
        isConnected,
        lastSeen: this.now(),
        isTrusted,
        isSimulated,
        publicKey: extras?.publicKey ?? prev?.publicKey,
        keyFingerprint: extras?.keyFingerprint ?? prev?.keyFingerprint,
        keyMismatch: extras?.keyMismatch ?? prev?.keyMismatch ?? false,
      })
    );
    this.emit();
  }

  private updateStatus(shouldEmit = true): void {
    const count = this.connectedEndpoints.size;
    const trustedCount = this.peerStore.getTrustedPeers().length;
    const storeSize = this.getPendingStoreSize();

    const parts: string[] = [];
    if (count > 0) {
      parts.push(`Connected ${count}`);
    } else if (this.discovering) {
      parts.push('Discovering');
    } else if (!this.hasStartedOnce) {
      parts.push('Ready — Offline Mode');
    } else {
      parts.push('Stopped');
    }
    parts.push(`${trustedCount} trusted`);
    if (storeSize > 0) {
      parts.push(`${storeSize} queued`);
    }
    this.statusText = parts.join(' · ');
    if (shouldEmit) {
      this.emit();
    }
  }
}

function generateAuthToken(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}
