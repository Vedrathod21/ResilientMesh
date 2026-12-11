# ResilientMesh — Practical 2-Phone & 3-Phone Field Trial Plan (Priority 1)

**Organization:** Cloud Dynasty × ResilientMesh Advanced Master R&D  
**Goal:** Produce conclusive, repeatable evidence of offline communication reliability across 2-device and 3-device topologies, while distinguishing **Implemented**, **Unit-Tested**, **Simulator-Only**, and **Field-Verified** behavior.

> **Important Scope Note:** This repository currently hosts the **React + TypeScript + Vite web client** (`src/`) and architecture/field docs (`docs/`). Native Android Kotlin (`Nearby Connections 19.x`, `P2P_CLUSTER`) execution requires the Android APK build referenced in the baseline; browser tabs validate protocol/state-machine logic over `BroadcastChannel`, whereas physical Android phones validate RF discovery, Bluetooth/Wi-Fi Direct handoff, GPS cold-start, and battery drain.

---

## 1. Pre-Trial Setup & Controls

### Physical Android Trial Kit (Recommended 3 Devices)
- **Devices:** 3 Android phones (Android 8.0+ / minSdk 26), labeled **Phone-A**, **Phone-B**, **Phone-C** with physical tape.
- **Battery:** Charged to >= 80%; record starting `%` and screen-brightness setting on each phone.
- **Network Isolation (Critical):**
  1. Enable **Airplane Mode** on all phones.
  2. Manually re-enable **Wi-Fi** and **Bluetooth** ONLY (do **not** connect to any Wi-Fi router/SSID).
  3. Enable **Location** (required by Android BLE/Nearby scanning + GPS fixes).
- **Logging:** Open Field-Test Diagnostics (or Android logcat filter `ResilientMesh`) and start a stopwatch / timer.

### Browser Lab Pre-Check (Same-Day Protocol Smoke Test)
1. Open 3 tabs at the app URL.
2. In **Field-Test Diagnostics** on each tab, set **Tab Node Alias** to `Phone-A`, `Phone-B`, and `Phone-C`, and toggle **Show hop / type / TTL overlay on messages** ON.
3. Reload Tab B once to confirm tab identity persists across reload.

---

## 2. Two-Phone Field Test Script (`Phone-A ↔ Phone-B`)

