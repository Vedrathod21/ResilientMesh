package com.clouddynasty.resilientmesh.crypto

/**
 * Phase 6 — application-level end-to-end encryption design surface.
 *
 * Nearby Connections already encrypts the transport. This layer is for
 * *content* secrecy so intermediate phone/LoRa hops cannot read payloads.
 *
 * Recommended production direction (not yet wired into send path):
 * - Identity: long-term Ed25519 (or X25519) device keypair, stored in Android Keystore
 * - Session: X3DH-style or simpler Noise_IK handshake on first trust
 * - Message: XChaCha20-Poly1305 or AES-GCM with per-message nonce
 * - SOS exception: optional "plaintext emergency flag" bit so relays can prioritise
 *   without decrypting body (or encrypt body, leave type=SOS visible)
 *
 * This interface lets the rest of the app depend on a stable API while
 * implementations graduate from Noop → experimental → audited.
 */
interface CryptoEngine {
    /** Device public identity (exportable for QR trust exchange). */
    fun publicIdentity(): ByteArray

    /** Encrypt for a peer's public identity. Returns ciphertext or null on failure. */
    fun encrypt(plaintext: ByteArray, recipientPublicKey: ByteArray): ByteArray?

    /** Decrypt from a peer. Returns plaintext or null. */
    fun decrypt(ciphertext: ByteArray, senderPublicKey: ByteArray): ByteArray?

    /** True if engine is more than a passthrough. */
    fun isEnabled(): Boolean
}

/** Passthrough — current default until a real library is integrated. */
class NoopCryptoEngine : CryptoEngine {
    override fun publicIdentity(): ByteArray = ByteArray(0)
    override fun encrypt(plaintext: ByteArray, recipientPublicKey: ByteArray): ByteArray = plaintext
    override fun decrypt(ciphertext: ByteArray, senderPublicKey: ByteArray): ByteArray = ciphertext
    override fun isEnabled(): Boolean = false
}
