import { describe, expect, it } from 'vitest';
import {
  canForwardMessage,
  createMessage,
  isMessageExpired,
  isValidMessage,
  maxHopsForType,
  messageFromPayloadBytes,
  messageToPayloadBytes,
  MessageType,
  MESSAGE_CONSTANTS,
  nextHopMessage,
} from '../models/Message';

describe('Message protocol serialization & validation', () => {
  it('round-trips a 13-field SOS message with coordinates and pipes in content', () => {
    const original = createMessage({
      id: 'sos-1234',
      senderId: 'Phone-A',
      senderName: 'Phone-A',
      content: 'SOS | bridge out | sector=3',
      type: MessageType.SOS,
      hopCount: 2,
      isEmergency: true,
      ttlMs: MESSAGE_CONSTANTS.EMERGENCY_TTL_MS,
      targetName: '',
      latitude: 37.7749,
      longitude: -122.4194,
      accuracyMeters: 12.5,
    });

    const bytes = messageToPayloadBytes(original);
    const decoded = messageFromPayloadBytes(bytes);

    expect(decoded).not.toBeNull();
    expect(decoded?.id).toBe('sos-1234');
    expect(decoded?.type).toBe(MessageType.SOS);
    expect(decoded?.hopCount).toBe(2);
    expect(decoded?.isEmergency).toBe(true);
    expect(decoded?.latitude).toBeCloseTo(37.7749, 4);
    expect(decoded?.longitude).toBeCloseTo(-122.4194, 4);
    expect(decoded?.accuracyMeters).toBeCloseTo(12.5, 2);
    expect(decoded?.content).toBe('SOS | bridge out | sector=3');
  });

  it('rejects malformed payload bytes and invalid message fields', () => {
    const badBytes = new TextEncoder().encode('only|three|fields');
    expect(messageFromPayloadBytes(badBytes)).toBeNull();

    const negativeHop = createMessage({
      id: 'bad-hop',
      senderId: 'A',
      senderName: 'A',
      content: 'hello',
      hopCount: -1,
    });
    expect(isValidMessage(negativeHop)).toBe(false);
  });

  it('enforces distinct hop budgets and TTL for standard vs emergency messages', () => {
    const normal = createMessage({
      senderId: 'A',
      senderName: 'A',
      content: 'check-in',
      hopCount: MESSAGE_CONSTANTS.MAX_HOPS - 1,
    });
    const sos = createMessage({
      senderId: 'A',
      senderName: 'A',
      content: 'SOS',
      type: MessageType.SOS,
      isEmergency: true,
      ttlMs: MESSAGE_CONSTANTS.EMERGENCY_TTL_MS,
      hopCount: MESSAGE_CONSTANTS.MAX_HOPS,
    });

    expect(maxHopsForType(normal)).toBe(5);
    expect(maxHopsForType(sos)).toBe(8);
    expect(canForwardMessage(normal)).toBe(true);
    expect(canForwardMessage(nextHopMessage(normal))).toBe(false);
    expect(canForwardMessage(sos)).toBe(true);

    const expiredNow = normal.timestamp + normal.ttlMs + 1;
    expect(isMessageExpired(normal, expiredNow)).toBe(true);
    expect(canForwardMessage(normal, maxHopsForType(normal), expiredNow)).toBe(false);
  });
});
