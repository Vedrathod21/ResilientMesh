export enum MessageType {
  TEXT = 'TEXT',
  SOS = 'SOS',
  LOCATION = 'LOCATION',
  SYSTEM = 'SYSTEM',
}

export type EncryptionStatus = 'e2e' | 'transport' | 'decrypt-failed';

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  content: string;
  timestamp: number;
  type: MessageType;
  hopCount: number;
  isEmergency: boolean;
  ttlMs: number;
  targetName: string;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  encryptionStatus?: EncryptionStatus;
}

export const MESSAGE_CONSTANTS = {
  MAX_HOPS: 5,
  MAX_HOPS_EMERGENCY: 8,
  DEFAULT_TTL_MS: 5 * 60 * 1000,
  EMERGENCY_TTL_MS: 30 * 60 * 1000,
} as const;

export function createMessage(
  partial: Omit<Partial<Message>, 'senderId' | 'senderName' | 'content'> & {
    senderId: string;
    senderName: string;
    content: string;
  }
): Message {
  return {
    id: partial.id ?? generateId(),
    senderId: partial.senderId,
    senderName: partial.senderName,
    content: partial.content,
    timestamp: partial.timestamp ?? Date.now(),
    type: partial.type ?? MessageType.TEXT,
    hopCount: partial.hopCount ?? 0,
    isEmergency: partial.isEmergency ?? false,
    ttlMs: partial.ttlMs ?? MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
    targetName: partial.targetName ?? '',
    latitude: partial.latitude ?? null,
    longitude: partial.longitude ?? null,
    accuracyMeters: partial.accuracyMeters ?? null,
  };
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getExpiresAt(msg: Message): number {
  return msg.timestamp + msg.ttlMs;
}

export function getRemainingTtlMs(msg: Message, now: number = Date.now()): number {
  return Math.max(0, getExpiresAt(msg) - now);
}

export function isMessageExpired(msg: Message, now: number = Date.now()): boolean {
  return now > getExpiresAt(msg);
}

export function isValidMessage(msg: Message): boolean {
  return (
    msg.id.trim().length > 0 &&
    msg.senderName.trim().length > 0 &&
    Number.isFinite(msg.timestamp) &&
    msg.timestamp > 0 &&
    Number.isFinite(msg.hopCount) &&
    msg.hopCount >= 0 &&
    Number.isFinite(msg.ttlMs) &&
    msg.ttlMs > 0
  );
}

export function maxHopsForType(msg: Message): number {
  return msg.isEmergency || msg.type === MessageType.SOS
    ? MESSAGE_CONSTANTS.MAX_HOPS_EMERGENCY
    : MESSAGE_CONSTANTS.MAX_HOPS;
}

export function canForwardMessage(
  msg: Message,
  maxHops: number = maxHopsForType(msg),
  now: number = Date.now()
): boolean {
  return msg.hopCount < maxHops && !isMessageExpired(msg, now);
}

export function nextHopMessage(msg: Message): Message {
  return {
    ...msg,
    hopCount: msg.hopCount + 1,
  };
}

export function hasMessageLocation(msg: Message): boolean {
  return (
    msg.latitude !== undefined &&
    msg.latitude !== null &&
    !Number.isNaN(msg.latitude) &&
    msg.longitude !== undefined &&
    msg.longitude !== null &&
    !Number.isNaN(msg.longitude)
  );
}

export function formatLocationSummary(msg: Message): string {
  if (!hasMessageLocation(msg)) return '';
  const lat = (msg.latitude as number).toFixed(5);
  const lon = (msg.longitude as number).toFixed(5);
  const acc =
    msg.accuracyMeters !== undefined && msg.accuracyMeters !== null
      ? ` ±${Math.round(msg.accuracyMeters)}m`
      : '';
  return `${lat}, ${lon}${acc}`;
}

/**
 * Splits a string at most (limit - 1) times, preserving delimiters in the final element
 * to match Kotlin's String.split("|", limit = 13).
 */
function splitWithLimit(input: string, delimiter: string, limit: number): string[] {
  if (limit <= 1) return [input];
  const result: string[] = [];
  let startIndex = 0;
  for (let i = 0; i < limit - 1; i++) {
    const idx = input.indexOf(delimiter, startIndex);
    if (idx === -1) break;
    result.push(input.slice(startIndex, idx));
    startIndex = idx + delimiter.length;
  }
  result.push(input.slice(startIndex));
  return result;
}

function parseMessageType(raw: string): MessageType {
  if (raw === MessageType.SOS) return MessageType.SOS;
  if (raw === MessageType.LOCATION) return MessageType.LOCATION;
  if (raw === MessageType.SYSTEM) return MessageType.SYSTEM;
  return MessageType.TEXT;
}

function parseOptionalNumber(raw: string): number | null {
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function messageToPayloadBytes(msg: Message): Uint8Array {
  const emergencyFlag = msg.isEmergency ? '1' : '0';
  const lat = msg.latitude !== undefined && msg.latitude !== null ? String(msg.latitude) : '';
  const lon = msg.longitude !== undefined && msg.longitude !== null ? String(msg.longitude) : '';
  const acc =
    msg.accuracyMeters !== undefined && msg.accuracyMeters !== null
      ? String(msg.accuracyMeters)
      : '';

  const line = [
    msg.id,
    msg.senderId,
    msg.senderName,
    String(msg.timestamp),
    msg.type,
    String(msg.hopCount),
    emergencyFlag,
    String(msg.ttlMs),
    msg.targetName,
    lat,
    lon,
    acc,
    msg.content,
  ].join('|');

  return new TextEncoder().encode(line);
}

export function messageFromPayloadBytes(bytes: Uint8Array): Message | null {
  try {
    const str = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const parts = splitWithLimit(str, '|', 13);

    if (parts.length >= 13) {
      return createMessage({
        id: parts[0],
        senderId: parts[1],
        senderName: parts[2],
        timestamp: parseOptionalNumber(parts[3]) ?? Date.now(),
        type: parseMessageType(parts[4]),
        hopCount: Math.trunc(parseOptionalNumber(parts[5]) ?? 0),
        isEmergency: parts[6] === '1',
        ttlMs: parseOptionalNumber(parts[7]) ?? MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
        targetName: parts[8],
        latitude: parseOptionalNumber(parts[9]),
        longitude: parseOptionalNumber(parts[10]),
        accuracyMeters: parseOptionalNumber(parts[11]),
        content: parts[12],
      });
    }

    if (parts.length >= 10) {
      return createMessage({
        id: parts[0],
        senderId: parts[1],
        senderName: parts[2],
        timestamp: parseOptionalNumber(parts[3]) ?? Date.now(),
        type: parseMessageType(parts[4]),
        hopCount: Math.trunc(parseOptionalNumber(parts[5]) ?? 0),
        isEmergency: parts[6] === '1',
        ttlMs: parseOptionalNumber(parts[7]) ?? MESSAGE_CONSTANTS.DEFAULT_TTL_MS,
        targetName: parts[8],
        content: parts[9],
      });
    }

    if (parts.length >= 8) {
      return createMessage({
        id: parts[0],
        senderId: parts[1],
        senderName: parts[2],
        timestamp: parseOptionalNumber(parts[3]) ?? Date.now(),
        type: parseMessageType(parts[4]),
        hopCount: Math.trunc(parseOptionalNumber(parts[5]) ?? 0),
        isEmergency: parts[6] === '1',
        content: parts[7],
      });
    }

    return null;
  } catch {
    return null;
  }
}
