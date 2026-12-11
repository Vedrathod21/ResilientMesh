import type { Message } from '../models/Message';

export enum TransportType {
  NEARBY_PHONE = 'NEARBY_PHONE',
  MESHTASTIC_BLE = 'MESHTASTIC_BLE',
  MESHTASTIC_USB = 'MESHTASTIC_USB',
  LORA_RAW = 'LORA_RAW',
}

export interface HardwareNode {
  id: string;
  displayName: string;
  transportType: TransportType;
  macAddress?: string | null;
  firmwareVersion?: string | null;
  batteryPercent?: number | null;
  isConnected: boolean;
  lastSeen: number;
}

/**
 * Phase 5 — unified transport abstraction.
 * Nearby (phone-to-phone) and Meshtastic/LoRa radio both implement this.
 */
export interface MeshTransport {
  readonly name: string;
  isConnected(): boolean;
  getStatusText(): string;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: Message): Promise<boolean>;
}
