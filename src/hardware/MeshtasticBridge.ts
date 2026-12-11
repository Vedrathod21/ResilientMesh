import { createMessage, type Message, MessageType } from '../models/Message';
import {
  decodeFromRadioBytes,
  encodeToRadioTextPacket,
  encodeToRadioWantConfig,
  extractSerialFrames,
  formatCompactLoraPayload,
  parseCompactLoraPayload,
  wrapSerialFrame,
} from './MeshtasticCodec';
import { type HardwareNode, type MeshTransport, TransportType } from './MeshTransport';

export const MESHTASTIC_UUIDS = {
  MESH_SERVICE_UUID: '6ba1b218-15a8-461f-9fa8-5dcae273eafd',
  TORADIO_UUID: 'f75c76d2-129e-4dad-a1dd-786612987c9d',
  FROMRADIO_UUID: '2c55e69e-4993-11ed-b878-0242ac120002',
  FROMNUM_UUID: 'ed9da18c-a800-4f66-a670-aa7547e34453',
} as const;

export type RadioConnectionMode = 'disconnected' | 'simulated' | 'ble' | 'serial';

export interface HardwareCapabilities {
  webBluetoothSupported: boolean;
  webSerialSupported: boolean;
  note: string;
}

export interface MeshtasticSnapshot {
  isConnected: boolean;
  mode: RadioConnectionMode;
  statusText: string;
  nodes: HardwareNode[];
  isSimulated: boolean;
  capabilities: HardwareCapabilities;
  packetsTx: number;
  packetsRx: number;
  lastTxFrameBytes: number;
  lastError: string | null;
}

export interface RadioInboundEvent {
  message: Message;
  originShortId?: string;
}

interface GattCharacteristicLike {
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
  readValue: () => Promise<DataView>;
  startNotifications: () => Promise<unknown>;
  addEventListener: (type: string, listener: () => void) => void;
}

interface GattServiceLike {
  getCharacteristic: (uuid: string) => Promise<GattCharacteristicLike>;
}

interface GattServerLike {
  connected: boolean;
  connect: () => Promise<GattServerLike>;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<GattServiceLike>;
}

interface BluetoothDeviceLike {
  id?: string;
  name?: string;
  gatt?: GattServerLike;
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface NavigatorHardwareLike {
  bluetooth?: {
    requestDevice: (options: {
      filters: Array<{ services: string[] }>;
    }) => Promise<BluetoothDeviceLike>;
  };
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

export function detectHardwareCapabilities(): HardwareCapabilities {
  const nav =
    typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorHardwareLike) : undefined;
  const webBluetoothSupported = Boolean(nav?.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
  const webSerialSupported = Boolean(nav?.serial && typeof nav.serial.requestPort === 'function');

  let note = 'BLE/Serial APIs unavailable in this browser — use Simulator or Android native APK.';
  if (webBluetoothSupported && webSerialSupported) {
    note = 'Web Bluetooth & Web Serial APIs detected (requires HTTPS + physical Meshtastic node).';
  } else if (webBluetoothSupported) {
    note = 'Web Bluetooth API detected (USB Serial unavailable).';
  } else if (webSerialSupported) {
    note = 'Web Serial API detected (Web Bluetooth unavailable).';
  }

  return { webBluetoothSupported, webSerialSupported, note };
}

type InboundListener = (event: RadioInboundEvent) => void;
type StateListener = (snapshot: MeshtasticSnapshot) => void;

/**
 * Phase 5 + Priority 5 — Meshtastic / LoRa hardware bridge.
 * Supports:
 * - Deterministic lab simulator (`connectSimulated`)
 * - Real Web Bluetooth GATT (`connectBle`) and Web Serial (`connectSerial`) hardware paths
 *   using zero-dependency protobuf framing (`MeshtasticCodec`)
 */
export class MeshtasticBridge implements MeshTransport {
  readonly name = 'Meshtastic-LoRa';

  private connected = false;
  private mode: RadioConnectionMode = 'disconnected';
  private statusText = 'Radio disconnected';
  private nodes: HardwareNode[] = [];
  private simulated = false;
  private packetsTx = 0;
  private packetsRx = 0;
  private lastTxFrameBytes = 0;
  private lastError: string | null = null;
  private capabilities: HardwareCapabilities = detectHardwareCapabilities();

  private bleServer: GattServerLike | null = null;
  private toRadioChar: GattCharacteristicLike | null = null;
  private fromRadioChar: GattCharacteristicLike | null = null;
  private serialPort: SerialPortLike | null = null;
  private serialReaderCancel: (() => Promise<void>) | null = null;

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
      mode: this.mode,
      statusText: this.statusText,
      nodes: this.nodes,
      isSimulated: this.simulated,
      capabilities: this.capabilities,
      packetsTx: this.packetsTx,
      packetsRx: this.packetsRx,
      lastTxFrameBytes: this.lastTxFrameBytes,
      lastError: this.lastError,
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

  private emitInbound(message: Message, originShortId?: string): void {
    this.packetsRx++;
    this.inboundListeners.forEach((fn) => fn({ message, originShortId }));
    this.notifyState();
  }

  async start(): Promise<void> {
    this.capabilities = detectHardwareCapabilities();
    this.statusText = 'Ready to connect (BLE / USB Serial / Sim)';
    this.notifyState();
  }

  async stop(): Promise<void> {
    if (this.bleServer?.connected) {
      try {
        this.bleServer.disconnect();
      } catch {
        // Ignore disconnect errors during teardown
      }
    }
    this.bleServer = null;
    this.toRadioChar = null;
    this.fromRadioChar = null;

    if (this.serialReaderCancel) {
      try {
        await this.serialReaderCancel();
      } catch {
        // Ignore reader cancel failure
      }
      this.serialReaderCancel = null;
    }
    if (this.serialPort) {
      try {
        await this.serialPort.close();
      } catch {
        // Ignore close failure
      }
      this.serialPort = null;
    }

    this.connected = false;
    this.mode = 'disconnected';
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
    this.mode = 'simulated';
    this.lastError = null;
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
   * Attempts a real Web Bluetooth GATT connection to a Meshtastic device.
   * Honestly reports unsupported browser or device errors without faking hardware.
   */
  async connectBle(): Promise<boolean> {
    this.capabilities = detectHardwareCapabilities();
    const nav =
      typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorHardwareLike) : undefined;
    if (!this.capabilities.webBluetoothSupported || !nav?.bluetooth) {
      this.lastError = 'Web Bluetooth API not available in this browser.';
      this.statusText = 'BLE unsupported in browser';
      this.notifyState();
      return false;
    }

    try {
      this.statusText = 'Requesting Meshtastic BLE device…';
      this.lastError = null;
      this.notifyState();

      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: [MESHTASTIC_UUIDS.MESH_SERVICE_UUID] }],
      });
      if (!device.gatt) {
        throw new Error('Selected BLE device has no GATT server');
      }

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(MESHTASTIC_UUIDS.MESH_SERVICE_UUID);
      const toRadio = await service.getCharacteristic(MESHTASTIC_UUIDS.TORADIO_UUID);
      const fromRadio = await service.getCharacteristic(MESHTASTIC_UUIDS.FROMRADIO_UUID);
      const fromNum = await service.getCharacteristic(MESHTASTIC_UUIDS.FROMNUM_UUID);

