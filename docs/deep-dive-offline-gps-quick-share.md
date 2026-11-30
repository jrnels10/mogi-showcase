# Case Study: Offline-First GPS Telemetry & Quick Share Lifecycle

## 1. The Problem

Off-road motorcycle and backcountry trail riding exposes mobile location apps to worst-case distributed systems conditions:

- **Intermittent and asymmetrical connectivity:** Riders drop into canyons with zero signal, momentarily regain high-latency 1-bar connections where HTTP requests hang indefinitely, or reconnect minutes later with queued requests settling out of order.
- **OS background execution constraints:** Phones stay locked in pockets or mounted on handlebars. Background location callbacks can fire after the JS runtime restarts or while native location shutdown is still pending.
- **Abrupt lifecycle transitions:** Riders tap **Stop Sharing** while offline (sometimes before a single GPS fix is recorded), force-quit the app immediately after stopping, or rapidly toggle `Stop → Start` and `Start → Stop` while network calls are still in flight.

In MOGI, this surfaced as a real P0 defect: tapping **Stop Sharing** during an active Quick Share session could hang indefinitely with a spinner while live sharing remained active. Investigation uncovered a compound failure:

1. **Reentrant async mutex self-deadlock:** The local telemetry persistence engine auto-initialized lazily inside a serialized mutex, but its internal initialization path attempted to re-acquire the same mutex on cold start—permanently deadlocking the first `stopSession()` call after hydration.
2. **Blocking teardown on Stop:** Stopping waited sequentially on network RPCs, historical track uploads, and native location shutdown before updating visible UI state.
3. **Silent offline stop loss & missing stop gates:** Offline stop requests failed without durable queuing for 0-ping sessions, and in-flight foreground/background GPS callbacks lacked synchronous and persisted cutoffs.

---

## 2. Engineering Requirements vs. Verified Guarantees

A key lesson from fixing this subsystem was separating **desired product guarantees** from **what has actually been verified** at each test layer.

| Area | Product / Engineering Requirement | Current Verification Status |
|---|---|---|
| **Immediate Local Stop** | Tapping Stop updates UI synchronously and halts new local GPS recording and live transmissions without waiting on network or native cleanup. | Verified via unit tests with hanging native/RPC mocks; native physical-device observation tracked open. |
| **Offline Stop Durability (0+ Pings)** | An offline Stop queues one deduplicated durable stop notification—even with 0 GPS fixes—and survives app termination/relaunch without rehydrating the stopped session. | Verified via injected-storage unit tests (relaunch & storage-failure simulations); physical-device kill/relaunch tracked open. |
| **Latest Device Intent Wins** | The device is the source of truth. If a rider taps Stop offline and taps Start again before the queued Stop delivers, the newer Start wins and supersedes the undelivered Stop. | Verified via unit tests + live local PostgreSQL sequential and two-connection concurrency tests. |
| **Stale In-Flight Isolation** | A delayed old Stop request, late historical batch, or late finalized-upload response from stint `T1` must never delete live presence, overwrite coordinates, erase recovery snapshots, or stop the persistence engine for a newer stint `T2`. | Verified via unit tests (deferred storage/transport/RPC promises) + live local PostgreSQL assertions; end-to-end native device run tracked open. |
| **Shared Team Session Isolation** | When Rider A stops in a shared team session, only Rider A's live marker and stint end; Rider B remains active, and Rider A can rejoin as a new stint while the session is active. | Verified via unit tests and live local PostgreSQL assertions; multi-device native test tracked open. |

---

## 3. Architectural Approach

Rather than building a heavyweight sync framework, MOGI models live sharing and historical telemetry as **separate, bounded pipelines** coordinated by monotonic local lifecycle tokens and per-stint identifiers:

```mermaid
flowchart TD
    Action["User Action: Start / Stop"]
    Token["Monotonic Lifecycle Tokens\n(Store Token + Background Serializer Token)"]
    UI["Immediate Local State Cutoff\n(UI Inactive Synchronously)"]
    StopGate["Fail-Closed Stop Gates\n(In-Memory Set + Persisted Active/Stopped Markers)"]
    StopQ["Dedicated Durable Stop Queue\n(Serialized, Fail-Closed, Deduplicated by Session+Rider)"]
    Spool["Write-Ahead Telemetry Spool\n(Per-Entry Stint Tagging)"]
    Upload["Peek-Upload-Ack Service\n(Stint-Scoped Finalize Handling)"]
    Server["Transactional Server Lifecycle\n(Per-Session+Rider Advisory Lock + Write Gate)"]

    Action --> Token
    Action --> UI
    Action --> StopGate
    Action -->|"Remote Stop Intent"| StopQ
    StopQ -->|"Bounded Timeout Retries\n(Immediate + Startup + NetInfo)"| Server
    Spool -->|"Historical Batches (Original Stint ID)"| Upload
    Upload --> Server
```

