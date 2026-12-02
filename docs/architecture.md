# How MOGI Was Built

A high-level look at the pieces that make up MOGI and how they fit together.

---

## Overview

```mermaid
flowchart TD
    subgraph Mobile["Mobile App (iOS & Android)"]
        UI["Screens & Controls"]
        Map["Mapbox Map\n(2D/3D, Satellite, Contours)"]
        GPS["GPS Tracking\n(Foreground & Background)"]
        Local["Local Storage\n(Saves points offline)"]
    end

    Mesh["Meshtastic LoRa Radios\n(No cell service)"]

    subgraph Backend["Backend"]
        DB["Supabase\n(Postgres, Auth, Realtime)"]
        API["Fastify API + Redis"]
        Stats["Ride Stats Worker"]
    end

    Web["Web Portal\n(Spectators & Organizers)"]

    GPS --> Local
    Local -->|"Uploads when online"| DB
    UI -->|"Live location & check-ins"| DB
    GPS -.-> Mesh
    Mesh -.-> API
    DB -->|"Live updates"| Map
    API --> DB
    DB --> Stats
    DB --> Web
```

---

## Mobile App

- **Expo + React Native + TypeScript** — One codebase for iOS and Android.
- **Zustand** — Small, separate stores for things like map settings, live sessions, and route drawing, so frequent location updates don't slow down the rest of the app.
- **Expo Location & Task Manager** — Tracks location in the foreground and in the background with the screen locked.
- **Local storage** — Location points are saved on the device first, then uploaded in batches when there's a connection.

---

## Telemetry Architecture: From GPS Fix to Saved Ride

MOGI uses separate systems for **live location sharing**, **durable GPS history**, and **post-ride analytics**. A rider's current position is not the same data as their entire historical route.

### System flow

```mermaid
flowchart TD
    GPS["Phone GPS / Expo Location"]
    FG["Foreground capture\n10-second wall-clock sampling"]
    BG["Background task\n1-second moving / 5-second stationary requests"]
    LIVE["Supabase Realtime broadcast"]
    Q["On-device queue\nAsyncStorage + journal"]
    RPC["ingest_telemetry_batch RPC\nIdempotent batch ID"]
    RAW[("telemetry_points\nGPS history batches")]
    SNAP[("current_locations\nLatest position")]
    WEB["MOGI Mobile and Follo\nLive viewers"]
    JOB["ride_processing_jobs\nLifecycle status"]
    WORK["Follo Ride Analytics Worker"]
    STATS[("user_ride_analytics\nPermanent ride metrics")]
    CLEAN["Verified cleanup"]

    GPS --> FG
    GPS --> BG
    FG --> LIVE
    LIVE --> WEB
    FG --> Q
    BG --> Q
    Q -->|"Upload when online"| RPC
    RPC --> RAW
    RPC --> SNAP
    SNAP --> WEB
    JOB --> WORK
    RAW --> WORK
    WORK --> STATS
    STATS -->|"After verification and reconciliation"| CLEAN
    CLEAN -.->|"Delete eligible raw rows"| RAW
```

**Capture cadence and upload cadence are distinct.** Foreground sampling uses a roughly 10-second synchronized timer. Native background GPS requests roughly 1-second updates when moving and 5-second updates when stationary. Actual location delivery varies with device and operating system. The newer durable upload service independently defaults to a 15-second flush interval.

### 1. A GPS point and its tracking session

Each canonical telemetry point is a compact tuple:

```ts
[longitude, latitude, timestampMs, bearing, speed, altitude]
```

Coordinates are in degrees, timestamp in epoch milliseconds, bearing in degrees, speed in m/s, and altitude in meters. Bearing, speed and altitude can be null. The background task applies GPS-quality filtering, and the persistence engine checks active-session identity, coordinate ranges and monotonically increasing timestamps.

A `trackingSessionId` identifies one recording session (or **stint**) for a rider. A rider might stop and restart during the same event: both stints share the `eventId` but must be kept distinguishable. The local session manifest also stores `userId`, `sessionType`, `sessionId`, `stintNumber`, and synchronization/lifecycle state.

### 2. Broadcasting is not saving GPS history

