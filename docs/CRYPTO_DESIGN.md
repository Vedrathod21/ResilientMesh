# ResilientMesh — End-to-End Encryption Design (Phase 6)

## Current state
- Google Nearby Connections provides **transport encryption** between two directly connected phones.
- Multi-hop intermediate devices and future LoRa bridges can see plaintext application payloads today.
- Application-level E2E is **designed but not enabled** (`NoopCryptoEngine`).

## Goals
1. Content confidentiality across multi-hop phone mesh and radio bridge.
2. Authentication of sender device identity.
3. Forward secrecy for session traffic where practical.
4. Emergency usability: SOS type visible to relays without necessarily exposing body.

## Proposed scheme (engineering recommendation)
| Layer | Choice | Notes |
|-------|--------|-------|
| Identity | Ed25519 or X25519 keypair | Generated once, Android Keystore if available |
| Trust bootstrap | QR / numeric compare on first pair (extends Phase 2 trust dialog) | Exchange public keys when user taps Trust & Accept |
| Session | Noise_IK or simplified ECDH + KDF | Derive message keys |
| AEAD | XChaCha20-Poly1305 or AES-256-GCM | Per-message random nonce |
| Framing | `version \| senderPub \| nonce \| ciphertext` inside existing payload `content` field or a new binary envelope |

## SOS policy options
- **A (simple):** Encrypt body; leave `type=SOS` and hop fields plaintext so relays prioritise.
- **B (strict):** Encrypt everything; only trusted endpoints decrypt (harder for opportunistic multi-hop help).

Recommendation for disaster mesh: **Option A**.

## Libraries to evaluate
- Google Tink (Android-friendly, audited primitives)
- libsodium / Lazysodium Android
- Signal Protocol (heavier; strong if 1:1 sessions dominate)

## Explicit non-goals for first E2E milestone
- Group ratchet with hundreds of nodes
- Anonymous routing
- Post-quantum (can revisit)

## Implementation status
- `CryptoEngine` interface + `NoopCryptoEngine` in codebase
- Not hooked into `MeshConnectionManager.send*` yet — intentional until a concrete library and threat model are locked
