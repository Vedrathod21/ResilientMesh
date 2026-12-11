# ResilientMesh — Field Trial Checklist (Priority 1 Hardened)

See [`docs/FIELD_TRIAL_PLAN.md`](./FIELD_TRIAL_PLAN.md) for the full 2-phone and 3-phone scripts, pass/fail thresholds, and lab-vs-field acceptance criteria.

## Pre-trial
- [ ] Build signed release APK (for Android device trial) OR open 3 browser tabs (`Phone-A`, `Phone-B`, `Phone-C`) for lab protocol verification
- [ ] At least 3 Android devices, >= 80% charged; record starting battery `%`
- [ ] Enable **Airplane Mode**, then turn ON **Bluetooth + Wi-Fi** (no router) + **Location**
- [ ] Toggle **Field-Test Diagnostics → Show hop / type / TTL overlay** ON for trial visibility
- [ ] Optional: 1–2 Meshtastic nodes (correct regional frequency firmware)

## Phase 1–2 checks (2-Phone Topology `A ↔ B`)
- [ ] Discovery finds peers within target window (`<= 15 s` field / `<= 3 s` lab)
- [ ] 4-digit auth token matches visually on both devices before **Trust & Accept**
- [ ] Trust & Accept persists across app kill / tab reload and auto-accepts reconnect
- [ ] **Untrust** revokes auto-accept and restores confirmation modal

## Phase 3 checks (Multi-Hop & Edge Cases)
- [ ] Three-device linear chain `A — B — C` (physical RF separation or Lab Link Filter blocking `A ↔ C`)
- [ ] Broadcast from `A` arrives on `C` with `hop = 1`
- [ ] Directed message `A → C` transits `B` without displaying in `B`'s chat feed
- [ ] Duplicate storm (`5x` identical ID) displays once and increments `DEDUP` by `4`
- [ ] Mid-send disconnect does not crash; `TX-ERR` logs cleanly if transport fails
- [ ] Store-and-forward: queue while `C` offline (`>= 1` SOS + TEXT), deliver on reconnect
- [ ] Queue overflow stress: SOS remains preserved when `MAX_STORE` (100) overflows

## Phase 4 checks (SOS & Permission Resilience)
- [ ] SOS shows gold/red treatment on receivers with `maxHops = 8` and `ttl ~ 30m`
- [ ] Location attached when GPS fix exists (`LOC` and `SOS`)
- [ ] Denying Location permission shows clear warning in `LOC` / `SOS` modal and **never blocks SOS broadcast**

## Phase 5 checks (if radio available)
- [ ] Phone pairs to Meshtastic node (official app or ResilientMesh BLE once implemented)
- [ ] SOS bridged to LoRa heard on second radio / second phone via radio
- [ ] Simulator mode exercised if no hardware

## Metrics to record (use Diagnostics "Copy JSON Report")
- [ ] Message delivery success rate (2-phone `>= 95%`, 3-phone chain `>= 85%`)
- [ ] Latency (direct `< 5 s` field, 2-hop `< 12 s` field)
- [ ] Max hop observed (`hopCount`)
- [ ] Battery `%` drop over 60 minutes of continuous discovery
- [ ] Distance / obstacle notes + failure reproduction steps

## Safety
- Do not rely on this MVP as sole life-safety comms in a real emergency until audited and field-proven.
