import { LocationHelper, type LocationFix } from '../data/LocationHelper';
import { PeerStore } from '../data/PeerStore';
import {
  canForwardMessage,
  createMessage,
  isMessageExpired,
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
}

type WirePacket =
  | { kind: 'DISCOVER'; fromId: string; fromName: string }
  | { kind: 'ADVERTISE'; fromId: string; fromName: string }
  | { kind: 'CONN_REQUEST'; fromId: string; fromName: string; targetId: string; authToken: string }
  | { kind: 'CONN_ACCEPT'; fromId: string; fromName: string; targetId: string }
  | { kind: 'CONN_REJECT'; fromId: string; targetId: string }
  | { kind: 'DISCONNECT'; fromId: string; targetId: string }
  | { kind: 'PAYLOAD'; fromId: string; targetIds: string[]; bytes: number[] };

const CHANNEL_NAME = 'resilientmesh_mvp_p2p';
const MAX_STORE = 100;

/**
 * Phase 4 MeshConnectionManager
 * - Cross-tab P2P mesh discovery & payload exchange via BroadcastChannel
 * - SOS / emergency priority broadcast (higher hop budget + longer TTL)
 * - Location sharing payload
 * - Multi-hop flooding + store-and-forward queue + persistent peer trust (Phases 2–3)
 */
export class MeshConnectionManager {
  private readonly localName: string;
  private readonly localEndpointId: string;
  private readonly peerStore = new PeerStore();

  private peersMap = new Map<string, Peer>();
  private messagesList: Message[] = [];
  private statusText = 'Ready — Offline Mode';
  private pendingRequestState: PendingConnectionRequest | null = null;
  private discovering = false;

  private connectedEndpoints = new Map<string, string>();
  private pendingEndpoints = new Map<string, string>();
  private autoAcceptTrusted = true;

  private seenMessageIds = new Set<string>();
  private pendingStore = new Map<string, Message[]>();

  private channel: BroadcastChannel | null = null;
  private advertiseTimer: number | null = null;
  private listeners = new Set<(snapshot: MeshSnapshot) => void>();

  constructor(localName: string) {
    this.localName = localName;
    this.localEndpointId = `ep-${Math.random().toString(36).slice(2, 10)}`;
    this.loadTrustedPeersIntoMap();
  }

  subscribe(listener: (snapshot: MeshSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): MeshSnapshot {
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
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private loadTrustedPeersIntoMap(): void {
    const trusted = this.peerStore.getTrustedPeers();
    for (const p of trusted) {
      const key = p.endpointId.trim() ? p.endpointId : `trusted-${p.name}`;
      this.peersMap.set(key, p);
    }
  }

  start(): void {
    if (this.discovering) return;
    this.discovering = true;
    this.loadTrustedPeersIntoMap();

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event: MessageEvent<WirePacket>) => {
        this.handleWirePacket(event.data);
      };
      this.postPacket({ kind: 'ADVERTISE', fromId: this.localEndpointId, fromName: this.localName });
      this.postPacket({ kind: 'DISCOVER', fromId: this.localEndpointId, fromName: this.localName });

      this.advertiseTimer = window.setInterval(() => {
        if (this.discovering) {
          this.postPacket({
            kind: 'ADVERTISE',
            fromId: this.localEndpointId,
            fromName: this.localName,
          });
        }
      }, 3000);
    }

    this.statusText = 'Advertising & Discovering…';
    this.emit();
  }

  stop(): void {
    this.discovering = false;
    if (this.advertiseTimer !== null) {
      window.clearInterval(this.advertiseTimer);
      this.advertiseTimer = null;
    }
    if (this.channel) {
      for (const endpointId of this.connectedEndpoints.keys()) {
        this.postPacket({
          kind: 'DISCONNECT',
          fromId: this.localEndpointId,
          targetId: endpointId,
        });
      }
      this.channel.close();
      this.channel = null;
    }
    this.connectedEndpoints.clear();
    this.pendingEndpoints.clear();
    this.pendingRequestState = null;

    this.peersMap.clear();
    this.loadTrustedPeersIntoMap();
    this.statusText = 'Stopped';
    this.emit();
  }

  private postPacket(packet: WirePacket): void {
    try {
      this.channel?.postMessage(packet);
    } catch {
      // ignore closed channel errors
    }
  }

