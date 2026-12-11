import { hasMessageLocation, type Message } from '../models/Message';

export const MAX_LORA_PAYLOAD_BYTES = 233;
export const MESHTASTIC_SERIAL_START1 = 0x94;
export const MESHTASTIC_SERIAL_START2 = 0xc3;
export const MESHTASTIC_BROADCAST_ADDR = 0xffffffff;

export enum MeshtasticPortNum {
  UNKNOWN_APP = 0,
  TEXT_MESSAGE_APP = 1,
  POSITION_APP = 3,
}

export interface CompactLoraEnvelope {
  shortId: string;
  isEmergency: boolean;
  senderName: string;
  latitude: number | null;
  longitude: number | null;
  body: string;
}

export interface DecodedFromRadio {
  kind: 'packet' | 'my_info' | 'config_complete' | 'other';
  packetId?: number;
  fromNodeNum?: number;
  toNodeNum?: number;
  portNum?: number;
  text?: string;
  myNodeNum?: number;
  configCompleteId?: number;
}

// ─── Protobuf wire primitives (zero-dependency) ────────────────────

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return new Uint8Array(bytes);
}

function encodeTag(fieldNumber: number, wireType: 0 | 2 | 5): Uint8Array {
  return encodeVarint((fieldNumber << 3) | wireType);
}

function encodeFixed32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  const v = value >>> 0;
  out[0] = v & 0xff;
  out[1] = (v >>> 8) & 0xff;
  out[2] = (v >>> 16) & 0xff;
  out[3] = (v >>> 24) & 0xff;
  return out;
}

function encodeLengthDelimited(fieldNumber: number, payload: Uint8Array): Uint8Array {
  return concatBytes([encodeTag(fieldNumber, 2), encodeVarint(payload.length), payload]);
}

function readVarint(bytes: Uint8Array, start: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let idx = start;
  while (idx < bytes.length && shift <= 35) {
    const b = bytes[idx++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { value: result >>> 0, next: idx };
    }
    shift += 7;
  }
  return null;
}

function readFixed32(bytes: Uint8Array, start: number): { value: number; next: number } | null {
  if (start + 4 > bytes.length) return null;
  const value =
    (bytes[start] |
      (bytes[start + 1] << 8) |
      (bytes[start + 2] << 16) |
      (bytes[start + 3] << 24)) >>>
    0;
  return { value, next: start + 4 };
}

function skipWireValue(
  bytes: Uint8Array,
  start: number,
  wireType: number
): number | null {
  switch (wireType) {
    case 0: {
      const v = readVarint(bytes, start);
      return v ? v.next : null;
    }
    case 1:
      return start + 8 <= bytes.length ? start + 8 : null;
    case 2: {
      const len = readVarint(bytes, start);
      if (!len || len.next + len.value > bytes.length) return null;
      return len.next + len.value;
    }
    case 5:
      return start + 4 <= bytes.length ? start + 4 : null;
    default:
      return null;
  }
}

// ─── Meshtastic ToRadio / FromRadio Binary Framing ─────────────────

export function encodeToRadioWantConfig(configId = 42): Uint8Array {
  // ToRadio.want_config_id = field 3 (varint)
  return concatBytes([encodeTag(3, 0), encodeVarint(configId)]);
}

export function encodeToRadioTextPacket(options: {
  text: string;
  packetId?: number;
  toNodeNum?: number;
  fromNodeNum?: number;
  hopLimit?: number;
  wantAck?: boolean;
  channel?: number;
}): Uint8Array {
  const payloadBytes = new TextEncoder().encode(options.text);

  // meshtastic.Data: portnum (1 = TEXT_MESSAGE_APP), payload (2)
  const dataMsg = concatBytes([
    encodeTag(1, 0),
    encodeVarint(MeshtasticPortNum.TEXT_MESSAGE_APP),
    encodeLengthDelimited(2, payloadBytes),
  ]);

  const packetId = options.packetId ?? ((Date.now() & 0xffffffff) >>> 0);
  const toNode = options.toNodeNum ?? MESHTASTIC_BROADCAST_ADDR;
  const hopLimit = options.hopLimit ?? 3;

  const packetParts: Uint8Array[] = [];
  if (options.fromNodeNum !== undefined) {
    packetParts.push(encodeTag(1, 5), encodeFixed32(options.fromNodeNum));
  }
  packetParts.push(encodeTag(2, 5), encodeFixed32(toNode));
  if (options.channel !== undefined && options.channel > 0) {
    packetParts.push(encodeTag(3, 0), encodeVarint(options.channel));
  }
  packetParts.push(encodeLengthDelimited(4, dataMsg));
  packetParts.push(encodeTag(6, 5), encodeFixed32(packetId));
  packetParts.push(encodeTag(9, 0), encodeVarint(hopLimit));
  if (options.wantAck) {
    packetParts.push(encodeTag(10, 0), encodeVarint(1));
  }

  const meshPacket = concatBytes(packetParts);
  // ToRadio.packet = field 1 (length-delimited)
  return encodeLengthDelimited(1, meshPacket);
}

