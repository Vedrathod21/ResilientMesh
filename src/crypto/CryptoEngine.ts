import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { KeyValueStorage } from '../data/PeerStore';
import type { Message } from '../models/Message';

const IDENTITY_KEY_PREFIX = 'resilientmesh_identity_v1';
const ENVELOPE_VERSION = 0x01;
const PUB_KEY_LEN = 32;
const NONCE_LEN = 24;
const MIN_CIPHERTEXT_LEN = 16; // Poly1305 tag
const HKDF_INFO = new TextEncoder().encode('ResilientMesh-E2E-v1');

export const E2E_CONTENT_PREFIX = '[RM-E2E:v1]';

/**
 * Phase 6 + Priority 3 — Application-level end-to-end encryption interface.
 *
 * Transport encryption (Nearby Connections / Web BroadcastChannel) only protects
 * point-to-point hops. This layer protects message content end-to-end across
 * multi-hop phone relays and store-and-forward queues.
 */
export interface CryptoEngine {
  /** Device public identity (32-byte X25519 key, exportable for QR/pairing exchange). */
  publicIdentity(): Uint8Array;

  /** Base64-encoded public identity for wire headers & QR display. */
  publicIdentityBase64(): string;

  /** 12-digit numeric fingerprint of a public identity (defaults to local key). */
  fingerprint(publicKey?: Uint8Array): string;