  private handleWirePacket(packet: WirePacket): void {
    if (!packet || typeof packet !== 'object') return;
    if ('fromId' in packet && packet.fromId === this.localEndpointId) return;

    switch (packet.kind) {
      case 'DISCOVER': {
        this.postPacket({
          kind: 'ADVERTISE',
          fromId: this.localEndpointId,
          fromName: this.localName,
        });
        this.onEndpointFound(packet.fromId, packet.fromName);
        break;
      }
      case 'ADVERTISE': {
        this.onEndpointFound(packet.fromId, packet.fromName);
        break;
      }
      case 'CONN_REQUEST': {
        if (packet.targetId !== this.localEndpointId) return;
        this.onConnectionInitiated(packet.fromId, packet.fromName, packet.authToken);
        break;
      }
      case 'CONN_ACCEPT': {
        if (packet.targetId !== this.localEndpointId) return;
        this.onConnectionAccepted(packet.fromId, packet.fromName);
        break;
      }
      case 'CONN_REJECT': {
        if (packet.targetId !== this.localEndpointId) return;
        this.pendingEndpoints.delete(packet.fromId);
        if (this.pendingRequestState?.endpointId === packet.fromId) {
          this.pendingRequestState = null;
        }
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

  private onEndpointFound(endpointId: string, name: string): void {
    // Remove placeholder trusted entry when real endpointId appears
    const placeholderKey = `trusted-${name}`;
    if (this.peersMap.has(placeholderKey)) {
      this.peersMap.delete(placeholderKey);
    }

    const existing = this.peersMap.get(endpointId);
    const trusted = this.peerStore.isTrusted(name);
    const isAlreadyConnected = this.connectedEndpoints.has(endpointId);

    this.updatePeer(endpointId, name, isAlreadyConnected, trusted, existing?.isSimulated ?? false);

    if (trusted && !isAlreadyConnected && !this.pendingEndpoints.has(endpointId)) {
      this.requestConnectionTo(endpointId);
    }
  }

  private onConnectionInitiated(endpointId: string, name: string, authToken: string): void {
    const trusted = this.peerStore.isTrusted(name);
    if (this.autoAcceptTrusted && trusted) {
      this.acceptConnection(endpointId, name);
    } else {
      this.pendingEndpoints.set(endpointId, name);
      this.pendingRequestState = { endpointId, name, authToken };
      this.emit();
    }
  }

  private onConnectionAccepted(endpointId: string, name: string): void {
    this.pendingEndpoints.delete(endpointId);
    if (this.pendingRequestState?.endpointId === endpointId) {
      this.pendingRequestState = null;
    }
    const existing = this.peersMap.get(endpointId);
    const resolvedName = name || existing?.name || 'Peer';
    this.connectedEndpoints.set(endpointId, resolvedName);
    this.updatePeer(
      endpointId,
      resolvedName,
      true,
      this.peerStore.isTrusted(resolvedName),
      existing?.isSimulated ?? false
    );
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
    }
    this.updateStatus();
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

    if (!existing?.isSimulated) {
      this.postPacket({
        kind: 'CONN_ACCEPT',
        fromId: this.localEndpointId,
        fromName: this.localName,
        targetId: endpointId,
      });
    }

    this.connectedEndpoints.set(endpointId, name);
    this.updatePeer(
      endpointId,
      name,
      true,
      this.peerStore.isTrusted(name),
      existing?.isSimulated ?? false
    );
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
    this.emit();
  }

  trustAndAccept(endpointId: string, name: string): void {
    const existing = this.peersMap.get(endpointId);
    this.peerStore.saveTrustedPeer(
      createPeer({ endpointId, name, isTrusted: true, isSimulated: existing?.isSimulated ?? false })
    );
    this.acceptConnection(endpointId, name);
    this.updatePeer(endpointId, name, true, true, existing?.isSimulated ?? false);
  }

  untrust(name: string): void {
    this.peerStore.removeTrustedPeer(name);
    for (const [id, peer] of this.peersMap.entries()) {
      if (peer.name === name) {
        this.peersMap.set(id, { ...peer, isTrusted: false });
      }
    }
    this.updateStatus();
  }

  requestConnectionTo(endpointId: string): void {
    const peer = this.peersMap.get(endpointId);
    if (!peer) return;

    const authToken = generateAuthToken();
    if (peer.isSimulated) {
      if (this.autoAcceptTrusted && this.peerStore.isTrusted(peer.name)) {
        this.acceptConnection(endpointId, peer.name);
      } else {
        this.pendingEndpoints.set(endpointId, peer.name);
        this.pendingRequestState = { endpointId, name: peer.name, authToken };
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
    });
  }

  /**
   * Disconnects a peer (useful for testing store-and-forward offline queueing & reconnect flush).
   */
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
   * Adds a local simulated nearby device so single-tab evaluators can exercise
   * Connection Request (Trust & Accept / Accept Once / Reject), Multi-Hop, and Store-and-Forward.
   */
  simulateNearbyPeerRequest(customName?: string): void {
    if (!this.discovering) {
      this.start();
    }
    const index =
      Array.from(this.peersMap.values()).filter((p) => p.isSimulated).length + 1;
    const name = customName?.trim() || `RM-Field-${index}`;
    const endpointId = `sim-ep-${index}-${Date.now().toString().slice(-4)}`;
    const trusted = this.peerStore.isTrusted(name);
    this.updatePeer(endpointId, name, false, trusted, true);
    this.onConnectionInitiated(endpointId, name, generateAuthToken());
  }

  /**
   * Simulates receiving a multi-hop forwarded packet from a connected peer.
   */
  simulateInboundHopMessage(fromPeerName: string, content: string, hopCount = 2, isEmergency = false): void {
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
    });
    this.onPayloadReceived(senderEndpoint, messageToPayloadBytes(msg));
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
    });
    this.originSend(msg);
    return msg;
  }

  sendSos(note = 'SOS — need help', overrideFix?: LocationFix | null): Message {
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
    });
    this.originSend(msg);
    return msg;
  }

  getLastKnownLocation(): LocationFix | null {
    return LocationHelper.lastKnown();
  }

  // ─── Internal send / receive / forward ────────────────────────────

  private originSend(message: Message): void {
    this.seenMessageIds.add(message.id);
    this.addMessage(message);

    const endpoints = Array.from(this.connectedEndpoints.keys());
    if (endpoints.length > 0) {
      this.sendRaw(message, endpoints);
    }

    const connectedNames = new Set(this.connectedEndpoints.values());
    if (message.targetName.trim() !== '' && !connectedNames.has(message.targetName)) {
      this.storeFor(message.targetName, message);
      this.updateStatus();
    }
  }

  private onPayloadReceived(fromEndpointId: string, bytes: Uint8Array): void {
    const message = messageFromPayloadBytes(bytes);
    if (!message) return;

    if (this.seenMessageIds.has(message.id)) {
      return;
    }
    this.seenMessageIds.add(message.id);

    if (isMessageExpired(message)) {
      return;
    }

    const forUs =
      message.targetName.trim() === '' ||
      message.targetName.toLowerCase() === this.localName.toLowerCase() ||
      message.senderName.toLowerCase() === this.localName.toLowerCase();

    if (forUs) {
      this.addMessage(message);
    }

    if (canForwardMessage(message)) {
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
    if (targets.length === 0) return;
    this.sendRaw(next, targets);
  }

  private sendRaw(message: Message, endpointIds: string[]): void {
    const realTargets = endpointIds.filter((id) => !this.peersMap.get(id)?.isSimulated);
    if (realTargets.length === 0) return;

    const bytes = Array.from(messageToPayloadBytes(message));
    this.postPacket({
      kind: 'PAYLOAD',
      fromId: this.localEndpointId,
      targetIds: realTargets,
      bytes,
    });
  }

  private storeFor(targetName: string, message: Message): void {
    const list = this.pendingStore.get(targetName) ?? [];
    if (list.length >= MAX_STORE) {
      list.shift();
    }
    list.push(message);
    this.pendingStore.set(targetName, list);
  }

  private flushStoreFor(name: string, endpointId: string): void {
    const list = this.pendingStore.get(name);
    if (!list) return;
    this.pendingStore.delete(name);
    const valid = list.filter((m) => !isMessageExpired(m) && canForwardMessage(m));
    if (valid.length === 0) {
      this.updateStatus();
      return;
    }
    for (const msg of valid) {
      const forwarded = nextHopMessage(msg);
      this.sendRaw(forwarded, [endpointId]);
      // Surface delivery notice in local feed if testing with a simulated peer
      if (this.peersMap.get(endpointId)?.isSimulated) {
        this.addMessage(
          createMessage({
            senderId: 'mesh-store',
            senderName: 'Store-and-Forward',
            content: `Flushed queued message to ${name} (hop ${forwarded.hopCount}): "${msg.content}"`,
            type: MessageType.SYSTEM,
            hopCount: forwarded.hopCount,
          })
        );
      }
    }
    this.updateStatus();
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

  private addMessage(message: Message): void {
    if (this.messagesList.some((m) => m.id === message.id)) return;
    const next = [...this.messagesList, message]
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-200);
    this.messagesList = next;
    this.emit();
  }

  private updatePeer(
    endpointId: string,
    name: string,
    isConnected: boolean,
    isTrusted: boolean,
    isSimulated = false
  ): void {
    this.peersMap.set(
      endpointId,
      createPeer({
        endpointId,
        name,
        isConnected,
        lastSeen: Date.now(),
        isTrusted,
        isSimulated,
      })
    );
    this.emit();
  }

  private updateStatus(): void {
    const count = this.connectedEndpoints.size;
    const trustedCount = this.peerStore.getTrustedPeers().length;
    const storeSize = this.getPendingStoreSize();

    const parts: string[] = [];
    if (count > 0) {
      parts.push(`Connected ${count}`);
    } else if (this.discovering) {
      parts.push('Discovering');
    } else {
      parts.push('Stopped');
    }
    parts.push(`${trustedCount} trusted`);
    if (storeSize > 0) {
      parts.push(`${storeSize} queued`);
    }
    this.statusText = parts.join(' · ');
    this.emit();
  }
}

function generateAuthToken(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}
