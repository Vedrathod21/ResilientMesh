# ResilientMesh — End-to-End Encryption Design (Phase 6 → Priority 3 Implemented)

**Organization:** Cloud Dynasty × ResilientMesh Advanced Master R&D

## 1. Current Implementation State
- **Implemented & Unit-Tested (Web TypeScript):**
  - `X25519CryptoEngine` (`src/crypto/CryptoEngine.ts`) using audited pure-TypeScript `@noble/curves` (X25519 ECDH), `@noble/hashes` (HKDF-SHA256), and `@noble/ciphers` (XChaCha20-Poly1305 AEAD).
  - **Key Persistence:** Long-term X25519 identity keypairs are generated once per node and stored locally (`resilientmesh_identity_v1:<nodeName>`). On Android, this maps to Android Keystore / Tink `AndroidKeysetManager`.
  - **Trust-Key Binding (`ConnectionRequestModal` + `PeerStore`):** `DISCOVER`, `ADVERTISE`, `CONN_REQUEST`, and `CONN_ACCEPT` exchange base64 X25519 public keys. The Trust dialog displays a 4-digit session auth token, a **12-digit symmetric pairwise safety code** (identical on both phones), and the peer's 12-digit key ID. Clicking **Trust & Accept** pins the peer's public key in `PeerStore`.
  - **Key-Change Impersonation Defense:** If a previously trusted peer reappears with a different public key, `MeshConnectionManager` blocks silent auto-accept, marks `keyMismatch = true`, and surfaces a manual verification warning (`keyChangedWarning`).
  - **Policy A Multi-Hop Encryption (`MeshConnectionManager`):**
    - **Directed messages (`targetName !== ''`)** with a known recipient public key are encrypted end-to-end (`[RM-E2E:v1]<base64>` inside `Message.content`).
    - **Envelope Layout:** `version (1B = 0x01) || senderPub (32B) || nonce (24B) || xchacha20poly1305(ciphertext + 16B tag)`.
    - **Authenticated Associated Data (AAD):** `id | senderName | targetName | type | isEmergency | timestamp` is bound into Poly1305 AAD so intermediate relays cannot tamper with emergency flags or routing targets, while `type=SOS`, `isEmergency`, `ttlMs`, and `hopCount` remain readable to relays for priority forwarding.
    - **Broadcast messages (`targetName === ''`):** Intentionally remain transport-level (`encryptionStatus: 'transport'`) so un-paired opportunistic responders can read emergency SOS broadcasts (per Policy A). Messages display `E2E`, `AUTH FAIL`, or transport-only status honestly in the UI.
- **Designed (Android Kotlin Target):**
  - Equivalent Android implementation using **Google Tink** (`HybridEncrypt` / X25519 + ChaCha20-Poly1305 or AES-256-GCM) or **Lazysodium** (`crypto_box`), backed by **Android Keystore** for identity/master keys.

---

## 2. Threat Model & Honest Remaining Gaps

### What Priority 3 Protects Against
- **Passive eavesdropping by intermediate mesh relays:** Relay node `B` forwarding `A → C` sees only `[RM-E2E:v1]...` ciphertext and cannot read directed message bodies.
- **Ciphertext & header tampering across hops:** Modifying ciphertext or altering `senderName`, `targetName`, `type`, `isEmergency`, or `timestamp` fails Poly1305 AEAD verification on `C`.
- **Silent key-substitution impersonation after pairing:** Key pinning in `PeerStore` catches a changed key on reconnect and forces manual re-verification.

### Remaining Gaps (Do Not Claim Complete Security Without Addressing These)
1. **No Forward Secrecy Ratchet Yet:** Current design uses static X25519 identity keys with per-message random 24-byte nonce + HKDF salt. Compromise of a device's long-term private key allows decryption of previously captured directed ciphertexts. (Future evolution: X3DH / Double Ratchet or periodic ephemeral key rotation.)
2. **Sender/Receiver Metadata & Broadcast Plaintext:** Routing headers (`senderName`, `targetName`, `type`, `timestamp`) and broadcast messages (`targetName === ''`) are visible to relays by Policy A design.
3. **LocalStorage Key & History Storage (Web):** On Web, `localStorage` is readable by same-origin scripts and not hardware-backed (unlike Android Keystore TEE/StrongBox).
4. **Trust-On-First-Use (TOFU) Without Safety-Code Check:** If a user taps **Trust & Accept** without visually/verbally comparing the 12-digit Pairwise Safety Code (or 4-digit auth token), an active MitM during *initial* pairing could swap keys.
5. **Untrusted / Unpaired Multi-Hop Endpoints:** If `A` and `C` have never exchanged keys directly (nor via out-of-band QR) before `A → B → C` separation, directed messages fall back to transport-only unless pre-paired.
