import { afterEach, describe, expect, it, vi } from 'vitest';
import { BridgeRouter } from '../hardware/BridgeRouter';
import { MeshtasticBridge } from '../hardware/MeshtasticBridge';
import {
  decodeFromRadioBytes,
  encodeFromRadioPacket,
  encodeToRadioTextPacket,
  encodeToRadioWantConfig,
  extractSerialFrames,
  formatCompactLoraPayload,
  MAX_LORA_PAYLOAD_BYTES,
  parseCompactLoraPayload,
  wrapSerialFrame,
} from '../hardware/MeshtasticCodec';
import { createMessage, MessageType } from '../models/Message';
import {
  MeshConnectionManager,
  type PacketTransport,
  type WirePacket,
} from '../network/MeshConnectionManager';

class InMemoryMeshBus {
  private handlers = new Set<(packet: WirePacket) => void>();

  createTransport(): PacketTransport {
    let closed = false;
    let localHandler: ((packet: WirePacket) => void) | null = null;
    return {
      post: (packet: WirePacket) => {
        if (closed) return false;
        for (const handler of Array.from(this.handlers)) {
          handler(packet);
        }
        return true;
      },
      onPacket: (handler: (packet: WirePacket) => void) => {
        localHandler = handler;
        this.handlers.add(handler);
        return () => {
          if (localHandler) {
            this.handlers.delete(localHandler);
          }
        };
      },
      close: () => {
        closed = true;
        if (localHandler) {
          this.handlers.delete(localHandler);
        }
      },
    };
  }
}