function decodeDataMessage(bytes: Uint8Array): { portNum: number; payload: Uint8Array } | null {
  let idx = 0;
  let portNum = MeshtasticPortNum.UNKNOWN_APP;
  let payload: Uint8Array = new Uint8Array(0);
  while (idx < bytes.length) {
    const tag = readVarint(bytes, idx);
    if (!tag) return null;
    idx = tag.next;
    const field = tag.value >>> 3;
    const wire = tag.value & 0x07;
    if (field === 1 && wire === 0) {
      const v = readVarint(bytes, idx);
      if (!v) return null;
      portNum = v.value;
      idx = v.next;
    } else if (field === 2 && wire === 2) {
      const len = readVarint(bytes, idx);
      if (!len || len.next + len.value > bytes.length) return null;
      payload = bytes.subarray(len.next, len.next + len.value);
      idx = len.next + len.value;
    } else {
      const skipped = skipWireValue(bytes, idx, wire);
      if (skipped === null) return null;
      idx = skipped;
    }
  }
  return { portNum, payload };
}

function decodeMeshPacket(bytes: Uint8Array): Omit<DecodedFromRadio, 'kind'> | null {
  let idx = 0;
  let fromNodeNum: number | undefined;
  let toNodeNum: number | undefined;
  let packetId: number | undefined;
  let portNum: number | undefined;
  let text: string | undefined;

  while (idx < bytes.length) {
    const tag = readVarint(bytes, idx);
    if (!tag) return null;
    idx = tag.next;
    const field = tag.value >>> 3;
    const wire = tag.value & 0x07;

    if (field === 1 && wire === 5) {
      const v = readFixed32(bytes, idx);
      if (!v) return null;
      fromNodeNum = v.value;
      idx = v.next;
    } else if (field === 2 && wire === 5) {
      const v = readFixed32(bytes, idx);
      if (!v) return null;
      toNodeNum = v.value;
      idx = v.next;
    } else if (field === 4 && wire === 2) {
      const len = readVarint(bytes, idx);
      if (!len || len.next + len.value > bytes.length) return null;
      const decoded = decodeDataMessage(bytes.subarray(len.next, len.next + len.value));
      if (decoded) {
        portNum = decoded.portNum;
        if (decoded.portNum === MeshtasticPortNum.TEXT_MESSAGE_APP) {
          text = new TextDecoder().decode(decoded.payload);
        }
      }
      idx = len.next + len.value;
    } else if (field === 6 && wire === 5) {
      const v = readFixed32(bytes, idx);
      if (!v) return null;
      packetId = v.value;
      idx = v.next;
    } else {
      const skipped = skipWireValue(bytes, idx, wire);
      if (skipped === null) return null;
      idx = skipped;
    }
  }

  return { packetId, fromNodeNum, toNodeNum, portNum, text };
}

export function decodeFromRadioBytes(bytes: Uint8Array): DecodedFromRadio | null {
  if (bytes.length === 0) return null;
  let idx = 0;
  let out: DecodedFromRadio = { kind: 'other' };

  while (idx < bytes.length) {
    const tag = readVarint(bytes, idx);
    if (!tag) return null;
    idx = tag.next;
    const field = tag.value >>> 3;
    const wire = tag.value & 0x07;

    if (field === 2 && wire === 2) {
      const len = readVarint(bytes, idx);
      if (!len || len.next + len.value > bytes.length) return null;
      const pkt = decodeMeshPacket(bytes.subarray(len.next, len.next + len.value));
      if (!pkt) return null;
      out = { kind: 'packet', ...pkt };
      idx = len.next + len.value;
    } else if (field === 3 && wire === 2) {
      const len = readVarint(bytes, idx);
      if (!len || len.next + len.value > bytes.length) return null;
      const myInfoBytes = bytes.subarray(len.next, len.next + len.value);
      const innerTag = readVarint(myInfoBytes, 0);
      if (innerTag && innerTag.value >>> 3 === 1 && (innerTag.value & 0x07) === 0) {
        const num = readVarint(myInfoBytes, innerTag.next);
        if (num) {
          out = { kind: 'my_info', myNodeNum: num.value };
        }
      }
      idx = len.next + len.value;
    } else if (field === 7 && wire === 0) {
      const v = readVarint(bytes, idx);
      if (!v) return null;
      out = { kind: 'config_complete', configCompleteId: v.value };
      idx = v.next;
    } else {
      const skipped = skipWireValue(bytes, idx, wire);
      if (skipped === null) return null;
      idx = skipped;
    }
  }

  return out;
}

