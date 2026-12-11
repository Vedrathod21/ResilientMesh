import { createMessage, type Message, MessageType } from '../models/Message';
import { type HardwareNode, type MeshTransport, TransportType } from './MeshTransport';

export const MESHTASTIC_UUIDS = {
  MESH_SERVICE_UUID: '6ba1b218-15a8-461f-9fa8-5dcae273eafd',
  TORADIO_UUID: 'f75c76d2-129e-4dad-a1dd-786612987c9d',
  FROMRADIO_UUID: '2c55e69e-4993-11ed-b878-0242ac120002',
  FROMNUM_UUID: 'ed9da18c-a800-4f66-a670-aa7547e34453',
} as const;

export interface MeshtasticSnapshot {
  isConnected: boolean;
  statusText: string;
  nodes: HardwareNode[];
  isSimulated: boolean;
}

type InboundListener = (message: Message) => void;
type StateListener = (snapshot: MeshtasticSnapshot) => void;

/**
 * Phase 5 — Meshtastic / LoRa hardware bridge (interface + simulator + BLE integration path).
 */
export class MeshtasticBridge implements MeshTransport {
  readonly name = 'Meshtastic-LoRa';

  private connected = false;
  private statusText = 'Radio disconnected';
  private nodes: HardwareNode[] = [];
  private simulated = false;

  private inboundListeners = new Set<InboundListener>();
  private stateListeners = new Set<StateListener>();

  isConnected(): boolean {
    return this.connected;
  }

  getStatusText(): string {
    return this.statusText;
  }

  getNodes(): HardwareNode[] {
    return this.nodes;
  }

  getSnapshot(): MeshtasticSnapshot {
    return {
      isConnected: this.connected,
      statusText: this.statusText,
      nodes: this.nodes,
      isSimulated: this.simulated,
    };
  }

  subscribeState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  subscribeInbound(listener: InboundListener): () => void {
    this.inboundListeners.add(listener);
    return () => {
      this.inboundListeners.delete(listener);
    };
  }

  private notifyState(): void {
    const snap = this.getSnapshot();
    this.stateListeners.forEach((fn) => fn(snap));
  }

  private emitInbound(msg: Message): void {
    this.inboundListeners.forEach((fn) => fn(msg));
  }

  async start(): Promise<void> {
    this.statusText = 'Scanning for Meshtastic radios…';
    this.notifyState();
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.statusText = 'Radio disconnected';
    this.nodes = [];
    this.simulated = false;
    this.notifyState();
  }

  /**
   * Demo / lab mode: pretend a Heltec/RAK-style node is connected.
   */
  connectSimulated(nodeName = 'RM-LoRa-Node1'): void {
    this.simulated = true;
    this.connected = true;
    this.statusText = `Simulated radio: ${nodeName}`;
    this.nodes = [
      {
        id: 'sim-001',
        displayName: nodeName,
        transportType: TransportType.MESHTASTIC_BLE,
        macAddress: 'AA:BB:CC:DD:EE:01',
        firmwareVersion: '2.5.x-sim',
        batteryPercent: 87,
        isConnected: true,
        lastSeen: Date.now(),
      },
    ];
    this.notifyState();
  }

  /**
   * Send a ResilientMesh Message toward the LoRa mesh.
   */
  async send(message: Message): Promise<boolean> {
    if (!this.connected) {
      return false;
    }
    if (this.simulated) {
      if (message.type === MessageType.SOS) {
        const ack = createMessage({
          senderId: 'lora-remote',
          senderName: 'LoRa-Relay',
          content: 'ACK SOS via LoRa mesh',
          type: MessageType.SYSTEM,
          isEmergency: true,
          hopCount: message.hopCount + 1,
        });
        setTimeout(() => {
          if (this.connected && this.simulated) {
            this.emitInbound(ack);
          }
        }, 350);
      }
      return true;
    }
    // Real Web Bluetooth protobuf GATT write not available without hardware firmware pairing
    return false;
  }

  /**
   * Called when a FromRadio MeshPacket carrying text arrives.
   * Converts into ResilientMesh Message for phone-mesh rebroadcast.
   */
  onRadioTextReceived(fromNodeName: string, text: string, isEmergency = false): void {
    const msg = createMessage({
      senderId: `lora:${fromNodeName}`,
      senderName: fromNodeName,
      content: text,
      type: isEmergency ? MessageType.SOS : MessageType.TEXT,
      isEmergency,
      hopCount: 1,
    });
    this.emitInbound(msg);
  }

  getIntegrationChecklist(): string[] {
    return [
      'Add Meshtastic protobufs (org.meshtastic:protobufs or generated from upstream .proto)',
      'Implement BLE scanner filtered by MESH_SERVICE_UUID',
      'Connect → negotiate MTU 512 → write want_config to ToRadio',
      'Read FromRadio stream until NodeDB + endConfig received',
      'Subscribe to FromNum notifications for new packets',
      'Map MeshPacket.decoded.text → ResilientMesh Message and vice versa',
      'Optional: USB-OTG / Web Serial path for the same ToRadio/FromRadio framing',
      'Test with Heltec / RAK / T-Beam boards on Meshtastic firmware 2.x',
      'Respect regional LoRa frequency & duty-cycle regulations',
    ];
  }
}
