# ResilientMesh MVP — Phases 1–6 (Complete Research Stack)

**Cloud Dynasty × ResilientMesh**  
Communication Infrastructure That Survives When the Internet Dies

## Status
| Phase | Feature | Status |
|-------|---------|--------|
| 1 | Offline local messaging (Nearby Connections) | ✅ Implemented |
| 2 | Device trust + persistent pairing | ✅ Implemented |
| 3 | Multi-hop + store-and-forward + TTL | ✅ Implemented |
| 4 | Emergency intelligence (SOS, location) | ✅ Implemented |
| 5 | Meshtastic/LoRa hardware bridge stubs + sim | ✅ Architecture + simulator |
| 6 | E2E crypto design, iOS notes, OSS packaging, field checklist | ✅ Documentation + interfaces |

## What works on devices today
- Offline phone-to-phone messaging, trust, multi-hop flooding, SOS/location, Cloud Dynasty UI
- Unit tests for message/crypto/hardware models

## What needs hardware / next engineering
- Real Meshtastic BLE/protobuf (guide in `docs/MESHTASTIC_INTEGRATION.md`)
- Application E2E crypto beyond transport (`docs/CRYPTO_DESIGN.md`, `CryptoEngine`)
- iOS Multipeer client (`docs/IOS_FEASIBILITY.md`)

## Quick start
1. Open in Android Studio → Sync → Run on **physical** Android devices  
2. Disable mobile data / internet Wi-Fi  
3. Grant Bluetooth, Nearby, Location permissions  
4. Start Discovery → Trust peers → Chat / SOS / LOC  

## Documentation
| Doc | Purpose |
|-----|---------|
| `docs/MESHTASTIC_INTEGRATION.md` | LoRa / Meshtastic bridge |
| `docs/CRYPTO_DESIGN.md` | E2E encryption plan |
| `docs/IOS_FEASIBILITY.md` | iPhone strategy |
| `docs/FIELD_TRIAL_CHECKLIST.md` | Real-world test plan |
| `docs/OPEN_SOURCE_RELEASE.md` | License & repo hygiene |
| `docs/AI_EMERGENCY_ASSISTANT.md` | Optional offline AI concept |
| `LICENSE` | Apache-2.0 |
| `SECURITY.md` / `CONTRIBUTING.md` | Community norms |

## Disclaimer
This is research / MVP software. Do not rely on it as the sole life-safety communication channel until independent security review and field validation are complete.

---
**CLOUD DYNASTY** — Beyond Boundaries. Beyond Time.  
**RESILIENTMESH** — Communication Without Internet. Connection Without Cell Towers. Coordination Without Central Servers.
