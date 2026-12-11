import type { Message } from '../models/Message';
import type { MeshConnectionManager } from '../network/MeshConnectionManager';
import type { MeshtasticBridge } from './MeshtasticBridge';

/**
 * Phase 5 — bridges phone Nearby mesh ↔ external Meshtastic/LoRa radio.
 *
 * Policy (MVP):
 * - SOS / emergency messages originating on the phone are also pushed to the radio bridge.
 * - Messages arriving from the radio are injected into the phone mesh (broadcast to connected peers).
 */
export class BridgeRouter {
  private readonly phoneMesh: MeshConnectionManager;
  private readonly radio: MeshtasticBridge;
  private started = false;
  private unsubscribeInbound: (() => void) | null = null;

  constructor(phoneMesh: MeshConnectionManager, radio: MeshtasticBridge) {
    this.phoneMesh = phoneMesh;
    this.radio = radio;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribeInbound = this.radio.subscribeInbound((msg) => {
      this.phoneMesh.sendMessage(`[LoRa] ${msg.content}`, msg.isEmergency);
    });
  }

  async bridgeSosToRadio(message: Message): Promise<boolean> {
    if (!this.radio.isConnected()) {
      return false;
    }
    return this.radio.send(message);
  }

  stop(): void {
    this.started = false;
    if (this.unsubscribeInbound) {
      this.unsubscribeInbound();
      this.unsubscribeInbound = null;
    }
  }
}