describe('Priority 5 — Meshtastic Codec, Hardware Readiness & BridgeRouter Anti-Loop', () => {
  const managers: MeshConnectionManager[] = [];

  afterEach(() => {
    for (const m of managers) {
      m.stop();
    }
    managers.length = 0;
    vi.useRealTimers();
  });

  it('frames and decodes Meshtastic ToRadio/FromRadio protobuf packets and 0x94 0xC3 serial streams', () => {
    const wantCfg = encodeToRadioWantConfig(77);
    expect(wantCfg).toEqual(new Uint8Array([0x18, 77]));

    const toRadio = encodeToRadioTextPacket({
      text: 'RM1|sos1|1|Phone-A|37.77,-122.41|Medical aid',
      packetId: 0x12345678,
      fromNodeNum: 0x0a0b0c0d,
      hopLimit: 5,
      wantAck: true,
    });

    const fromRadio = encodeFromRadioPacket(toRadio, 9);
    expect(fromRadio).not.toBeNull();

    const decoded = decodeFromRadioBytes(fromRadio!);
    expect(decoded?.kind).toBe('packet');
    expect(decoded?.packetId).toBe(0x12345678);
    expect(decoded?.fromNodeNum).toBe(0x0a0b0c0d);
    expect(decoded?.text).toBe('RM1|sos1|1|Phone-A|37.77,-122.41|Medical aid');

    // Serial 0x94 0xC3 framing across split chunks
    const framed = wrapSerialFrame(fromRadio!);
    const part1 = framed.subarray(0, 8);
    const part2 = framed.subarray(8);

    const firstPass = extractSerialFrames(part1);
    expect(firstPass.frames.length).toBe(0);

    const combined = new Uint8Array(firstPass.remainder.length + part2.length);
    combined.set(firstPass.remainder, 0);
    combined.set(part2, firstPass.remainder.length);

    const secondPass = extractSerialFrames(combined);
    expect(secondPass.frames.length).toBe(1);
    expect(decodeFromRadioBytes(secondPass.frames[0])?.text).toBe(
      'RM1|sos1|1|Phone-A|37.77,-122.41|Medical aid'
    );
  });

  it('keeps compact RM1 LoRa payloads within 233 UTF-8 bytes while preserving SOS flag and GPS', () => {
    const longNote = 'Emergency bridge collapsed near river crossing '.repeat(12);
    const sos = createMessage({
      id: 'sos-gateway-123456',
      senderId: 'Phone-A',
      senderName: 'Phone-A',
      content: longNote,
      type: MessageType.SOS,
      isEmergency: true,
      latitude: 37.77492,
      longitude: -122.41942,
      accuracyMeters: 12,
    });

    const compact = formatCompactLoraPayload(sos);
    expect(new TextEncoder().encode(compact).length).toBeLessThanOrEqual(MAX_LORA_PAYLOAD_BYTES);

    const parsed = parseCompactLoraPayload(compact);
    expect(parsed).not.toBeNull();
    expect(parsed?.shortId).toBe('sos-gateway-');
    expect(parsed?.isEmergency).toBe(true);
    expect(parsed?.senderName).toBe('Phone-A');
    expect(parsed?.latitude).toBeCloseTo(37.77492, 5);
    expect(parsed?.longitude).toBeCloseTo(-122.41942, 5);
  });

  it('bridges Phone SOS -> LoRa, relays inbound Phone SOS, and blocks LoRa echo loops', async () => {
    const bus = new InMemoryMeshBus();
    const phoneA = new MeshConnectionManager('Phone-A', {
      transportFactory: () => bus.createTransport(),
      advertiseIntervalMs: 60_000,
    });
    const phoneB = new MeshConnectionManager('Phone-B', {
      transportFactory: () => bus.createTransport(),
      advertiseIntervalMs: 60_000,
    });
    managers.push(phoneA, phoneB);

    const radio = new MeshtasticBridge();
    const router = new BridgeRouter(phoneA, radio);
    router.start();

    phoneA.start();
    phoneB.start();
    const bOnA = phoneA.getSnapshot().peers.find((p) => p.name === 'Phone-B')!;
    phoneA.requestConnectionTo(bOnA.endpointId);
    phoneB.acceptConnection(phoneB.getSnapshot().pendingRequest!.endpointId);

    radio.connectSimulated('RM-LoRa-Gateway');

    // 1. Direct SOS on Phone-A bridged to LoRa
    const sosA = phoneA.sendSos('SOS — generator down', null);
    const bridged = await router.bridgeSosToRadio(sosA);
    expect(bridged).toBe(true);
    expect(router.getStats().phoneToLora).toBe(1);
    expect(radio.getSnapshot().lastTxFrameBytes).toBeGreaterThan(20);

    // 2. If same RM1 envelope echoes back from LoRa, BridgeRouter blocks the loop
    const compactA = formatCompactLoraPayload(sosA);
    radio.onRadioTextReceived('LoRa-Echo', compactA, true);
    expect(router.getStats().loopsPrevented).toBe(1);
    expect(router.getStats().loraToPhone).toBe(0);

    // 3. New remote LoRa emergency packet injects into Phone mesh AND does NOT loop back to LoRa
    radio.onRadioTextReceived('RM-LoRa-East', 'RM1|remote99|1|Scout-2|34.05,-118.24|Need water', true);
    expect(router.getStats().loraToPhone).toBe(1);
    expect(router.getStats().phoneToLora).toBe(1);
    expect(
      phoneB.getSnapshot().messages.some((m) => m.content.includes('[LoRa · Scout-2] Need water'))
    ).toBe(true);

    // 4. Inbound SOS from Phone-B automatically bridges onto LoRa
    phoneB.sendSos('SOS — landslide blocking road', null);
    await Promise.resolve();
    expect(router.getStats().phoneToLora).toBe(2);

    router.stop();
    await radio.stop();
  });

  it('honestly reports unsupported BLE / USB Serial APIs when hardware transport is absent', async () => {
    const bridge = new MeshtasticBridge();
    expect(bridge.isConnected()).toBe(false);
    expect(await bridge.send(createMessage({ senderId: 'A', senderName: 'A', content: 'hi' }))).toBe(
      false
    );

    const bleOk = await bridge.connectBle();
    expect(bleOk).toBe(false);
    expect(bridge.isConnected()).toBe(false);
    expect(bridge.getSnapshot().mode).toBe('disconnected');
    expect(bridge.getSnapshot().lastError).toBeTruthy();

    const serialOk = await bridge.connectSerial();
    expect(serialOk).toBe(false);
    expect(bridge.isConnected()).toBe(false);
  });
});