| Step | Action | Expected Result | Pass/Fail Metric |
|---|---|---|---|
| **2.1 Discovery (Offline)** | Place `Phone-A` and `Phone-B` 5 m apart (airplane mode + BT/Wi-Fi on, no router). Start discovery on both. | Both phones list each other in Peers within discovery window. | **Pass:** Peer appears in `<= 15 s` (Lab: `<= 3 s`). |
| **2.2 Auth Token & Trust Pairing** | Initiate connection from `Phone-A` → `Phone-B`. Compare 4-digit auth token visually. Tap **Trust & Accept** on `Phone-B`. | Both show `Connected`, star/trusted badge appears, `1 trusted` in status. | **Pass:** Tokens match; connection reaches `Connected` in `<= 10 s`. |
| **2.3 Trust Persistence Across App Kill** | Force-stop/kill app on `Phone-B` (or reload Tab B). Relaunch and start discovery. | `Phone-B` auto-accepts `Phone-A` without modal prompt (`autoAcceptTrusted = true`). | **Pass:** Auto-reconnect completes in `<= 15 s` with `0` manual prompts. |
| **2.4 Untrust Revocation** | Tap **Untrust** for `Phone-A` on `Phone-B`, disconnect, then reconnect. | Connection modal appears again; `Phone-A` is no longer starred. | **Pass:** Prompt reappears 100% of the time. |
| **2.5 Direct Delivery & Latency** | Send 10 numbered text messages (`Test-01` .. `Test-10`) from `Phone-A` to `Phone-B` at 2 s intervals. | All 10 arrive in order with `hop = 0`. | **Pass:** `>= 95%` delivery (`>= 9/10` or `10/10`); median latency `< 5 s` field (`< 2 s` lab). |
| **2.6 Mid-Send Disconnect** | Trigger send on `Phone-A` while tapping **Disconnect** (or walking out of range / toggling BT off on `Phone-B`). | App does not crash; failed write is logged (`TX-ERR`), and directed messages queue instead of vanishing. | **Pass:** Zero crashes; message retained in Store-and-Forward queue when directed. |
| **2.7 Store-and-Forward Reconnect Flush** | Disconnect `Phone-B`. Send 3 directed messages (`Target: Phone-B`) from `Phone-A`, including 1 `SOS` and 2 `TEXT`. Wait 20 s, then reconnect `Phone-B`. | `Phone-A` shows `3 queued`. On reconnect, all 3 flush to `Phone-B` with `hop = 1`, queue returns to `0`. | **Pass:** 100% of unexpired queued messages delivered within `<= 5 s` of reconnect. |
| **2.8 Permission Denial & SOS Resilience** | Deny Location permission on `Phone-A`. Tap **LOC**, then tap **SOS → Send SOS**. | **LOC** displays clear permission-denied guidance (no crash). **SOS** still broadcasts immediately without coordinates (`SOS` treatment + higher hop/TTL). | **Pass:** SOS **never** fails closed when GPS is denied or timed out. |
| **2.9 Walk-Away Range Check (20 m / 50 m / Obstacles)** | Walk `Phone-B` away from `Phone-A` in open air, then behind 1–2 concrete walls, sending 5 pings per distance band. | Record RSSI/drop-off behavior and reconnect behavior when returning in range. | Record actual observed max reliable range (do not assume fixed meters). |
| **2.10 Process-Death Queue & Dedup Survival** | Disconnect `Phone-B`. Queue 1 directed `TEXT` + 1 directed `SOS` on `Phone-A`. Force-kill/reload `Phone-A`, wait 10 s, relaunch `Phone-A` (verify `2 queued` restored in header/diagnostics), then reconnect `Phone-B`. | Queued messages & message history restore on boot and flush once to `Phone-B` (`0` duplicates on subsequent reload). | **Pass:** 100% of unexpired queued messages survive kill/reload and flush cleanly without double-send. |
| **2.11 Power-Saver Duty Cycle & SOS Boost** | Switch `Phone-A` to **Power-Saver (30s)**, verify `HB` heartbeat rate drops over 60 s and profile persists across reload; then trigger **SOS Emergency**. | `Phone-A` enters `SOS Boost Active` (elevating temporarily to `Aggressive 3s`) and immediately broadcasts `SOS` without losing connection. | **Pass:** `SOS` triggers immediate boost (`sosBoostsTriggered >= 1`) and returns to `Power-Saver` after the 3-minute boost window. |

---

## 3. Three-Phone Field Test Script (`Phone-A ↔ Phone-B ↔ Phone-C` Linear Chain)

### Topology Rule
`Phone-A` and `Phone-C` must **NOT** have a direct link. Only `Phone-B` bridges them.
- **Physical Field Setup:** Place `Phone-B` at `0 m`, `Phone-A` ~30–60 m East (or behind a corner/building), and `Phone-C` ~30–60 m West until direct `A ↔ C` discovery stops, while `A ↔ B` and `B ↔ C` remain connected.
- **Browser Lab Equivalent:** On `Phone-A`, open **Field-Test Diagnostics → 3-Node Chain Link Filter** and click **Block: Phone-C**. On `Phone-C`, click **Block: Phone-A**.

| Step | Action | Expected Result | Pass/Fail Metric |
|---|---|---|---|
| **3.1 Chain Verification** | Check PeerBar on all 3 devices. | `A` connected to `B` only; `B` connected to `A` and `C`; `C` connected to `B` only. | **Pass:** `A` has `0` direct connection to `C`. |
| **3.2 Multi-Hop Broadcast (`A → B → C`)** | Send 10 broadcast messages from `Phone-A`. | `Phone-B` receives with `hop = 0` and forwards (`FWD` increments). `Phone-C` receives with `hop = 1`. | **Pass:** `>= 85%` delivery to `C` (`>= 9/10` in lab); `hopCount === 1` on `C`; field latency `< 12 s` (lab `< 5 s`). |
| **3.3 Directed Relay Privacy (`Target: Phone-C`)** | On `Phone-A`, set recipient dropdown to `Phone-C` and send `"Supplies at North Gate"`. | `Phone-B` relays packet (`FWD` increments, `RX` transit logged in diagnostics) **without** displaying it in `B`'s chat feed; `Phone-C` displays it with `hop = 1`. | **Pass:** `C` receives with `hop = 1`; `B` chat feed does not display `C`-directed content. |
| **3.4 Duplicate Storm Suppression** | On `Phone-B` (or via **Test 5x Duplicate Storm** in diagnostics), inject 5 copies of the same packet ID. | Chat feed shows **1** message; `DEDUP` counter increments by `4`. | **Pass:** `0` duplicate renders; `duplicatesSuppressed = N - 1`. |
| **3.5 SOS Priority Across Chain** | From `Phone-A`, send **SOS** (with GPS fix if available). | `Phone-C` renders SOS in gold/red treatment with `hop = 1`, `emg:1`, `maxHops:8`, `ttl:~30m`. | **Pass:** `C` displays SOS within `< 12 s` field (`< 5 s` lab) with `maxHops = 8`. |
| **3.6 Queue Overflow Priority (Lab / Stress)** | Disconnect `Phone-C` from `Phone-B`. Queue 1 `SOS` followed by 105 `TEXT` messages targeting `Phone-C` (exceeding `MAX_STORE = 100`). Reconnect `Phone-C`. | `OVFLW` counter increments (`6`); oldest `TEXT` messages are evicted while `SOS` is preserved and delivered on reconnect. | **Pass:** `SOS` survives queue overflow 100% of the time. |