| Data path | How it works | What it provides |
| --- | --- | --- |
| **Realtime broadcast** | Supabase Realtime sends rider location to subscribed clients | Low-latency markers; a message alone is **not a permanent historical record** |
| **Latest-position snapshot** | `current_locations` for events; `free_ride_locations` for Free Ride | Last known rider position for live views and recovery |
| **Raw GPS history** | `telemetry_points` contains batches of timestamped point tuples | Temporary, detailed route data for ride analytics |
| **Off-grid buffer** | Accepted points held in AsyncStorage until uploaded | Helps recover after a cellular outage |
| **Meshtastic HQ fallback** | LoRa packet received at HQ and stored in `telemetry_mesh_observations` | Sparse, separately stored observations; not automatically merged into full-resolution `telemetry_points` |

Follo's current live-marker hook keeps only the **latest 50 points per rider in memory**. It is not a full-track database reader. The legacy `GET /live-telemetry` endpoint serves Redis data or older `telemetry_chunks` / `telemetry.pings` paths; it should **not** be assumed to expose all records from the primary modern `telemetry_points` table.

### 3. Durable local queue: peek → upload → acknowledge

The newer `telemetryPersistence` engine writes accepted fixes into an AsyncStorage-backed spool with a write-ahead journal. Its uploader typically sends batches of up to **100 points**, processes up to **five batches** per flush, and runs around every **15 seconds**, plus on reconnect, app state changes and startup recovery.

```mermaid
sequenceDiagram
    participant GPS as Mobile GPS
    participant Queue as Local spool
    participant DB as Supabase
    GPS->>Queue: Persist accepted observation
    loop Periodic flush / reconnect
        GPS->>Queue: Peek oldest batch
        Queue-->>GPS: Points + batch ID
        GPS->>DB: ingest_telemetry_batch(...)
        alt Success or duplicate already stored
            DB-->>GPS: Acknowledged
            GPS->>Queue: Prune acknowledged entries
        else Network failure
            DB-->>GPS: Error
            Note over Queue: Keep batch for retry
        end
    end
```

The `ingest_telemetry_batch` RPC validates session identity, detects duplicate batch IDs, inserts the array of GPS tuples as **one `telemetry_points` row per batch**, and upserts the latest location. Duplicate-safe batches avoid counting retried transmissions twice. The phone removes queued observations only after a successful response.

### 4. Stopping, finalizing and processing a ride

When a competitor exits a live event, the current screen stops background tracking and invokes `finalizeEventRideSessionToSupabase`. That function reads the remaining legacy foreground/background queues, merges and deduplicates their points, attempts a final direct insert into `telemetry_points`, and calls `finalize_user_ride_session`. Event completion also triggers backend finalization of remaining active rider sessions.

The backend tracks each job in `ride_processing_jobs`, including `active`, `finalizing`, `processing`, `processed`, `cleaned` and `failed` states. Follo's `RideAnalyticsWorker` runs as part of its server telemetry processing cycle (default around five seconds). It gathers the session's `telemetry_points` and compatible legacy batches, sorts observations, calculates ride statistics, and calls `complete_ride_processing_job`.

The resulting `user_ride_analytics` record stores metrics such as distance, elapsed/moving time, speed, elevation, GPS point counts and status summaries. It **does not** store a complete GPS line today.

### 5. Reconciliation and database cleanup

Analytics must be persisted and verified before eligible raw GPS data is removed. Late data can be reconciled within a configured window of up to **24 hours**, but client confirmation of the final upload can permit earlier cleanup. Once cleaned, a full individual route cannot be reconstructed from aggregate ride metrics alone.

| Table | Responsibility |
| --- | --- |
| `ride_processing_jobs` | Session lifecycle, processing, retries, reconciliation and cleanup |
| `telemetry_points` | Temporary raw history; each row contains a point batch |
| `telemetry_chunks` / `telemetry` | Legacy ingestion/read paths used as needed by analytics |
| `current_locations` / `free_ride_locations` | Current position snapshots, not track archives |
| `telemetry_mesh_observations` | Sparse LoRa/HQ observations stored separately |
| `user_ride_analytics` | Persistent ride summary and statistics |

### 6. Failure paths and implementation verification