/**
 * Helper for encoding a FromRadio packet (used by hardware simulator/tests).
 */
export function encodeFromRadioPacket(toRadioBytes: Uint8Array, id = 1): Uint8Array | null {
  // ToRadio has MeshPacket in field 1 (tag 0x0A + length + meshPacket)
  const tag = readVarint(toRadioBytes, 0);
  if (!tag || tag.value >>> 3 !== 1 || (tag.value & 0x07) !== 2) return null;
  const len = readVarint(toRadioBytes, tag.next);
  if (!len || len.next + len.value > toRadioBytes.length) return null;
  const meshPacket = toRadioBytes.subarray(len.next, len.next + len.value);
  return concatBytes([
    encodeTag(1, 0),
    encodeVarint(id),
    encodeLengthDelimited(2, meshPacket),
  ]);
}

// ─── Serial Stream Framing (0x94 0xC3 + 2-byte big-endian length) ──

export function wrapSerialFrame(protobufPayload: Uint8Array): Uint8Array {
  const len = protobufPayload.length;
  const out = new Uint8Array(4 + len);
  out[0] = MESHTASTIC_SERIAL_START1;
  out[1] = MESHTASTIC_SERIAL_START2;
  out[2] = (len >>> 8) & 0xff;
  out[3] = len & 0xff;
  out.set(protobufPayload, 4);
  return out;
}

export function extractSerialFrames(buffer: Uint8Array): {
  frames: Uint8Array[];
  remainder: Uint8Array;
} {
  const frames: Uint8Array[] = [];
  let idx = 0;

  while (idx + 4 <= buffer.length) {
    if (buffer[idx] !== MESHTASTIC_SERIAL_START1 || buffer[idx + 1] !== MESHTASTIC_SERIAL_START2) {
      idx++;
      continue;
    }
    const len = (buffer[idx + 2] << 8) | buffer[idx + 3];
    if (len > 512) {
      idx += 2;
      continue;
    }
    if (idx + 4 + len > buffer.length) {
      break;
    }
    frames.push(buffer.subarray(idx + 4, idx + 4 + len));
    idx += 4 + len;
  }

  return {
    frames,
    remainder: buffer.subarray(idx),
  };
}

// ─── Compact LoRa Wire Envelope (<= 233 UTF-8 bytes) ────────────────

function truncateUtf8(str: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const enc = new TextEncoder();
  if (enc.encode(str).length <= maxBytes) return str;
  let end = str.length;
  while (end > 0) {
    const candidate = end > 1 ? `${str.slice(0, end - 1)}…` : '';
    if (enc.encode(candidate).length <= maxBytes) {
      return candidate;
    }
    end--;
  }
  return '';
}

function sanitizeField(val: string): string {
  return val.replace(/\|/g, '/').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Formats a ResilientMesh Message into a compact LoRa-safe string strictly <= 233 UTF-8 bytes,
 * preserving short origin ID (anti-looping), emergency flag, sender, and coordinates.
 */
export function formatCompactLoraPayload(message: Message): string {
  const shortId = message.id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12) || 'msg';
  const emg = message.isEmergency ? '1' : '0';
  const sender = sanitizeField(message.senderName).slice(0, 18) || 'Node';
  const coords = hasMessageLocation(message)
    ? `${(message.latitude as number).toFixed(5)},${(message.longitude as number).toFixed(5)}`
    : '-';

  const header = `RM1|${shortId}|${emg}|${sender}|${coords}|`;
  const headerBytes = new TextEncoder().encode(header).length;
  const bodyBudget = Math.max(0, MAX_LORA_PAYLOAD_BYTES - headerBytes);
  const body = truncateUtf8(sanitizeField(message.content), bodyBudget);
  return `${header}${body}`;
}

export function parseCompactLoraPayload(raw: string): CompactLoraEnvelope | null {
  if (!raw.startsWith('RM1|')) return null;
  const parts = raw.split('|');
  if (parts.length < 6) return null;
  const [, shortId, emgStr, senderName, coordsStr, ...bodyParts] = parts;
  if (!shortId || !senderName) return null;

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (coordsStr && coordsStr !== '-') {
    const [latS, lonS] = coordsStr.split(',');
    const lat = Number(latS);
    const lon = Number(lonS);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      latitude = lat;
      longitude = lon;
    }
  }

  return {
    shortId,
    isEmergency: emgStr === '1',
    senderName,
    latitude,
    longitude,
    body: bodyParts.join('|'),
  };
}
