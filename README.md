# ResilientMesh — Emergency Mesh Communication Platform (Phases 1–6 + Priorities 1–5)

**Cloud Dynasty × ResilientMesh Advanced Master R&D**  
*Communication without internet · Connection without cell towers · Coordination without central servers*

---

## 1. Overview & Platform Context

ResilientMesh is an offline-first emergency mesh messaging platform designed for disasters, power blackouts, remote areas, and cellular infrastructure failure.

### Important Codebase Scope (Web TypeScript vs. Android Kotlin)
- **This repository hosts the React + TypeScript + Vite web application (`src/`) and architecture/field documentation (`docs/`).**
- In a browser environment, peer-to-peer mesh transport runs over same-origin **`BroadcastChannel`** (multi-tab lab testing) and an in-memory bus for automated Vitest suites; external radio hardware uses **Web Bluetooth**, **Web Serial**, or the built-in **Simulator**.
- **Native Android Kotlin files (`.kt`) are not present in this repository.** Real offline RF discovery between separate physical phones (Airplane Mode + Bluetooth / Wi-Fi Direct without internet) requires the native Android Kotlin build using **Google Nearby Connections (`P2P_CLUSTER`)**, **Room**, **Google Tink / Android Keystore**, and **Kable**. Every module in `src/` and guide in `docs/` preserves portable wire formats and documents the exact Android target mapping.

---

## 2. Complete Feature Evolution (Phases 1–6 & Priorities 1–5)

### Baseline (Phases 1–6)
| Phase | Capability | Implementation Summary |
|---|---|---|
| **1** | **Local P2P Discovery & Messaging** | `MeshConnectionManager` discovery (`ADVERTISE` / `DISCOVER` / `CONN_REQUEST` / `CONN_ACCEPT`), 4-digit auth token, cross-tab `BroadcastChannel`, single-tab peer simulator |
| **2** | **Device Trust & Persistent Pairing** | Per-node scoped `PeerStore` (`localStorage`), `Trust & Accept` / `Accept Once` / `Reject` / `Untrust`, auto-accept trusted reconnects |
| **3** | **Multi-Hop Flooding, Store & TTL** | Portable 13-field pipe-delimited `Message` codec, `MAX_HOPS = 5` (`MAX_HOPS_EMERGENCY = 8`), `DEFAULT_TTL = 5m` (`EMERGENCY_TTL = 30m`), seen-ID deduplication, offline target queueing & flush on reconnect |
| **4** | **Emergency SOS & Location Sharing** | Dedicated `SOS` broadcast modal, fail-open GPS (`LocationHelper` — never blocks SOS when GPS is denied/unavailable), OpenStreetMap coordinate links |
| **5** | **Hardware Abstraction & Router** | `MeshTransport` interface, `MeshtasticBridge`, and `BridgeRouter` connecting phone mesh ↔ LoRa radio |
| **6** | **Cryptographic Extension Surface** | `CryptoEngine` interface (`NoopCryptoEngine` fallback) + architecture spec |

### Master Evolution Priorities (Priorities 1–5)
| Priority | Focus | What Was Built |
|---|---|---|
| **Priority 1** | **Field-Test Hardening & 2/3-Phone Trial Plan** | Bounded dedup cache (`MAX_SEEN_IDS = 1000`), emergency-preserving queue overflow eviction (`MAX_STORE = 100`), mid-send failure accounting (`midSendFailures`), stale peer heartbeat pruning, **3-Node Chain Link Filter** (`setPeerBlocked`) to force `A — B — C` multi-hop in browser tabs, duplicate-storm simulator (`5x`), per-tab persistent node alias (`DeviceIdentity`), message debug overlay (`hop`, `type`, `emg`, `enc`, `ttl`), `FieldDiagnosticsPanel`, and `docs/FIELD_TRIAL_PLAN.md`. |
| **Priority 2** | **Durable Storage Across Process Death** | `DurableMeshStore` & `LocalStorageMeshStore` (`resilientmesh_durable_v1:<nodeName>`) persisting chat history, pending store-and-forward queues, and seen-ID expiry maps across page reload/crash. Includes wake-up TTL pruning (prunes expired 5m `TEXT` while keeping 30m `SOS`), corrupt JSON recovery, and `QuotaExceededError` compaction (`docs/DURABLE_STORAGE_DESIGN.md`). |
| **Priority 3** | **End-to-End Encryption (`X25519CryptoEngine`)** | Audited pure-TS `@noble/curves` (X25519 ECDH) + `@noble/hashes` (HKDF-SHA256) + `@noble/ciphers` (XChaCha20-Poly1305 AEAD). Persistent per-node identity keys, wire key exchange, **12-digit Pairwise Safety Code** in `ConnectionRequestModal`, key pinning + key-mismatch impersonation blocking, and **Policy A** multi-hop encryption (directed message bodies encrypted as `[RM-E2E:v1]...` with AAD binding `id\|sender\|target\|type\|isEmergency\|timestamp`, keeping `SOS`/`hopCount`/`ttlMs` visible to relays). |
| **Priority 4** | **Battery Discovery Profiles & Disaster UX** | Three selectable discovery modes (`Aggressive 3s / 100%`, `Balanced 10s / 50%`, `Power-Saver 30s / ~17%`) persisted per node, manual **Scan Now** burst, and automatic **SOS Boost** (auto-starts stopped discovery and elevates to `Aggressive 3s` for 3 min on `sendSos()`). Disaster UX includes high-contrast `SOS Emergency` header button, 1-tap SOS situation presets, quick status check-ins, red SOS card accents, and 1-tap **Acknowledge SOS** responder button (`docs/DISCOVERY_POWER_DESIGN.md`). |
| **Priority 5** | **Meshtastic Bridge Prep & Trial Sign-Off** | Zero-dependency binary protobuf wire framing (`MeshtasticCodec`: `ToRadio.want_config_id`, `ToRadio.packet`, `FromRadio`, `0x94 0xC3` serial framing), `<= 233 B` UTF-8 compact `RM1\|` LoRa envelope preserving `shortId`, `isEmergency`, sender, and GPS, Web Bluetooth (`connectBle`) & Web Serial (`connectSerial`) scaffolds with capability probing, `BridgeRouter` anti-loop cache (`MAX_BRIDGED_IDS = 500`) + inbound SOS forwarding, and interactive **Field-Trial Sign-Off** exported in **Copy JSON Report**. |

