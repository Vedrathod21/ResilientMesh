# ResilientMesh — React Web Client (Phases 1–6)

**Cloud Dynasty × ResilientMesh**  
Communication Infrastructure That Survives When the Internet Dies

## Overview
ResilientMesh is a React + TypeScript + Vite web rewrite of the Android ResilientMesh MVP, preserving the core mesh networking models, multi-hop protocol, trust persistence, emergency intelligence, and hardware bridge architecture:

| Phase | Feature | Implementation |
|-------|---------|----------------|
| 1 | Local P2P messaging | Cross-tab discovery & messaging via `BroadcastChannel` + local test peer simulator |
| 2 | Device trust + persistent pairing | `PeerStore` (`localStorage`), Connection Request auth-token dialog (`Trust & Accept`, `Accept Once`, `Reject`, `Untrust`) |
| 3 | Multi-hop + store-and-forward + TTL | `Message` hop budget (`MAX_HOPS=5`, `MAX_HOPS_EMERGENCY=8`), TTL expiry, deduplication, offline target queueing & flush on reconnect |
| 4 | Emergency intelligence (SOS, location) | SOS confirmation broadcast with higher hop budget / 30m TTL, browser Geolocation API (`LocationHelper`), OpenStreetMap handoff links |
| 5 | Meshtastic/LoRa hardware bridge | `MeshTransport`, `MeshtasticBridge` simulator + BLE UUIDs + checklist, `BridgeRouter` SOS bridging & inbound `[LoRa]` injection |
| 6 | E2E crypto design surface | `CryptoEngine` interface + `NoopCryptoEngine` (`docs/CRYPTO_DESIGN.md`) |

## Quick Start
```bash
npm install
npm run dev
```
Open two browser tabs at `http://localhost:3000` to test live cross-tab discovery, pairing, and multi-hop messaging, or use the built-in **Simulate Nearby Peer** and **Meshtastic / LoRa Bridge** controls in a single tab.

## Scripts
- `npm run dev` — Start Vite dev server on port 3000 (`0.0.0.0:3000`)
- `npm run build` — TypeScript project build + production Vite bundle
- `npm run lint` — TypeScript check (`tsc --noEmit`) + ESLint

## Disclaimer
This is research / MVP software. Do not rely on it as the sole life-safety communication channel until independent security review and field validation are complete.