### Core Structural Decisions
- **Dedicated durable stop queue separate from track history:** Historical telemetry requires ≥ 2 GPS points to form a track; a rider who starts and immediately stops indoors has 0 GPS fixes. Decoupling pending stop notifications into their own serialized, fail-closed queue ensures 0-ping offline stops are never dropped and never blocked behind large historical uploads.
- **Persist-before-clear crash ordering:** On remote Stop, the durable pending-stop entry is persisted strictly *before* clearing the active recovery snapshot. If local storage fails, the active snapshot is retained rather than erased, and the UI remains stopped while surfacing a non-blocking retry indicator.
- **Fail-closed background gating:** Background location tasks check both in-memory state and persisted active/stopped markers before accepting any fix. Even if the JS runtime restarts *and* server acknowledgment has already removed the pending-stop queue entry, a persisted stopped marker (or missing active marker, or storage read error) fails closed and drops the fix.
- **Per-stint identity end-to-end:** Each explicit Start generates a fresh client stint UUID. Every spooled telemetry entry records its originating stint UUID, every stop notification carries its stint UUID and stop timestamp, and every recovery checkpoint stores its stint UUID.

---

## 4. Engineering Tradeoffs

| Decision | Tradeoff Accepted | Why It Was Chosen |
|---|---|---|
| **Synchronous local Stop before server ACK** | Server retains the rider's last-known marker (with its original GPS timestamp) while the device is offline until Stop arrives or session duration expires. | A hanging network request must never trap a rider in a spinner or keep recording GPS after they asked to stop. |
| **Latest-device-intent-wins (supersede undelivered Stop on new Start)** | An undelivered offline Stop is discarded locally if the rider explicitly starts again on the same team session. | Blocking a rider from re-enabling sharing just to flush an obsolete Stop violates user intent and hurts field usability. |
| **Serialized narrow locks over a global coordinator** | Separate lightweight promise queues protect the telemetry spool, pending-stop queue, snapshot checkpoint, and background context rather than a single global state machine. | Keeps failure domains isolated (e.g., slow native background shutdown cannot block immediate server stop dispatch) and avoids unnecessary architectural complexity. |
| **Server-side transaction advisory lock on `(session, rider)`** | Serializes concurrent Start/Finalize/Leave RPCs for the same rider on the same session for milliseconds during commit. | Eliminates subtle PostgreSQL `READ COMMITTED` snapshot races without altering table schemas or holding broad table locks across different riders. |

---

## 5. Race Conditions & Failure Scenarios (Verified in Source)

### Scenario A — Cold-Start Mutex Self-Deadlock & Hanging RPCs
Calling `initialize()` from inside an already-locked mutex method deadlocked `stopSession()` forever. Extracting an unlocked internal initialization routine resolved the deadlock, and wrapping every Stop delivery RPC and native teardown call in bounded timeouts guarantees retry locks always release for subsequent reconnects.

### Scenario B — Rapid `Stop → Start` and `Start → Stop` Mid-Flight

```mermaid
sequenceDiagram
    participant U as Rider
    participant S as Quick Share Store
    participant BG as Background Context Serializer
    participant P as Snapshot & Telemetry Persistence

    U->>S: Start(T1) [token=1]
    S->>P: await persistSnapshot(T1)
    U->>S: Stop() while starting=true [token=2]
    S->>BG: Mark stopped [bgToken=2]
    S-->>U: Immediate idle UI (starting=false)
    P-->>S: persistSnapshot(T1) resolves
    S->>S: Re-check token (1 != 2) -> Abort!
    S->>P: Conditional rollback (T1 only)
    Note over S,P: Uploader never starts; isActive never set true
```

Every `await` boundary during startup (session join, background setup, snapshot write, persistence startup) re-checks the monotonic lifecycle token. Final activation (`uploader.start()` + `isActive: true`) executes synchronously after the last `await` with zero intervening yields. If a newer `Start(T2)` has already taken over (`Start1 → Stop1 → Start2`), `Start1`'s abort skips destructive rollback so `T2` is never disturbed.

### Scenario C — Offline `Stop(T1) → Same-Session Start(T2) → Reconnect`

```mermaid
sequenceDiagram
    participant Spool as Local Spool (Shared Session)
    participant Up as Upload Service
    participant Eng as Persistence Engine (Mutex)
    participant DB as Server Lifecycle

    Note over Spool: Contains unsent T1 points + new T2 points
    Up->>Eng: peekBatch()
    Eng-->>Up: Batch 1 tagged strictly with T1 (never mixed with T2)
    Up->>DB: Upload Batch 1 (T1)
    Note over DB: T1 is finalizing -> saves history, skips live marker update
    alt Delayed finalized response for in-flight T1 after T2 starts
        DB-->>Up: finalized=true (for T1)
        Up->>Eng: acknowledgeBatch(T1, sessionKey)
        Up->>Eng: stopSession(match: T1) [atomic inside mutex]
        Eng-->>Up: null (active manifest is T2 != T1)
        Note over Eng: T2 stays active and continues uploading!
    end
```