---

## 3. Honest Verification Matrix

| Component / Claim | Status | Notes |
|---|---|---|
| `Message` codec, hop/TTL rules, queue priority, bounded dedup | **Implemented & Unit-Tested** | Verified via Vitest (`Message.test.ts`, `MeshConnectionManager.test.ts`) |
| Crash/reload hydration, wake-up TTL pruning, corrupt/quota recovery | **Implemented & Unit-Tested** | Verified via Vitest (`DurableStorage.test.ts`) |
| `X25519CryptoEngine`, Policy A E2E relay (`A—B—C`), tamper/AAD/key-mismatch blocks | **Implemented & Unit-Tested** | Verified via Vitest (`CryptoEngine.test.ts`) |
| Discovery profile duty cadence, persistence, `SOS Boost` escalation & expiry | **Implemented & Unit-Tested** | Verified via Vitest fake timers (`DiscoveryProfile.test.ts`) |
| `MeshtasticCodec` protobuf/serial framing, `233 B` cap, `BridgeRouter` anti-loop | **Implemented & Unit-Tested** | Verified via Vitest (`MeshtasticBridge.test.ts`) |
| Single-tab peer, 5x duplicate storm, relay hop, `RM-LoRa-Node1` radio | **Simulator-Only** | Built-in lab triggers for single-tab smoke checks |
| Android `Nearby Connections`, `Room`, `Tink` Keystore, `Kable` BLE | **Designed Only** | Documented in `docs/`; no `.kt` files in this workspace |
| Real 2/3-phone RF range, battery `%/hr` drain, Heltec/RAK BLE/LoRa outdoor test | **Not Field-Verified** | Requires physical Android devices and/or Meshtastic hardware |

---

## 4. Security Threat Model & Known Gaps

Priority 3 provides real cryptographic confidentiality and integrity for **directed messages** between paired devices, **not complete anonymous security**:
1. **No Forward Secrecy Ratchet:** Static X25519 identity keys + per-message 24-byte HKDF salt/nonce mean long-term private key compromise could decrypt captured historical ciphertexts.
2. **Policy A Metadata & Broadcast Plaintext:** By design, `senderName`, `targetName`, `type=SOS`, `isEmergency`, `timestamp`, and all broadcast (`targetName === ''`) message bodies are readable by relays so un-paired responders and relays can prioritize emergency traffic.
3. **Browser `localStorage` Key Storage:** Web identity keys live in `localStorage` (accessible to same-origin scripts; not TEE/StrongBox hardware-backed like Android Keystore).
4. **TOFU Pairing Risk:** Users must visually/verbally verify the **12-digit Pairwise Safety Code** (or 4-digit auth token) on initial pairing to prevent an active MitM.
5. **Unpaired Multi-Hop Fallback:** Directed messages between `A` and `C` that have never exchanged keys fall back to transport-only (`encryptionStatus: 'transport'`).

See [`docs/CRYPTO_DESIGN.md`](./docs/CRYPTO_DESIGN.md) for full details.

---

## 5. Project Structure

