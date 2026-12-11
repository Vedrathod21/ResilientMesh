# ResilientMesh — Field Trial Checklist (Phase 6)

## Pre-trial
- [ ] Build signed release APK from Phase 5/6 source
- [ ] At least 3 Android devices, fully charged
- [ ] Optional: 1–2 Meshtastic nodes (correct region firmware)
- [ ] Written incident script (who sends SOS, where receivers stand)
- [ ] Note local radio regulations if using LoRa

## Phase 1–2 checks
- [ ] Data/Wi-Fi internet off on all phones
- [ ] Discovery finds peers within ~10–30 m
- [ ] Trust & Accept persists after app kill
- [ ] Untrust stops auto-accept

## Phase 3 checks
- [ ] Three-device chain A–B–C: A message appears on C with hop ≥ 1
- [ ] Duplicate send does not double-display
- [ ] Store-and-forward: queue while C offline, deliver on reconnect

## Phase 4 checks
- [ ] SOS shows gold treatment on receivers
- [ ] Location attached when GPS fix exists
- [ ] LOC button shares coordinates

## Phase 5 checks (if radio available)
- [ ] Phone pairs to Meshtastic node (official app or ResilientMesh BLE once implemented)
- [ ] SOS bridged to LoRa heard on second radio / second phone via radio
- [ ] Simulator mode exercised if no hardware

## Metrics to record
- Message delivery success rate
- Approx latency (stopwatch)
- Max hop observed
- Battery % drop per hour of continuous discovery
- Distance / obstacles notes
- Failures and steps to reproduce

## Safety
- Do not rely on this MVP as sole life-safety comms in a real emergency until audited and field-proven.