Two subtle bugs caught during code review shaped this flow:
1. **Spool stint mixing:** Because spools are keyed by `(sessionType, sessionId)`, restarting `T2` on the same shared team session originally caused `peekBatch()` to relabel retained `T1` points with `T2`'s manifest ID. Grouping batches strictly by contiguous matching `(trackingSessionId, userId)` preserves original stint attribution.
2. **Stale finalized-upload shutdown:** Checking the active manifest *before* `await uploadBatch()` allowed a delayed `finalized: true` response for `T1` to stop a newly started `T2`. Evaluating the stint match atomically inside the persistence engine's mutex on `stopSession(match)` closed the race.

Similarly, post-ACK recovery checkpoint cleanup is serialized inside the snapshot queue and scoped to `(sessionId, userId, trackingSessionId)` so a delayed `T1` Stop acknowledgment can never erase `T2`'s recovery snapshot across an async read/write boundary.

### Scenario D — Concurrent `Start(T2)` vs. Delayed In-Flight `Stop(T1)` on PostgreSQL

```mermaid
sequenceDiagram
    participant C1 as Connection 1: Start(T2)
    participant Lock as PG Advisory Xact Lock (session, rider)
    participant DB as PostgreSQL (READ COMMITTED)
    participant C2 as Connection 2: Delayed Leave(T1)

    C1->>Lock: Acquire advisory_xact_lock
    C1->>DB: Mark T1 finalizing, insert active T2 (stint 2), update live marker
    C2->>Lock: Attempt advisory_xact_lock (BLOCKS before SELECT snapshot)
    C1->>DB: COMMIT (releases lock)
    Lock-->>C2: Lock acquired
    C2->>DB: Fresh SELECT latest stint -> sees active T2 (T2 != T1)
    C2-->>C2: Return superseded=true (no-op; T2 marker & session preserved)
```

Before adding the stable per-`(session, rider)` transaction advisory lock, row-level `FOR UPDATE` locking on the latest stint row suffered a classic `READ COMMITTED` visibility edge case: if `Leave(T1)` waited on `T1`'s row lock while `Start(T2)` marked `T1` finalizing and inserted `T2`, `Leave(T1)` woke up seeing `T1` as `finalizing` without restarting its `ORDER BY stint DESC LIMIT 1` scan—skipping the superseded guard and deleting `T2`'s live marker. Acquiring the advisory lock *before* taking the `SELECT` snapshot eliminated the race.

---

## 6. Validation & Remaining Gaps

### What Was Verified
- **Automated mobile unit & regression suites (`651` passing tests on `main`, `0` TypeScript errors):** Including `67` focused persistence/upload/stop tests independently verified with injected/deferred storage and transport doubles covering cold-start mutex safety, 0-ping offline stop queuing, storage-write failure retention, relaunch rehydration blocking, permanently hanging RPC timeouts, fail-closed background gating, rapid `Stop → Start` and `Start → Stop` activation races, per-stint spool separation, deferred finalized-upload responses, and serialized snapshot ACK cleanup.
- **Live local PostgreSQL verification:**
  - 7 sequential SQL scenarios executed in a rolled-back transaction (trigger-seeded placeholder stint adoption without phantom stints, delayed `Stop(T1)` returning `superseded: true`, late historical `T1`/`T2` batches saving history without touching live presence, 2-rider shared session isolation and rejoin).
  - Dedicated two-connection concurrency regression script holding Connection 1's `Start(T2)` transaction open, verifying Connection 2's `Leave(T1)` genuinely blocks on the advisory lock via `pg_locks`, committing Connection 1, and asserting `superseded: true` with `T2` and its live marker intact.

### What Still Requires Validation
- **Physical-device & simulator native integration (Open QA Ticket):** Automated unit tests stub native storage/location modules and do not exercise real iOS/Android OS background suspension, real cellular dead-zone transitions, or native process kill/relaunch recovery end-to-end.
- **Automated Maestro E2E suites:** The Maestro E2E foundation is merged on `main`, while full Quick Share, live GPS, and event regression flows remain tracked as open QA issues.

---

## 7. Lessons Learned

1. **Treat "Stop" as its own durable domain event.** Piggybacking cancellation onto a historical track-upload queue breaks down immediately on 0-ping offline stops and couples urgent privacy/presence cutoffs to large background uploads.
2. **Never trust a pre-`await` check across asynchronous lifecycle transitions.** Every `await` in Start, Stop, upload-finalize, and checkpoint cleanup is an interleaving point; state transitions must either re-check monotonic tokens or execute conditionally inside the owning lock/mutex.
3. **Sequential SQL tests do not prove concurrency safety under `READ COMMITTED`.** Row-level `FOR UPDATE` on a changing "latest row" does not discover newly inserted rows; only a real two-connection test that holds a transaction open forces the lock/snapshot interleaving.
4. **Separate unit-test confidence from native-runtime claims.** Fast Node tests catch state-machine and concurrency bugs rapidly, but being explicit about the remaining native-device verification boundary produces better software and more credible engineering documentation.