      this.bleServer = server;
      this.toRadioChar = toRadio;
      this.fromRadioChar = fromRadio;

      // Kick off Meshtastic config download
      await this.writeBleToRadio(encodeToRadioWantConfig(42));
      await this.drainBleFromRadio();

      await fromNum.startNotifications();
      fromNum.addEventListener('characteristicvaluechanged', () => {
        void this.drainBleFromRadio();
      });

      this.simulated = false;
      this.connected = true;
      this.mode = 'ble';
      this.statusText = `BLE radio: ${device.name ?? 'Meshtastic'}`;
      this.nodes = [
        {
          id: device.id ?? 'ble-node',
          displayName: device.name ?? 'Meshtastic BLE',
          transportType: TransportType.MESHTASTIC_BLE,
          macAddress: device.id ?? null,
          firmwareVersion: 'BLE GATT',
          batteryPercent: null,
          isConnected: true,
          lastSeen: Date.now(),
        },
      ];
      this.notifyState();
      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'BLE connection failed';
      this.statusText = `BLE failed: ${this.lastError}`;
      this.connected = false;
      this.mode = 'disconnected';
      this.notifyState();
      return false;
    }
  }

  /**
   * Attempts a real Web Serial USB-OTG connection (115200 baud, 0x94 0xC3 framing).
   */
  async connectSerial(): Promise<boolean> {
    this.capabilities = detectHardwareCapabilities();
    const nav =
      typeof navigator !== 'undefined' ? (navigator as unknown as NavigatorHardwareLike) : undefined;
    if (!this.capabilities.webSerialSupported || !nav?.serial) {
      this.lastError = 'Web Serial API not available in this browser.';
      this.statusText = 'USB Serial unsupported in browser';
      this.notifyState();
      return false;
    }

    try {
      this.statusText = 'Requesting Meshtastic USB Serial port…';
      this.lastError = null;
      this.notifyState();

      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      this.serialPort = port;

      if (port.writable) {
        const writer = port.writable.getWriter();
        await writer.write(wrapSerialFrame(encodeToRadioWantConfig(42)));
        writer.releaseLock();
      }

      if (port.readable) {
        const reader = port.readable.getReader();
        this.serialReaderCancel = async () => {
          await reader.cancel();
          reader.releaseLock();
        };
        void this.pumpSerialReader(reader);
      }

      this.simulated = false;
      this.connected = true;
      this.mode = 'serial';
      this.statusText = 'USB Serial radio connected (115200 baud)';
      this.nodes = [
        {
          id: 'usb-serial-01',
          displayName: 'Meshtastic USB',
          transportType: TransportType.MESHTASTIC_USB,
          macAddress: null,
          firmwareVersion: 'Serial 115200',
          batteryPercent: null,
          isConnected: true,
          lastSeen: Date.now(),
        },
      ];
      this.notifyState();
      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'USB Serial connection failed';
      this.statusText = `Serial failed: ${this.lastError}`;
      this.connected = false;
      this.mode = 'disconnected';
      this.notifyState();
      return false;
    }
  }

  private async pumpSerialReader(
    reader: ReadableStreamDefaultReader<Uint8Array>
  ): Promise<void> {
    let buffer: Uint8Array = new Uint8Array(0);
    try {
      while (this.connected && this.mode === 'serial') {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.length === 0) continue;

        const merged = new Uint8Array(buffer.length + value.length);
        merged.set(buffer, 0);
        merged.set(value, buffer.length);

        const extracted = extractSerialFrames(merged);
        buffer = new Uint8Array(extracted.remainder);
        for (const frame of extracted.frames) {
          this.handleFromRadioFrame(frame);
        }
      }
    } catch {
      // Port closed or disconnected
    }
  }

  private async writeBleToRadio(bytes: Uint8Array): Promise<void> {
    if (!this.toRadioChar) return;
    const copy = new Uint8Array(bytes);
    if (this.toRadioChar.writeValueWithResponse) {
      await this.toRadioChar.writeValueWithResponse(copy);
    } else {
      await this.toRadioChar.writeValue(copy);
    }
  }

  private async drainBleFromRadio(): Promise<void> {
    if (!this.fromRadioChar) return;
    for (let i = 0; i < 32; i++) {
      const view = await this.fromRadioChar.readValue();
      if (view.byteLength === 0) break;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      this.handleFromRadioFrame(bytes);
    }
  }

  private handleFromRadioFrame(frame: Uint8Array): void {
    const decoded = decodeFromRadioBytes(frame);
    if (!decoded) return;
    if (decoded.kind === 'packet' && decoded.text) {
      const fromLabel =
        decoded.fromNodeNum !== undefined ? `!${decoded.fromNodeNum.toString(16)}` : 'LoRa-Node';
      this.onRadioTextReceived(fromLabel, decoded.text, false);
    }
  }

  /**
   * Send a ResilientMesh Message toward the LoRa mesh using compact <=233B wire framing.
   */
  async send(message: Message): Promise<boolean> {
    if (!this.connected) {
      return false;
    }

    const compactText = formatCompactLoraPayload(message);
    const toRadioFrame = encodeToRadioTextPacket({
      text: compactText,
      hopLimit: message.isEmergency ? 5 : 3,
      wantAck: message.isEmergency,
    });
    this.lastTxFrameBytes = toRadioFrame.length;

    if (this.simulated) {
      this.packetsTx++;
      this.notifyState();
      if (message.type === MessageType.SOS) {
        const ack = createMessage({
          senderId: 'lora-remote',
          senderName: 'LoRa-Relay',
          content: `ACK SOS (${toRadioFrame.length}B LoRa frame) via LoRa mesh`,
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

    if (this.mode === 'ble' && this.toRadioChar) {
      try {
        await this.writeBleToRadio(toRadioFrame);
        this.packetsTx++;
        this.notifyState();
        return true;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : 'BLE TX failed';
        this.notifyState();
        return false;
      }
    }

    if (this.mode === 'serial' && this.serialPort?.writable) {
      try {
        const writer = this.serialPort.writable.getWriter();
        await writer.write(wrapSerialFrame(toRadioFrame));
        writer.releaseLock();
        this.packetsTx++;
        this.notifyState();
        return true;
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : 'Serial TX failed';
        this.notifyState();
        return false;
      }
    }

    return false;
  }

  /**
   * Called when a FromRadio MeshPacket carrying text arrives (real hardware or simulator).
   * Unpacks RM1 compact LoRa envelopes if present, preserving originShortId for loop suppression.
   */
  onRadioTextReceived(fromNodeName: string, text: string, isEmergency = false): void {
    const parsed = parseCompactLoraPayload(text);
    if (parsed) {
      const msg = createMessage({
        senderId: `lora:${parsed.senderName}`,
        senderName: parsed.senderName,
        content: parsed.body,
        type: parsed.isEmergency ? MessageType.SOS : MessageType.TEXT,
        isEmergency: parsed.isEmergency,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        hopCount: 1,
      });
      this.emitInbound(msg, parsed.shortId);
      return;
    }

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
      'Protobuf framing (ToRadio / FromRadio / MeshPacket TEXT_MESSAGE_APP) implemented in MeshtasticCodec',
      'Compact RM1 LoRa envelope enforces <= 233 UTF-8 bytes with GPS & emergency flags',
      'Web Bluetooth (MESH_SERVICE_UUID / TORADIO / FROMRADIO / FROMNUM) & USB Serial 0x94 0xC3 paths wired',
      'Android production APK path: org.meshtastic:protobufs + Kable BLE + MTU 512 negotiation',
      'Physical verification pending: Heltec V3 / RAK4631 / T-Beam hardware pairing outdoors',
      'Respect regional LoRa frequency & duty-cycle regulations (US915 / EU868 / IN865)',
    ];
  }
}
