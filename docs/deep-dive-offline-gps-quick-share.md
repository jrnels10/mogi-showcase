# Deep Dive: Offline GPS & Quick Share

## 1. The Problem

When people use live tracking outdoors—across groups, events, or remote areas—their phones deal with the worst possible network conditions:

- **Spotty signal everywhere:** You drop into a canyon with zero bars, hit a ridge with 1 bar where requests hang forever, then reconnect miles later and old requests finish out of order.
- **Locked phones in pockets:** Background GPS keeps running while the screen is off and can even wake up after the OS restarts the app's JavaScript engine.
- **Fast taps in the real world:** Riders hit **Stop Sharing** with no cell signal (sometimes before even 1 GPS point is logged), swipe the app closed right after, or tap Stop and Start back-to-back while earlier network calls are still running.

This showed up in MOGI as a nasty bug: tapping **Stop Sharing** could get stuck on a loading spinner forever while live sharing kept going. Digging into the code turned up three causes stacking on top of each other:

1. **A self-lock bug on cold start:** The local GPS storage engine used a lock to keep reads/writes in order, and tried to auto-initialize itself from inside a locked function—which tried to grab the same lock a second time and froze `stopSession()` forever.
2. **Waiting on slow I/O before updating the screen:** Stop waited on server calls, track uploads, and native GPS shutdown before switching the button out of "active" state.
3. **Dropped offline stops:** If you had no signal and 0 GPS points, the Stop never got saved for later, and background GPS callbacks didn't have a reliable way to know sharing had stopped.

---

## 2. What Should Happen vs. What Is Actually Verified

One thing I tried to be strict about here is separating **what we designed it to do** from **what has actually been proven in tests vs. on real phones**.

| Goal | What Should Happen | How It's Tested Right Now |
|---|---|---|
| **Instant Stop** | Tapping Stop immediately turns sharing off on screen and stops recording/sending new GPS, without waiting on the network. | Tested with unit tests using intentionally stuck network/native promises. Real phone testing still open. |
| **Offline Stop (Even with 0 GPS Points)** | Stopping offline saves one stop request on the phone—even with 0 points—and stays stopped if you kill and reopen the app. | Tested with mock storage simulating crashes, disk errors, and restarts. Real phone kill/relaunch still open. |
| **Latest Tap Wins** | Your phone is the source of truth. If you tap Stop offline and then tap Start again before the Stop sends, Start wins and cancels the old unsent Stop. | Tested with unit tests + live local Postgres tests (including 2 concurrent DB connections). |
| **Old Requests Don't Break New Rides** | A slow old Stop, a late upload from an earlier ride, or an old server reply must never wipe out a brand-new ride's live pin, saved state, or GPS recorder. | Tested with deferred promises in unit tests + live local Postgres tests. Real phone run still open. |
| **Shared Team Rides Stay Separate** | If Rider A stops in a group ride, only Rider A leaves; Rider B stays live, and Rider A can jump back in later. | Tested in unit tests and live local Postgres tests. Multi-phone test still open. |

---

## 3. How the Fix Works

Instead of adding a giant sync framework, live sharing and ride history stay separated into small, simple pieces held together by a Start/Stop counter and a unique ID for each ride attempt:

```mermaid
flowchart TD
    Action["Rider Taps Start or Stop"]
    Token["Simple Start/Stop Counter\n(Blocks Stale Cleanup from Older Taps)"]
    UI["Instant Screen Update\n(Sharing Turns Off Right Away)"]
    StopGate["Background GPS Stop Check\n(In-Memory + Saved On/Off Markers)"]
    StopQ["Saved Pending-Stop Queue\n(1 Entry per Ride, Works with 0 GPS Points)"]
    Spool["Saved Local GPS Queue\n(Each Point Tagged with Its Ride ID)"]
    Upload["Batch Uploader\n(Sends Old & New Rides Separately)"]
    Server["Postgres Session Functions\n(Locks Each Rider's Session During Start/Stop)"]

    Action --> Token
    Action --> UI
    Action --> StopGate
    Action -->|"When Stopping a Live Ride"| StopQ
    StopQ -->|"Retries with Timeouts\n(Right Away, App Open, Reconnect)"| Server
    Spool -->|"Uploads Saved Points Under Original Ride ID"| Upload
    Upload --> Server
```