- **Cellular outage:** Keep accepted GPS observations locally until upload succeeds; Realtime may not work while disconnected. The Meshtastic HQ path is separate and sparser.
- **App restart or duplicate submission:** The newer persistence layer can rehydrate the active manifest; idempotent batch IDs allow upload retries without duplicate rows.
- **Multiple riding stints:** Preserve the original `trackingSessionId` instead of relabeling old points as a new session.
- **Gaps are possible:** GPS-quality filters, storage caps, an unsuccessful final upload, or delayed points after cleanup can leave missing segments.
- **Event-versus-Free-Ride integration gap:** Free Ride explicitly calls `telemetryPersistence.startSession(...)` and `telemetryUploadService.start()`. The inspected live-event screen starts the **server-side** ride session, but does not visibly initialize the **local** session and upload service in that same path. `ingestSample()` can reject points with `NO_ACTIVE_SESSION`. There is a legacy event finalization upload path, but the newer 15-second event upload flow requires end-to-end verification. This is a **code inspection finding**, not a confirmed deployed incident.

### Source-code map for maintainers

**MOGI Mobile:** `stores/hooks/tracker/useSynchronizedBroadcast.ts`, `lib/backgroundLocation.ts`, `lib/telemetryPersistence.ts`, `lib/telemetryUploadService.ts`, `lib/sessionMetrics.ts`, `screens/LiveMapScreen.tsx`, `stores/useFreeRideStore.ts`.

**MOGI Follo:** `server/src/analytics/rideAnalyticsWorker.ts`, `server/src/telemetry/telemetry.cache.service.ts`, `web/src/hooks/useLiveMarkers.ts`, migrations `20261103100000_unified_telemetry_persistence_and_lifecycle.sql` and `20261103110000_late_telemetry_reconciliation_and_cleanup.sql`.

*Documentation status: based on the two repositories' `main` implementations reviewed in December 2026; deployment status and end-to-end device verification were not independently tested.*

---

## Proposed Enhancement: Private Historical Rider Tracks (Not Implemented)

The agreed future design is to persist a **simplified individual route** associated with `user_ride_analytics` after a competitor finishes. A separate `user_ride_tracks` table is preferable to a new column on `user_ride_analytics`, because existing event analytics may have public read access.

- **Route access remains private forever:** the rider, authorized teammates and event organizer may view it; public/spectator accounts cannot.
- Preserve segment breaks across GPS gaps and distinguish multiple tracking stints.
- After late-upload reconciliation, verify **both** ride analytics and private route storage before deleting raw telemetry.
- During a live event, authorized viewers could select a rider to request and draw that person's line rather than loading all competitors' tracks.
- **Public replay and consolidated routes are deferred.** No private route geometry should be disclosed through a public replay or API.

This section is a **proposal**, not a description of an existing shipped feature.

---

## Maps

MOGI uses **Mapbox** for all mapping:

- **Standard and satellite** map styles
- **3D terrain** using elevation data, with an adjustable tilt
- **Topo contour lines** drawn on the map, in feet or meters
- **Live rider pins** that animate smoothly as people move
- Map layers are stacked so place names stay readable over trails and contour lines

---

## Off-Grid with Meshtastic

For areas with no cell service, MOGI works with **Meshtastic** LoRa radios. Location data travels over the radio mesh to a gateway, which forwards it to the backend so the group stays visible on the map.

---

## Backend

- **Supabase** — Postgres database, user accounts, and Realtime updates that push live locations and alerts to everyone watching.
- **Fastify API** — A TypeScript API server for extra endpoints and the Meshtastic gateway.
- **Redis** — Caching for faster reads.
- **Stats worker** — Calculates distance, speed, elevation, and leaderboards after a session ends.

---

## Web Portal

A **React + Vite** web app lets spectators follow events live in a browser and gives organizers tools to set up courses.

---

## Design Goals

- **Works without signal** — The phone is the source of truth. Tracking and Stop work locally and sync later.
- **Smooth with many users** — State is split into small stores so the map stays responsive with lots of people moving at once.
- **Accurate data** — Bad GPS readings are filtered out before they're saved.
- **One codebase** — Shared logic across iOS and Android.
