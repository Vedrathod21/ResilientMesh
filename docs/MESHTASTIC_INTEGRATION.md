# ResilientMesh ↔ Meshtastic Integration Guide (Phase 5 → Priority 5 Hardened)

## Goal
Allow a smartphone running ResilientMesh to attach a LoRa radio (Heltec V3, RAK4631, T-Beam, etc. on Meshtastic firmware 2.x) behind the `MeshTransport` abstraction so that:
- Phone-originated and relayed emergency `SOS` messages are framed within LoRa MTU (`<= 233 B`) and bridged onto the long-range LoRa mesh.
- Messages arriving from LoRa can be unpacked and injected into the local phone mesh **without echo looping** (`BridgeRouter` origin-ID dedup).

---

## Priority 5 Wire Framing & Bridge Architecture (Implemented in Web TypeScript)

| Module | Role | Status |
|---|---|---|
| `src/hardware/MeshTransport.ts` | Common transport interface for phone + radio nodes | Implemented |
| `src/hardware/MeshtasticCodec.ts` | Zero-dependency Meshtastic `ToRadio` / `FromRadio` / `MeshPacket` (`TEXT_MESSAGE_APP`) protobuf binary framer, `0x94 0xC3` USB serial stream framing, and `RM1|` compact LoRa payload codec (`<= 233` UTF-8 bytes preserving `shortId`, `isEmergency`, `sender`, and GPS coords) | Implemented & Unit-Tested |
| `src/hardware/MeshtasticBridge.ts` | `detectHardwareCapabilities()` probe (`navigator.bluetooth` / `navigator.serial`), `connectSimulated()`, `connectBle()` GATT scaffold, and `connectSerial()` 115200-baud scaffold | Implemented & Unit-Tested (Sim + API checks) |
| `src/hardware/BridgeRouter.ts` | Bidirectional Phone ↔ LoRa router with bounded `seenBridgedIds` (`MAX_BRIDGED_IDS = 500`) anti-loop cache and automatic relay of inbound remote phone `SOS` packets when radio is connected | Implemented & Unit-Tested |

### Official Meshtastic GATT & Serial Protocol Summary
Source: https://meshtastic.org/docs/development/device/client-api/
- Service UUID: `6ba1b218-15a8-461f-9fa8-5dcae273eafd`
- `ToRadio`: `f75c76d2-129e-4dad-a1dd-786612987c9d`
- `FromRadio`: `2c55e69e-4993-11ed-b878-0242ac120002`
- `FromNum`: `ed9da18c-a800-4f66-a670-aa7547e34453`
- Handshake: connect → write `ToRadio.want_config_id` → drain `FromRadio` until `config_complete_id` → subscribe to `FromNum` notifications (or wrap packets with `[0x94, 0xC3, lenHi, lenLo, ...bytes]` over 115200-baud USB Serial).

### Android Native Production Libraries (Designed)
| Need | Option |
|---|---|
| Protobuf models | `org.meshtastic:protobufs` (Maven) or generated from `meshtastic/protobufs` |
| BLE multiplatform | `Kable` (used by official Meshtastic-Android) |
| USB serial | `usb-serial-for-android` |

---

## Honest Hardware Verification Boundary
- **Implemented & Unit-Tested (Web TypeScript):** Binary `ToRadio`/`FromRadio` protobuf framing, `0x94 0xC3` serial framing, `233 B` UTF-8 safe `RM1|` compact envelope, `BridgeRouter` loop suppression, and honest unsupported/disconnected failure reporting.
- **Simulated-Only:** `connectSimulated('RM-LoRa-Node1')` virtual node and delayed SOS ACK.
- **Not Yet Field-Verified:** Physical Heltec/RAK/T-Beam BLE GATT MTU-512 pairing, USB-OTG Serial flow, real sub-GHz LoRa RF range, and outdoor 2-phone + 2-LoRa end-to-end trials.

## Regulatory & License Notes
- LoRa frequency plans are regional (`US915`, `EU868`, `IN865`, etc.); users must configure the proper region preset and obey local duty-cycle/EIRP laws.
- Meshtastic firmware and official app are GPL-3.0; keep upstream protobuf/app dependencies cleanly isolated per your distribution license model.