### Main Design Choices
- **Separate Stop queue from Track History:** A saved ride track needs at least 2 GPS points, but someone who starts and stops indoors has 0 points. Giving Stops their own small saved queue means offline Stops never depend on having GPS points and never get stuck behind big track uploads.
- **Save the Stop *before* clearing the active session:** On Stop, we save the pending Stop to disk first, and only clear the saved active-session checkpoint after that succeeds. If disk storage fails, we keep the checkpoint for recovery, still stop the UI immediately, and show a small retry notice.
- **Background GPS checks saved markers:** Before the background GPS task saves a point, it checks both memory and saved on/off markers on disk. Even if iOS/Android restarts JavaScript—or the server already cleared the pending-stop queue—if the active marker is gone or storage throws an error, it refuses to record.
- **Every Start gets its own unique Ride ID:** Every queued GPS point, pending Stop, and saved checkpoint carries that Ride ID so old and new rides never step on each other.

---

## 4. Tradeoffs

| Choice | Downside Accepted | Why We Made It |
|---|---|---|
| **Turn sharing off locally before the server replies** | While the phone has zero signal, teammates still see the rider's last pin (with its old timestamp) until the Stop gets through or the timer expires. | A hung network call should never trap someone in a spinner or keep recording GPS after they hit Stop. |
| **New Start cancels an unsent offline Stop** | The old unsent Stop is dropped locally if the rider starts sharing again on the same team session. | Forcing someone to wait for an old Stop to deliver before they can start sharing again would feel broken. |
| **Small targeted queues instead of one big coordinator** | Four small serialized queues (GPS queue, Stop queue, checkpoint, background context) instead of one central state machine. | Keeps things simple and stops slow native cleanup from blocking a fast server Stop call. |
| **Per-rider advisory lock in Postgres** | Concurrent Start and Stop calls for the same rider on the same session wait a few milliseconds for each other. | Completely stops a tricky Postgres timing bug without changing tables or blocking other riders. |

---

## 5. Timing Bugs & Races We Found and Fixed

### 1. Cold-Start Lock Freeze & Hanging Calls
Calling `initialize()` from inside a locked function froze `stopSession()` forever. Splitting out an internal unlocked initializer fixed the deadlock, and putting hard timeouts on Stop network calls ensures a stuck request can't block future reconnect retries.

### 2. Tapping Stop While Start Is Still Loading

```mermaid
sequenceDiagram
    participant U as Rider
    participant S as Quick Share Store
    participant BG as Background Context Queue
    participant P as Local Storage & GPS Engine

    U->>S: Tap Start (Ride 1) [counter=1]
    S->>P: Saving snapshot...
    U->>S: Tap Stop before Start finishes [counter=2]
    S->>BG: Mark stopped [bgCounter=2]
    S-->>U: Screen goes idle right away
    P-->>S: Snapshot save finishes
    S->>S: Counter changed (1 != 2) -> Cancel Start!
    S->>P: Clean up Ride 1 only
    Note over S,P: Uploader never starts; sharing never turns back on
```

Every `await` step inside Start re-checks the Start/Stop counter when it wakes up. The final step that flips sharing on happens synchronously with zero `await`s in between. And if a brand-new Start (`Ride 2`) already began after the Stop, the canceled `Ride 1` skips cleanup so it can't wipe out `Ride 2`.

### 3. Stopping Offline, Starting Again, Then Reconnecting

```mermaid
sequenceDiagram
    participant Spool as Local GPS Queue (Same Group Session)
    participant Up as Uploader
    participant Eng as GPS Engine (Locked)
    participant DB as Server

    Note over Spool: Has unsent points from Ride 1 + new points from Ride 2
    Up->>Eng: Grab next batch
    Eng-->>Up: Batch 1 with ONLY Ride 1 points (never mixed with Ride 2)
    Up->>DB: Upload Batch 1 (Ride 1)
    Note over DB: Ride 1 is already closing -> saves track history, skips live map pin
    alt Old Ride 1 reply comes back "finalized" after Ride 2 already started
        DB-->>Up: finalized (for Ride 1)
        Up->>Eng: Remove Ride 1 batch from queue
        Up->>Eng: Stop engine ONLY if active ride is still Ride 1
        Eng-->>Up: Ignored (active ride is Ride 2!)
        Note over Eng: Ride 2 stays active and uploads normally
    end
```

