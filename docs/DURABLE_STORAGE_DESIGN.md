# ResilientMesh — Durable Storage Design (Priority 2)

**Organization:** Cloud Dynasty × ResilientMesh Advanced Master R&D  
**Status:** Implemented & Unit-Tested in Web TypeScript (`src/data/MeshStore.ts`, `src/data/PeerStore.ts`); Designed for Android Room parity.

---

## 1. Problem & Requirements
In field trials and real emergencies, devices undergo OS background kills, battery swaps, or browser tab reloads while carrying:
1. **Message feed history** (`messagesList`)
2. **Store-and-Forward pending outbound queue** (`pendingStore` for offline targets)
3. **Deduplication cache** (`seenMessageIds` preventing duplicate floods after restart)
4. **Trusted peers** (`PeerStore`)

Without durable persistence of items (1)–(3), an OS kill drops queued Store-and-Forward SOS/TEXT packets and clears the seen-ID cache.

---

## 2. Portable Schema (Web `LocalStorageMeshStore` ↔ Android `Room`)

### Web Implementation (`src/data/MeshStore.ts`)
- Keyed per node alias: `resilientmesh_durable_v1:<nodeName>` (and `resilientmesh_trusted_peers:<nodeName>` in `PeerStore`) so multiple tabs on the same origin remain isolated like separate physical phones while surviving reloads/restarts.
- `schemaVersion: 1`:
  - `messages: Message[]` (capped at `MAX_MESSAGES = 200`, validated via `isValidMessage`)
  - `pendingQueue: Record<string, Message[]>` (capped at `MAX_STORE = 100` per target, SOS prioritized over routine TEXT)
  - `seenIds: Array<{ id: string; expiresAt: number }>` (capped at `MAX_SEEN_IDS = 1000`, expired entries pruned on load and save)
  - `updatedAt: number`

### Planned Android Room Mapping (Kotlin / minSdk 26)
| Logical Store | Android Room `@Entity` | Primary Key & Indexes | Eviction / Expiry Policy |
|---|---|---|---|
| **Trusted Peers** | `PeerEntity(name, endpointId, publicKeyBytes, lastSeen, isTrusted)` | PK: `name` | Explicit **Untrust** only |
| **Message History** | `MessageEntity(id, senderId, senderName, content, timestamp, type, hopCount, isEmergency, ttlMs, targetName, latitude, longitude, accuracyMeters)` | PK: `id`, Index: `timestamp` | Keep latest 200 (preserve recent SOS on storage pressure) |
| **Store-and-Forward Queue** | `PendingPacketEntity(targetName, messageId, enqueuedAt, expiresAt)` + FK/join to `MessageEntity` | PK: `(targetName, messageId)`, Index: `expiresAt` | Delete on `flushStoreFor()` ACK/write; prune `expiresAt <= now` on wake; evict oldest non-emergency when `count >= 100` |
| **Seen-ID Dedup** | `SeenIdEntity(messageId, expiresAt)` | PK: `messageId`, Index: `expiresAt` | Prune `expiresAt <= now` on wake; FIFO trim at 1000 |

---

## 3. Edge Cases & Recovery Guarantees
1. **Expired Packets on Wake-Up:** `load(now)` discards queued packets whose `ttlMs` elapsed while powered off (`5m` routine `TEXT` expires; `30m` `SOS` survives a 10–25 minute outage and flushes on reconnect).
2. **Duplicate Suppression Across Restart:** `seenIds` stores `expiresAt` timestamps so a peer re-transmitting a packet received before a crash is still deduplicated after reboot.
3. **No Double-Flush After Reconnect:** `flushStoreFor()` removes flushed packets from durable storage immediately on successful `sendRaw()` and retains only failed items if a mid-send disconnect occurs.
4. **Quota & Corrupt Recovery:** Corrupt JSON or schema mismatch resets safely to empty without crashing; `QuotaExceededError` compacts non-emergency history to the most recent 40 entries while preserving `SOS` messages and `pendingQueue`.

---

## 4. Limitations (Honest Scope)
- Web `localStorage` is synchronous (~5 MB browser quota) and unencrypted at rest on the local device; sensitive deployments must pair Priority 2 with **Priority 3 (`CryptoEngine` + Android Keystore / EncryptedFile or SQLCipher)** before handling sensitive operational traffic.
- Android `Room` implementation is **Designed** here (not yet compiled as Kotlin sources in this web-only workspace).
