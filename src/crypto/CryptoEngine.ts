/**
 * Phase 6 — application-level end-to-end encryption design surface.
 *
 * Nearby Connections / Web transport encrypts point-to-point transport.
 * This layer is designed for content secrecy so intermediate phone or LoRa hops
 * cannot read payloads.
 */
export interface CryptoEngine {
  /** Device public identity (exportable for QR trust exchange). */
  publicIdentity(): Uint8Array;

  /** Encrypt for a peer's public identity. Returns ciphertext or null on failure. */
  encrypt(plaintext: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array | null;

  /** Decrypt from a peer. Returns plaintext or null. */
  decrypt(ciphertext: Uint8Array, senderPublicKey: Uint8Array): Uint8Array | null;

  /** True if engine is more than a passthrough. */
  isEnabled(): boolean;
}

/** Passthrough — current default until a real library is integrated. */
export class NoopCryptoEngine implements CryptoEngine {
  publicIdentity(): Uint8Array {
    return new Uint8Array(0);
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
