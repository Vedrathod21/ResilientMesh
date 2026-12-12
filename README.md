# 🚀 ResilientMesh

> **Cloud Dynasty × ResilientMesh** — Communication Infrastructure That Survives When the Internet Dies

---

## 📌 What is this project?

**ResilientMesh** is an offline-first peer-to-peer mesh communication and emergency coordination web application built with React, TypeScript, and Vite. It helps developers, researchers, and field teams simulate, test, and operate resilient local messaging, device trust pairing, multi-hop store-and-forward routing, SOS emergency broadcasts, GPS location sharing, and Meshtastic/LoRa hardware bridging without relying on central servers or internet connectivity.

---

## 🎯 Problem Statement

Many users and developers face challenges such as:

- Complete loss of cellular towers, Wi-Fi, and internet infrastructure during natural disasters, remote expeditions, or grid outages.
- Lack of accessible, testable interfaces for multi-hop message flooding, TTL expiration, and store-and-forward delivery to temporarily offline peers.
- Difficulty verifying device-to-device trust pairing, emergency SOS priority routing, and LoRa hardware bridge integration before physical field deployment.

---

## ✨ Features

- **Local Peer Discovery & Messaging**: Real-time cross-tab peer discovery and payload exchange over `BroadcastChannel`, plus a single-tab nearby peer simulator.
- **Persistent Device Trust Pairing**: Connection Request auth-token verification (`Trust & Accept`, `Accept Once`, `Reject`, `Untrust`) persisted in `localStorage` via `PeerStore`.
- **Multi-Hop Routing & Store-and-Forward**: Deduplication by message ID, hop budgets (`5` hops standard / `8` hops emergency), TTL expiry (`5m` standard / `30m` emergency), and offline target message queueing that flushes automatically when peers reconnect.
- **Emergency SOS & Location Sharing**: One-tap SOS confirmation broadcast with elevated hop/TTL priority, keyword-triggered emergency detection (`SOS` / `EMERGENCY`), browser Geolocation API integration (`LocationHelper`), and OpenStreetMap handoff links.
- **Meshtastic / LoRa Bridge Simulator**: `MeshTransport` abstraction, `MeshtasticBridge` node simulation with BLE GATT UUIDs and integration checklist, and `BridgeRouter` SOS-to-LoRa forwarding and inbound `[LoRa]` packet injection.
- **Application E2E Crypto Surface**: Extensible `CryptoEngine` interface with `NoopCryptoEngine` baseline ready for X25519/Noise/AEAD upgrades.

---

## 🛠️ Tech Stack

- **Frontend Framework**: React 19, TypeScript 5.7
- **Build & Tooling**: Vite 6, ESLint 9
- **Styling & Icons**: Tailwind CSS v4, Lucide React
- **Browser APIs**: `BroadcastChannel`, `Geolocation API`, `localStorage`, `TextEncoder` / `TextDecoder`

---

## 📥 Installation

```bash
# 1. Clone the repository
git clone https://github.com/Vedrathod21/ResilientMesh.git
cd ResilientMesh

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev
```

Open `http://localhost:3000` in your browser.

---

## 🚀 How to Use

1. **Discover Peers**: Discovery starts automatically. Open a second browser tab at `http://localhost:3000` for live cross-tab discovery, or click **Simulate Nearby Peer** in a single tab.
2. **Pair & Trust**: Review incoming auth tokens in the **Connection Request** dialog and choose **Trust & Accept**, **Accept Once**, or **Reject**.
3. **Send Messages & Store-and-Forward**: Choose **Broadcast (All)** or a specific peer in the composer. Messages sent to an offline peer are queued and flushed automatically upon reconnection.
4. **Broadcast SOS or Location**: Click **SOS** for an emergency high-hop broadcast or **LOC** to share your browser GPS fix with an OpenStreetMap link.
5. **Test LoRa Bridge**: Use the **Meshtastic / LoRa Bridge** panel to connect a simulated radio node (`RM-LoRa-Node1`), bridge SOS alerts, and inject inbound LoRa packets.

---

## 🏗️ Project Architecture

The project follows a modular architecture:

- **Input Layer**: React UI components (`App.tsx`, `PeerBar.tsx`, `MessageList.tsx`, `HardwareBridgePanel.tsx`, `ConnectionRequestModal.tsx`, `SosConfirmModal.tsx`), browser Geolocation (`LocationHelper.ts`), and cross-tab `BroadcastChannel` wire listeners.
- **Processing Layer**: Pipe-delimited binary payload codec (`Message.ts` supporting Phase 1–4 backward-compatible framing), `CryptoEngine.ts` interface, and `MeshtasticBridge.ts` packet translation.
- **Logic Layer**: `MeshConnectionManager.ts` (peer lifecycle, trust auto-accept, deduplication, TTL checks, multi-hop forwarding, and store-and-forward queue) and `BridgeRouter.ts` (phone-mesh ↔ LoRa routing policy).
- **Output Layer**: Persistent trust storage in `localStorage` (`PeerStore.ts`), reactive UI state snapshots, OpenStreetMap coordinate links, and outbound `BroadcastChannel` / simulated LoRa frames.

---

## 💡 Why use this project?

- Works 100% client-side with zero external backend dependencies, making it easy to deploy on static hosts like Vercel or run offline.
- Preserves the complete Phase 1–6 ResilientMesh protocol semantics (wire serialization, hop limits, TTLs, trust store, and hardware bridge architecture) in clean, readable TypeScript.
- Ideal for rapid prototyping, emergency mesh education, UI testing, and open-source contributors extending ResilientMesh.

---

## ❓ Frequently Asked Questions (FAQ)

### What is this project?
ResilientMesh is an offline-first mesh communication web application and protocol workbench designed to keep local messaging, emergency SOS alerts, and hardware radio bridging functional when internet infrastructure fails.

### Is this project free?
Yes. ResilientMesh is completely free and open-source under the Apache-2.0 License.

### How can I install it?
Clone the repository, run `npm install`, and start the app locally with `npm run dev` (requires Node.js 18+ or 22+).

### Can developers contribute?
Yes! Contributions, bug reports, protocol improvements, and documentation updates are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

### Is it suitable for beginners?
Yes. The codebase is organized into clean, well-typed modules (`models/`, `network/`, `hardware/`, `data/`, `components/`) with clear separation of concerns.

For more answers, see [FAQ.md](FAQ.md).

---

## 🤝 Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## 🐛 Issues and Feedback

Found a bug or have a feature idea? Please open an issue using our template in [.github/ISSUE_TEMPLATE/bug_report.md](.github/ISSUE_TEMPLATE/bug_report.md).

---

## 📄 License

Licensed under the **Apache-2.0 License**. See [LICENSE](LICENSE) for full details.

---

## ⭐ Support

If you find ResilientMesh useful, consider starring the repository on GitHub, sharing feedback, or contributing improvements!

---

## 🏷️ GitHub Topics & Keywords

`resilient-mesh` · `offline-messaging` · `mesh-networking` · `p2p-communication` · `emergency-response` · `disaster-communication` · `meshtastic` · `lora` · `store-and-forward` · `multi-hop` · `react` · `typescript` · `vite` · `tailwindcss` · `open-source`
