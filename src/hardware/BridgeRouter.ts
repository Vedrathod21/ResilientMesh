import { MessageType, type Message } from '../models/Message';
import type { MeshConnectionManager } from '../network/MeshConnectionManager';
import type { MeshtasticBridge } from './MeshtasticBridge';

const MAX_BRIDGED_IDS = 500;

export interface BridgeStats {
  phoneToLora: number;
  loraToPhone: number;
  loopsPrevented: number;
  lastBridgedAt: number | null;
}

/**
 * Phase 5 + Priority 5 — bridges phone Nearby mesh ↔ external Meshtastic/LoRa radio
 * with bounded origin-ID anti-loop protection.
 */
export class BridgeRouter {
  private readonly phoneMesh: MeshConnectionManager;
  private readonly radio: MeshtasticBridge;
  private started = false;
  private unsubscribeInbound: (() => void) | null = null;
  private unsubscribeMesh: (() => void) | null = null;

  private seenBridgedIds = new Set<string>();
  private seenInboundSosIds = new Set<string>();
  private statsListeners = new Set<(stats: BridgeStats) => void>();
  private stats: BridgeStats = {
    phoneToLora: 0,
    loraToPhone: 0,
    loopsPrevented: 0,
    lastBridgedAt: null,
  };

  constructor(phoneMesh: MeshConnectionManager, radio: MeshtasticBridge) {
    this.phoneMesh = phoneMesh;
    this.radio = radio;
  }

  getStats(): BridgeStats {
    return { ...this.stats };
  }

  subscribeStats(listener: (stats: BridgeStats) => void): () => void {
    this.statsListeners.add(listener);
    listener(this.getStats());
    return () => {
      this.statsListeners.delete(listener);
    };
  }

  private emitStats(): void {
    const snap = this.getStats();
    this.statsListeners.forEach((fn) => fn(snap));
  }

  private recordBridgedId(id: string): void {
    if (!id) return;
    if (this.seenBridgedIds.size >= MAX_BRIDGED_IDS) {
      const oldest = this.seenBridgedIds.values().next().value;
      if (oldest !== undefined) {
        this.seenBridgedIds.delete(oldest);
      }
    }
    this.seenBridgedIds.add(id);
  }

  private shortIdOf(id: string): string {
    return id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12);
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    // Seed seenInboundSosIds with already hydrated messages so reload doesn't re-flood LoRa
    for (const existing of this.phoneMesh.getSnapshot().messages) {
      if (existing.isEmergency || existing.type === MessageType.SOS) {
        this.seenInboundSosIds.add(existing.id);
      }
    }

    this.unsubscribeInbound = this.radio.subscribeInbound(({ message, originShortId }) => {
      if (originShortId && this.seenBridgedIds.has(originShortId)) {
        this.stats.loopsPrevented++;
        this.emitStats();
        return;
      }

      if (originShortId) {
        this.recordBridgedId(originShortId);
      }
      this.recordBridgedId(this.shortIdOf(message.id));

      const prefix = message.senderName ? `[LoRa · ${message.senderName}] ` : '[LoRa] ';
      const injected = this.phoneMesh.sendMessage(`${prefix}${message.content}`, message.isEmergency);
      this.recordBridgedId(injected.id);
      this.recordBridgedId(this.shortIdOf(injected.id));
      this.seenInboundSosIds.add(injected.id);

      this.stats.loraToPhone++;
      this.stats.lastBridgedAt = Date.now();
      this.emitStats();
    });

    // Forward newly received inbound SOS messages from remote phone peers onto LoRa if connected
    this.unsubscribeMesh = this.phoneMesh.subscribe((snap) => {
      if (!this.radio.isConnected()) return;
      for (const msg of snap.messages) {
        const isEmergencySos = msg.isEmergency || msg.type === MessageType.SOS;
        if (!isEmergencySos) continue;
        if (this.seenInboundSosIds.has(msg.id)) continue;
        this.seenInboundSosIds.add(msg.id);

        // Skip local-origin SOS (explicitly bridged via bridgeSosToRadio) and LoRa-injected messages
        if (msg.senderName === snap.localName) continue;
        if (this.seenBridgedIds.has(msg.id) || this.seenBridgedIds.has(this.shortIdOf(msg.id))) {
          this.stats.loopsPrevented++;
          this.emitStats();
          continue;
        }
        void this.bridgeSosToRadio(msg);
      }
    });
  }

  async bridgeSosToRadio(message: Message): Promise<boolean> {
    if (!this.radio.isConnected()) {
      return false;
    }
    const shortId = this.shortIdOf(message.id);
    if (this.seenBridgedIds.has(message.id) || this.seenBridgedIds.has(shortId)) {
      this.stats.loopsPrevented++;
      this.emitStats();
      return false;
    }

    this.recordBridgedId(message.id);
    this.recordBridgedId(shortId);
    this.seenInboundSosIds.add(message.id);

    const ok = await this.radio.send(message);
    if (ok) {
      this.stats.phoneToLora++;
      this.stats.lastBridgedAt = Date.now();
      this.emitStats();
    }
    return ok;
  }

  stop(): void {
    this.started = false;
    if (this.unsubscribeInbound) {
      this.unsubscribeInbound();
      this.unsubscribeInbound = null;
    }
    if (this.unsubscribeMesh) {
      this.unsubscribeMesh();
      this.unsubscribeMesh = null;
    }
  }
}