```text
src/
├── App.tsx                         # Main workspace UI, power bar, SOS/LOC/check-in flows & report export
├── main.tsx                        # React 19 entry point
├── index.css                       # Tailwind v4 + Cloud Dynasty Celestial Sovereignty theme tokens
├── components/
│   ├── ConnectionRequestModal.tsx  # Pairing dialog: 4-digit token, 12-digit Safety Code, key mismatch alert
│   ├── FieldDiagnosticsPanel.tsx   # Tab alias, metrics grid, A—C link filter, durable store & Trial Sign-Off
│   ├── HardwareBridgePanel.tsx     # Meshtastic Sim/BLE/USB Serial controls, BridgeRouter stats, Node/Crypto state
│   ├── MessageList.tsx             # Chat feed with SOS red accent, E2E/AUTH FAIL badges, OSM links, Ack button
│   ├── PeerBar.tsx                 # Peer discovery/connection/trust controls
│   └── SosConfirmModal.tsx         # 1-tap situation presets, fail-open GPS check & SOS Boost notice
├── crypto/
│   └── CryptoEngine.ts             # X25519CryptoEngine (X25519 + HKDF-SHA256 + XChaCha20-Poly1305) & Noop fallback
├── data/
│   ├── DeviceIdentity.ts           # Per-tab persistent device alias (sessionStorage)
│   ├── LocationHelper.ts           # Browser Geolocation wrapper with permission/timeout/error differentiation
│   ├── MeshStore.ts                # DurableMeshStore & LocalStorageMeshStore (messages, queue, seenIds)
│   └── PeerStore.ts                # Scoped trusted peer + pinned public-key storage
├── hardware/
│   ├── BridgeRouter.ts             # Bidirectional Phone ↔ LoRa router with bounded anti-loop ID cache
│   ├── MeshTransport.ts            # Unified transport interface & HardwareNode types
│   ├── MeshtasticBridge.ts         # Capability probe, Simulator, Web Bluetooth GATT & Web Serial scaffolds
│   └── MeshtasticCodec.ts          # Zero-dep ToRadio/FromRadio protobuf, 0x94 0xC3 serial & 233B RM1 codec
├── models/
│   ├── Message.ts                  # 13-field wire codec, hop/TTL budgets & validation
│   └── Peer.ts                     # Peer model + publicKey / keyFingerprint / keyMismatch flags
├── network/
│   ├── DiscoveryProfile.ts         # Aggressive (3s), Balanced (10s), Power-Saver (30s) specs & persistence
│   └── MeshConnectionManager.ts    # Core mesh state machine, multi-hop relay, E2E, store-and-forward & power modes
└── __tests__/
    ├── CryptoEngine.test.ts        # 4 tests: AEAD round-trip, tamper/AAD/wrong-key rejections, Policy A relay
    ├── DiscoveryProfile.test.ts    # 2 tests: fake-timer duty heartbeat savings, SOS Boost auto-elevation/expiry
    ├── DurableStorage.test.ts      # 4 tests: process-death hydration, wake TTL pruning, dedup survival, quota
    ├── MeshConnectionManager.test.ts # 5 tests: 2-node trust, 3-node relay, dup storm, SOS queue priority, prune
    ├── MeshtasticBridge.test.ts    # 4 tests: protobuf/serial frames, 233B cap, BridgeRouter anti-loop, BLE error
    └── Message.test.ts             # 3 tests: 13-field codec round-trip, hop/TTL bounds, malformed rejection

docs/
├── AI_EMERGENCY_ASSISTANT.md       # Future offline AI triage design notes
├── CRYPTO_DESIGN.md                # E2E crypto spec, Policy A AAD, threat model & gaps
├── DISCOVERY_POWER_DESIGN.md       # Discovery profiles, duty-cycle math & disaster UX rules
├── DURABLE_STORAGE_DESIGN.md       # Crash/reload persistence & Room migration design
├── FIELD_TRIAL_CHECKLIST.md        # Printable pre-trial & pass/fail checklist
├── FIELD_TRIAL_PLAN.md             # Full 2-phone (Steps 2.1–2.11) & 3-phone (Steps 3.1–3.6) protocol
├── IOS_FEASIBILITY.md              # Deferred iOS Multipeer/BLE feasibility notes
├── MESHTASTIC_INTEGRATION.md       # LoRa GATT UUIDs, MTU framing, anti-looping & regulatory notes
└── OPEN_SOURCE_RELEASE.md          # Open-source hygiene & Apache-2.0 release notes
```

---

## 6. Setup & Commands

**Requirements:** Node.js `>= 20` and npm.

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server on http://localhost:3000
npm run dev

# 3. Run all automated Vitest unit & integration tests (22 tests across 6 files)
npm test

# 4. Run TypeScript typecheck & ESLint
npm run lint

