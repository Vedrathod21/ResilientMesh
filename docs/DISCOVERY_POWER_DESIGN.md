# ResilientMesh — Battery-Aware Discovery Profiles & Disaster UX Design (Priority 4)

**Organization:** Cloud Dynasty × ResilientMesh Advanced Master R&D  
**Goal:** Extend battery life during multi-hour power outages without sacrificing emergency SOS reachability, while reducing user cognitive load under disaster stress.

---

## 1. Discovery Profiles

| Profile | Heartbeat Interval | Active Window | Effective Duty Cycle | Stale Peer Timeout | Intended Use |
|---|---:|---:|---:|---:|---|
| **Emergency / Aggressive** (`aggressive`) | `3 s` | Continuous (`3 s`) | `100%` | `15 s` | Active rescue, search sweeps, or wall-power relay nodes (`Phone-B`). |
| **Balanced** (`balanced`) | `10 s` | `5 s` burst / `5 s` pause | `50%` | `35 s` | Normal disaster team check-ins over several hours. |
| **Power-Saver** (`power-saver`) | `30 s` | `5 s` burst / `25 s` sleep | `~17%` | `90 s` | Extended blackout standby while keeping connected sockets alive. |

### SOS Emergency Auto-Boost Rule
- If a user triggers **SOS** while the node is in `balanced` or `power-saver` (or even `stopped`), `MeshConnectionManager.sendSos()`:
  1. Automatically ensures discovery is started if stopped.
  2. Immediately emits a fresh `ADVERTISE` + `DISCOVER` burst so nearby responders pick up the node without waiting up to 30 s.
  3. Elevates the active cadence to **Emergency / Aggressive (`3 s`)** for `3 minutes` (`sos-boost` phase), then automatically returns to the user's selected battery profile (`balanced` or `power-saver`).
- Users can also tap **Scan Now** in `Balanced` / `Power-Saver` to run an immediate discovery burst without leaving their battery-saving profile.

---

## 2. Android `P2P_CLUSTER` Mapping (Designed)

In this web workspace, `DiscoveryProfile` governs `BroadcastChannel` heartbeat/discovery timer cadence, active-window duty state, stale-peer timeouts, and `heartbeatsEmitted` metrics. On the native **Android Kotlin** shipping app (`Nearby Connections 19.x`, `P2P_CLUSTER`):

- **Aggressive (`100%`):** Keep `ForegroundService` (`PARTIAL_WAKE_LOCK` optional for active rescue) with continuous `startAdvertising` + `startDiscovery`.
- **Balanced (`50%`):** Alternate `5 s` discovery/advertising bursts with `5 s` radio scan pauses while preserving open `endpointId` sockets.
- **Power-Saver (`~17%`):** Schedule `5 s` discovery bursts every `30 s` via exact/inexact alarm (`AlarmManager` / `WorkManager` expedited work) and widen peer heartbeat expiry to `90 s` so connected links do not flap during quiet intervals.

> **Honest Hardware Note:** Real battery savings (`%/hr` under Android Doze, BLE advertising, and Wi-Fi Direct negotiation) **cannot** be measured in a desktop or mobile web browser. Physical 3-phone 60-minute battery burn trials are required before claiming Android battery targets.

---

## 3. Disaster UX Principles Applied

1. **Offline-First Defaults:** App starts directly in offline mesh discovery (`aggressive` default) with zero login gates or internet assumptions.
2. **High-Contrast SOS Path (Fail-Open):** Prominent header **SOS** button opens a fast confirmation dialog with 1-tap situation presets (*Need help*, *Medical emergency*, *Trapped / rescue needed*, *Water / food critical*). GPS denial or timeout never blocks SOS delivery.
3. **One-Tap Responder Actions:** Inbound SOS messages stand out with a red left accent border and provide a direct **Acknowledge** button targeting the sender (`Copy — help en route`) alongside quick status check-in buttons (`I'm safe`, `Need water`, `Power out`) above the composer.
4. **Zero-Clutter Profile Control:** Users see a single compact 3-mode profile selector (`Aggressive` · `Balanced` · `Power-Saver`) and an unmistakable **SOS Boost** notice whenever an emergency temporarily overrides Power-Saver.