  /**
   * Encrypts plaintext for recipientPublicKey with optional authenticated AAD.
   * Returns envelope bytes (version || senderPub || nonce || ciphertext+tag) or null on failure.
   */
  encrypt(
    plaintext: Uint8Array,
    recipientPublicKey: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array | null;

  /**
   * Decrypts envelope from senderPublicKey with optional authenticated AAD.
   * Returns plaintext bytes or null if authentication/sender verification fails.
   */
  decrypt(
    ciphertext: Uint8Array,
    senderPublicKey: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array | null;

  /** True if engine provides real cryptographic protection (false for Noop). */
  isEnabled(): boolean;
}

/** Passthrough fallback — leaves content unencrypted (transport security only). */
export class NoopCryptoEngine implements CryptoEngine {
  publicIdentity(): Uint8Array {
    return new Uint8Array(0);
  }

  publicIdentityBase64(): string {
    return '';
  }

  fingerprint(): string {
    return '';
  }

  encrypt(plaintext: Uint8Array): Uint8Array {
    return plaintext;
  }

  decrypt(ciphertext: Uint8Array): Uint8Array {
    return ciphertext;
  }

  isEnabled(): boolean {
    return false;
  }
}

interface StoredIdentityRecord {
  secretKeyB64: string;
  publicKeyB64: string;
  createdAt: number;
}

/**
 * Priority 3 — Audited X25519 ECDH + HKDF-SHA256 + XChaCha20-Poly1305 AEAD engine.
 *
 * Envelope binary layout:
 *   [0]       version (0x01)
 *   [1..32]   sender X25519 public key (32 bytes)
 *   [33..56]  random 24-byte nonce (used as XChaCha20 nonce + HKDF per-message salt)
 *   [57..]    XChaCha20-Poly1305 ciphertext + 16-byte auth tag
 */
export class X25519CryptoEngine implements CryptoEngine {
  private readonly secretKey: Uint8Array;
  private readonly publicKey: Uint8Array;

  constructor(scope = 'default', storage?: KeyValueStorage) {
    const resolvedStorage = resolveStorage(storage);
    const keyName = `${IDENTITY_KEY_PREFIX}:${scope.trim() || 'default'}`;
    const loaded = loadOrCreateKeypair(keyName, resolvedStorage);
    this.secretKey = loaded.secretKey;
    this.publicKey = loaded.publicKey;
  }

  publicIdentity(): Uint8Array {
    return new Uint8Array(this.publicKey);
  }

  publicIdentityBase64(): string {
    return bytesToBase64(this.publicKey);
  }

  fingerprint(publicKey: Uint8Array = this.publicKey): string {
    return computeKeyFingerprint(publicKey);
  }

  encrypt(
    plaintext: Uint8Array,
    recipientPublicKey: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array | null {
    try {
      if (recipientPublicKey.length !== PUB_KEY_LEN) {
        return null;
      }
      const shared = x25519.getSharedSecret(this.secretKey, recipientPublicKey);
      const nonce = randomBytes(NONCE_LEN);
      const key = hkdf(sha256, shared, nonce, HKDF_INFO, 32);
      const sealed = xchacha20poly1305(key, nonce, aad).encrypt(plaintext);

      const out = new Uint8Array(1 + PUB_KEY_LEN + NONCE_LEN + sealed.length);
      out[0] = ENVELOPE_VERSION;
      out.set(this.publicKey, 1);
      out.set(nonce, 1 + PUB_KEY_LEN);
      out.set(sealed, 1 + PUB_KEY_LEN + NONCE_LEN);
      return out;
    } catch {
      return null;
    }
  }

  decrypt(
    envelope: Uint8Array,
    senderPublicKey: Uint8Array,
    aad?: Uint8Array
  ): Uint8Array | null {
    try {
      if (senderPublicKey.length !== PUB_KEY_LEN) {
        return null;
      }
      if (envelope.length < 1 + PUB_KEY_LEN + NONCE_LEN + MIN_CIPHERTEXT_LEN) {
        return null;
      }
      if (envelope[0] !== ENVELOPE_VERSION) {
        return null;
      }

      const embeddedSenderPub = envelope.subarray(1, 1 + PUB_KEY_LEN);
      if (!constantTimeEqual(embeddedSenderPub, senderPublicKey)) {
        return null;
      }

      const nonce = envelope.subarray(1 + PUB_KEY_LEN, 1 + PUB_KEY_LEN + NONCE_LEN);
      const sealed = envelope.subarray(1 + PUB_KEY_LEN + NONCE_LEN);

      const shared = x25519.getSharedSecret(this.secretKey, senderPublicKey);
      const key = hkdf(sha256, shared, nonce, HKDF_INFO, 32);
      return xchacha20poly1305(key, nonce, aad).decrypt(sealed);
    } catch {
      return null;
    }
  }

  isEnabled(): boolean {
    return true;
  }
}

function resolveStorage(storage?: KeyValueStorage): KeyValueStorage | null {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

function loadOrCreateKeypair(
  storageKey: string,
  storage: KeyValueStorage | null
): { secretKey: Uint8Array; publicKey: Uint8Array } {
  if (storage) {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredIdentityRecord>;
        if (typeof parsed.secretKeyB64 === 'string' && typeof parsed.publicKeyB64 === 'string') {
          const sk = base64ToBytes(parsed.secretKeyB64);
          const pk = base64ToBytes(parsed.publicKeyB64);
          if (sk && pk && sk.length === PUB_KEY_LEN && pk.length === PUB_KEY_LEN) {
            return { secretKey: sk, publicKey: pk };
          }
        }
      }
    } catch {
      // Regenerate if stored record is corrupt
    }
  }

  const generated = x25519.keygen();
  if (storage) {
    try {
      const record: StoredIdentityRecord = {
        secretKeyB64: bytesToBase64(generated.secretKey),
        publicKeyB64: bytesToBase64(generated.publicKey),
        createdAt: Date.now(),
      };
      storage.setItem(storageKey, JSON.stringify(record));
    } catch {
      // Keep ephemeral identity if storage quota is full
    }
  }
  return generated;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const binary = atob(b64.trim());
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function computeKeyFingerprint(publicKey: Uint8Array): string {
  if (publicKey.length === 0) return '';
  const digest = sha256(publicKey);
  return format12Digits(digest);
}

/**
 * Symmetric 12-digit pairwise safety number so both peers see identical digits
 * regardless of who initiated the connection.
 */
export function computePairwiseSafetyCode(pubA: Uint8Array, pubB: Uint8Array): string {
  if (pubA.length !== PUB_KEY_LEN || pubB.length !== PUB_KEY_LEN) return '';
  const aFirst = compareBytes(pubA, pubB) <= 0;
  const combined = new Uint8Array(PUB_KEY_LEN * 2);
  combined.set(aFirst ? pubA : pubB, 0);
  combined.set(aFirst ? pubB : pubA, PUB_KEY_LEN);
  const digest = sha256(combined);
  return format12Digits(digest);
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function format12Digits(digest: Uint8Array): string {
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    const idx = g * 4;
    const val =
      ((digest[idx] << 24) |
        (digest[idx + 1] << 16) |
        (digest[idx + 2] << 8) |
        digest[idx + 3]) >>>
      0;
    groups.push(String(val % 10000).padStart(4, '0'));
  }
  return groups.join('-');
}

export function encodeE2EContent(envelope: Uint8Array): string {
  return `${E2E_CONTENT_PREFIX}${bytesToBase64(envelope)}`;
}

export function isE2EContent(content: string): boolean {
  return content.startsWith(E2E_CONTENT_PREFIX);
}

export function decodeE2EContent(content: string): Uint8Array | null {
  if (!isE2EContent(content)) return null;
  return base64ToBytes(content.slice(E2E_CONTENT_PREFIX.length));
}

/**
 * Policy A AAD: binds routing/emergency envelope metadata (except mutable hopCount)
 * so intermediate relays cannot silently alter sender, recipient, emergency flag, or timestamp.
 */
export function buildMessageAad(
  msg: Pick<Message, 'id' | 'senderName' | 'targetName' | 'type' | 'isEmergency' | 'timestamp'>
): Uint8Array {
  const canonical = [
    msg.id,
    msg.senderName,
    msg.targetName,
    msg.type,
    msg.isEmergency ? '1' : '0',
    String(msg.timestamp),
  ].join('|');
  return new TextEncoder().encode(canonical);
}