# 5. Build production bundle
npm run build
```

---

## 7. Step-by-Step Guide: How to Test Everything (A to Z)

### Part A — Browser Lab Protocol Test (3 Tabs: `Phone-A` — `Phone-B` — `Phone-C`, No Extra Hardware)
1. **Launch 3 Tabs:** Open `http://localhost:3000` (or your hosted HTTPS URL) in **3 browser tabs** within the same browser profile.
2. **Assign Node Aliases:** In each tab, open **Field-Test Diagnostics** → set **Tab Node Alias** to `Phone-A`, `Phone-B`, and `Phone-C` → click **Apply** → enable **Show hop / type / TTL overlay on messages**.
3. **2-Node Pairing, Safety Code & E2E Check (`A ↔ B`):**
   - On `Phone-A`, click **Connect** on `Phone-B`.
   - On `Phone-B`, compare the **4-digit Auth Token** and **12-digit Pairwise Safety Code** in the modal → click **Trust & Accept**.
   - Select `To: Phone-A` on `Phone-B` and send a message → confirm the green **`E2E`** lock badge appears.
4. **Crash / Reload Survival (`Store-and-Forward`):**
   - Disconnect `Phone-B` on `Phone-A`. Send 1 directed text and 1 **SOS Emergency** targeting `Phone-B` (`2 queued`).
   - Reload `Phone-A` (`F5`). Confirm `Restored on boot: ... 2 queued` appears in diagnostics, then reconnect `Phone-B` and confirm queued messages flush cleanly once without duplicates.
5. **3-Node Linear Chain (`A — B — C`):**
   - On `Phone-A`, open **Field-Test Diagnostics → 3-Node Chain Link Filter** → click **Block: Phone-C**.
   - On `Phone-C`, click **Block: Phone-A**.
   - Connect `Phone-A ↔ Phone-B` and `Phone-B ↔ Phone-C` (`Trust & Accept` on both links). Confirm `A` and `C` have no direct link.
   - Send a broadcast from `Phone-A` → `Phone-C` receives it with `1 hop`, and `Phone-B`'s `FWD` counter increases.
   - Send `To: Phone-C` from `Phone-A` → `Phone-C` decrypts **`E2E`** at `1 hop`, while `Phone-B` forwards the ciphertext without showing plaintext in `B`'s chat feed.
6. **Duplicate Storm & Power-Saver SOS Boost:**
   - Click **Test 5x Duplicate Storm** → confirms `1` rendered message and `DEDUP +4`.
   - Select **Power-Saver (30s)** in the top **Power Mode** bar → click **SOS Emergency** → select a preset → **Send SOS Now** → confirm **SOS Boost Active** elevates discovery to `Aggressive (3s)` and delivers the SOS across the chain.

### Part B — Meshtastic / LoRa Hardware Bridge Test
1. Flash 1–2 LoRa boards (e.g., **Heltec V3**, **RAK4631**, **T-Beam**) with **Meshtastic Firmware 2.x** and set your legal regional frequency preset (`US915`, `EU868`, `IN865`, etc.).
2. Open the app in **Desktop Chrome or Edge** over `https://` or `http://localhost:3000`.
3. In **Meshtastic / LoRa Bridge**:
   - Click **USB Serial** (`115200 baud` USB-OTG) or **BLE Radio** (Web Bluetooth GATT) to pair the board — *or click **Connect Sim Radio** if testing without hardware*.
4. Trigger **SOS Emergency** → verify **PHONE→LORA** increments and `Last ToRadio Frame` stays within the LoRa MTU budget (`<= 233 B` payload). If a remote LoRa packet echoes back with the same `RM1|` origin ID, **LOOPS BLK** increments instead of re-flooding.

### Part C — Recording & Exporting Trial Evidence
1. Open **Field-Test Diagnostics → Field-Trial Sign-Off**.
2. Choose the **Environment** (`Browser Lab`, `Physical 2-Phone Trial`, `Physical 3-Phone Chain`, or `Phone + Meshtastic LoRa Hybrid`).
3. Toggle each trial gate (`2.1–2.4` through `5.1`) to `PASS` / `FAIL`, record physical distance (m), walls, battery `%/hr`, and board notes.
4. Click **Copy JSON Report** to export all counters (`TX`, `RX`, `FWD`, `DEDUP`, `E2E`, `HB/BOOST`, `bridgeStats`, and `trialEvidence`).

---

## 8. Safety & License
- **License:** Apache-2.0 (`LICENSE`). See `CONTRIBUTING.md`, `SECURITY.md`, and `docs/OPEN_SOURCE_RELEASE.md`.
- **Safety Disclaimer:** ResilientMesh is research/MVP software. Do **not** rely on this application as your sole life-safety communication channel in a real emergency until independent security audits and physical field trials are completed.
