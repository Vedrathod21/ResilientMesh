# ResilientMesh — iOS Feasibility (Phase 6)

## Goal
Parity for offline messaging on iPhone when possible.

## Platform constraints
| Capability | Android (current) | iOS |
|------------|-------------------|-----|
| Google Nearby Connections | Yes | Limited / not full feature parity |
| Multipeer Connectivity | N/A | Yes (Apple-only, peer-to-peer Wi-Fi/BLE) |
| Background BLE | Restricted but workable | Heavily restricted |
| Wi-Fi Direct equivalent | Yes | No direct equivalent |
| LoRa via BLE to Meshtastic | Yes | Possible (CoreBluetooth) |

## Practical strategy
1. **Shared protocol layer** — keep `Message` framing, trust model, multi-hop rules in a KMP or documented portable core.
2. **iOS transport** — Multipeer Connectivity for phone-to-phone; CoreBluetooth for Meshtastic radio.
3. **Do not expect** transparent Android↔iOS Nearby interop; plan a **common application payload** so a bridge phone or radio can relay across ecosystems.
4. **MVP iOS** — Multipeer chat + trust + SOS + location; multi-hop within iOS peers; radio bridge via BLE.

## Effort estimate (order-of-magnitude)
- Multipeer MVP chat: medium
- Trust + persistence: medium
- Meshtastic BLE: medium–high (protobuf + CoreBluetooth)
- Full multi-hop parity + UI polish: high

## Recommendation
Ship Android production path first; start iOS Multipeer prototype in parallel using the same message schema from Phase 3–4.