---

## 4. Pass / Fail Metrics & Battery Drain Notes

| Metric | Lab / Browser Target | Physical Field Target (2-Phone) | Physical Field Target (3-Phone Chain) |
|---|---|---|---|
| **Delivery Rate** | 100% | >= 95% (within RF range) | >= 85% (2-hop chain) |
| **Median Latency** | `< 1 s` (direct), `< 2 s` (2-hop) | `< 5 s` | `< 12 s` |
| **Hop Accounting** | Exact (`0` direct, `1` via relay) | `hop = 0` | `hop = 1` on `C` |
| **Duplicate Render Rate** | 0% | 0% | 0% |
| **Reconnect Flush Time** | `< 1 s` | `< 5 s` | `< 10 s` |
| **Battery Drain (Android)** | N/A | Measure `%/hr` over 60 min continuous `P2P_CLUSTER` discovery (screen off vs screen on). Flag if `> 12%/hr` screen-off as needing power-saver duty cycling (Priority 4). | Same; relay node `B` expected slightly higher due to dual links. |

---

## 5. "Works in Lab" vs. "Works in Field" Acceptance Criteria

| Dimension | Works in Lab (Browser / Unit Tests) | Works in Field (Physical Android Devices) |
|---|---|---|
| **Transport** | `BroadcastChannel` / `InMemoryMeshBus` | Google Nearby Connections (`P2P_CLUSTER`: BLE + Wi-Fi Direct / Hotspot) with cellular/internet OFF |
| **Topology Isolation** | `setPeerBlocked()` software filter | Physical distance / terrain / wall attenuation breaking `A ↔ C` RF link |
| **Identity & Trust** | `sessionStorage` tab alias + `localStorage` `PeerStore` | `SharedPreferences` / Room `PeerStore` surviving Android force-stop & reboot |
| **Location** | Browser Geolocation API (often IP/Wi-Fi assisted) | Hardware GNSS/GPS cold-start outdoors with Airplane Mode ON |
| **Power & Background** | Tab active in desktop/mobile browser | Android Doze / screen-off / OEM background kills over 60+ min |
| **Acceptance Gate** | All Vitest suites pass + 3-tab manual walkthrough passes | 2-phone AND 3-phone physical checklists signed off outdoors with recorded metrics JSON/log |

---

## 6. Current Verification Status Matrix (Honest Accounting)

- **Implemented & Unit-Tested (Web TypeScript):** `Message` 13-field payload codec, hop/TTL enforcement, `MeshConnectionManager` bounded dedup (`MAX_SEEN_IDS = 1000`), emergency-preserving store-and-forward overflow (`MAX_STORE = 100`), mid-send failure accounting, stale-peer pruning, 3-node link filter, `LocationHelper` permission error differentiation, `FieldDiagnosticsPanel` + message debug overlay.
- **Simulator-Only:** Single-tab `Simulate Nearby Peer`, `Simulate Multi-Hop Relay Message`, `Test 5x Duplicate Storm`, and `MeshtasticBridge` simulated radio (`RM-LoRa-Node1`).
- **Not Yet Field-Verified in This Workspace:** Physical Android Nearby Connections `P2P_CLUSTER` RF range, GNSS cold-start under Airplane Mode, 60-minute Android battery `%/hr` drain, and real Meshtastic BLE GATT hardware pairing.