Code review caught two real bugs here:
1. **Mixing old points into a new ride:** Because queued GPS points are stored per group session, restarting on the same session used to label leftover `Ride 1` points with `Ride 2`'s ID. Batching now groups only matching consecutive Ride IDs.
2. **Old server reply shutting down a new ride:** If `Ride 1`'s upload returned "already finalized" after `Ride 2` had already started, the uploader used to shut down the GPS engine blindly—killing `Ride 2`. Now the stop check runs inside the engine's lock and only stops if the active Ride ID still matches.

The same Ride ID check + lock protects checkpoint cleanup when a delayed `Ride 1` Stop finishes, so it can never delete `Ride 2`'s recovery snapshot.

### 4. Concurrent Start & Delayed Stop Hitting Postgres at the Same Time

```mermaid
sequenceDiagram
    participant C1 as Connection 1: Start (Ride 2)
    participant Lock as Postgres Session Lock (session + rider)
    participant DB as Postgres
    participant C2 as Connection 2: Old Stop (Ride 1)

    C1->>Lock: Grab lock
    C1->>DB: Close Ride 1, create active Ride 2, update live pin
    C2->>Lock: Try to grab lock (WAITS here before reading DB)
    C1->>DB: Commit (releases lock)
    Lock-->>C2: Lock acquired
    C2->>DB: Read latest ride -> sees active Ride 2!
    C2-->>C2: Return superseded=true (do nothing; Ride 2 stays live)
```

Before adding this lock, locking only the existing `Ride 1` row wasn't enough in Postgres: if `Stop(Ride 1)` waited on `Ride 1`'s row while `Start(Ride 2)` closed `Ride 1` and inserted a new `Ride 2` row, `Stop(Ride 1)` woke up without seeing the newly inserted `Ride 2` row and deleted `Ride 2`'s live pin. Taking a transaction advisory lock on `(session, rider)` before reading the table fixed it cleanly.

---

## 6. How It Was Tested (and What's Still Left)

### Tested & Passing
- **Mobile unit tests (`651` passing on `main`, `0` TypeScript errors):** Includes `67` focused tests using fake/delayed storage and network calls covering the cold-start lock fix, 0-point offline stops, disk-write failures, kill/relaunch rehydration, stuck RPC timeouts, background stop checks, rapid Start/Stop races, Ride ID batch separation, delayed finalized replies, and checkpoint cleanup.
- **Live local Postgres tests:**
  - 7 sequential database scenarios (adopting trigger-created initial rows cleanly, delayed old Stop returning `superseded: true`, late track uploads saving history without re-adding a live pin, and 2-rider group ride isolation/rejoin).
  - A real **two-connection concurrency test** that holds Connection 1's `Start(Ride 2)` transaction open, confirms Connection 2's `Stop(Ride 1)` is actually waiting on the lock in `pg_locks`, commits Connection 1, and checks that `Ride 2` and its live pin survive untouched.

### Still Needs Testing
- **Real iOS & Android device testing (open QA ticket):** Unit tests mock native storage and GPS; real-world iOS/Android background sleep, actual cell-tower handoffs, and force-closing the app on a physical phone still need end-to-end verification.
- **Automated Maestro E2E runs:** The Maestro setup is merged on `main`, while full automated device test flows are still open QA tickets.

---

## 7. Takeaways

1. **Treat "Stop" as its own saved action.** Don't bury Stop inside a track-upload queue—riders stop with 0 GPS points all the time.
2. **Re-check state after every `await`.** Any async gap during Start, Stop, or cleanup is a chance for another tap to happen.
3. **Test database timing bugs with two real connections.** Running SQL statements one after another won't catch `READ COMMITTED` lock races.
4. **Be honest about what unit tests prove.** Fast unit tests are great for catching logic and timing bugs, but they don't replace testing background GPS on real phones.
