# ResilientMesh ↔ Meshtastic Integration Guide (Phase 5)

## Goal
Allow a smartphone running ResilientMesh to attach a LoRa radio (Heltec, RAK, T-Beam, etc. on Meshtastic firmware) so that:
- SOS and selected messages from the phone mesh are forwarded onto the long-range LoRa mesh
- Messages arriving from LoRa can be injected back into the local phone mesh

## Official protocol (summary)
Source: https://meshtastic.org/docs/development/device/client-api/

1. Discover BLE peripheral advertising Meshtastic service UUID  
   `6ba1b218-15a8-461f-9fa8-5dcae273eafd`
2. Connect, negotiate MTU ≥ 512
3. Write `ToRadio` with want_config / startConfig
4. Read `FromRadio` until NodeDB + endConfig received
5. Listen on `FromNum` notifications for new packets
6. Send text: build MeshPacket protobuf → write `ToRadio`
7. Receive text: parse FromRadio MeshPacket → extract decoded text

Characteristics (documented):
- ToRadio: `f75c76d2-129e-4dad-a1dd-786612987c9d`
- FromRadio: `2c55e69e-4993-11ed-b878-0242ac120002`
- FromNum: `ed9da18c-a800-4f66-a670-aa7547e34453`

## Recommended libraries
| Need | Option |
|------|--------|
| Protobuf models | `org.meshtastic:protobufs` (Maven) or generate from meshtastic/protobufs |
| BLE multiplatform | Kable (used by official Meshtastic-Android) |
| USB serial | usb-serial-for-android |
| Emerging KMP SDK | meshtastic/meshtastic-sdk |

## ResilientMesh code map
| Class | Role |
|-------|------|
| `MeshTransport` | Common interface for phone + radio paths |
| `MeshtasticBridge` | Stub + simulator + UUID constants + checklist |
| `BridgeRouter` | Policy: SOS phone→radio, radio→phone inject |
| `HardwareNode` | Radio metadata model |

## Enabling real hardware
1. Add protobuf dependency and generate or import MeshPacket / ToRadio / FromRadio
2. Implement BLE scan + GATT in `MeshtasticBridge.start()` / `send()`
3. Call `BridgeRouter.bridgeSosToRadio()` from MainActivity after `sendSos()`
4. Field-test with two phones + one Meshtastic node (and optionally a second node out of Bluetooth range)

## Regulatory note
LoRa frequency plans are regional (EU868, US915, IN865, etc.). Users and distributors must select the correct Meshtastic region preset and comply with local duty-cycle / power rules.

## License awareness
Meshtastic firmware and official app are GPL-3.0. If linking tightly with their protobufs/app code, review license obligations for your distribution model. ResilientMesh MVP stubs remain separate.
