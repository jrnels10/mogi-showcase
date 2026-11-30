# MOGI Architecture & Engineering Tradeoffs

This document describes the implemented architecture of MOGI as verified on the `main` branches of the mobile client and backend/web platform. Diagrams remain intentionally high-level to protect proprietary implementation details while explaining real engineering decisions and tradeoffs.

---

## 1. System Boundary & Responsibility Split

MOGI splits responsibilities cleanly across three runtime boundaries so the mobile device stays responsive without connectivity while the backend remains authoritative for multi-rider shared sessions and post-ride analytics.

```mermaid
flowchart TD
    subgraph Client["Mobile Client (Expo React Native)"]
        M1["Immediate UI State & Map Rendering"]
        M2["GPS Capture, Accuracy Filtering & Local Spool"]
        M3["Offline Stop Queue & Lifecycle Fencing"]
    end

    subgraph Server["API & Worker Tier (Fastify 4 / TypeScript / Redis)"]
        S1["HTTP Telemetry & Media Routes"]
        S2["Redis Read/Write Caching"]
        S3["Background Ride Analytics Worker"]
    end

    subgraph Data["Database & Realtime Tier (PostgreSQL / Supabase)"]
        D1["Auth & Row-Level Access Control"]
        D2["Transactional Stint & Stop Serialization"]
        D3["Realtime Live Presence & Incident Broadcast"]
        D4["Precomputed Session Summaries"]
    end

    Client -->|"Idempotent Batches & Stint-Scoped Stop RPCs"| Data
    Client -->|"Live Presence & Status Updates"| Data
    Client -->|"Auxiliary HTTP Requests"| Server
    Server --> Data
    Data -->|"Realtime Subscriptions"| Client
```

| Boundary | Owns | Explicitly Does Not Own |
|---|---|---|
| **Mobile Client** | Immediate UX responsiveness, native Mapbox rendering, GPS quality filtering, local crash-safe persistence, latest-device-intent Start/Stop decisions | Authoritative multi-rider session closure, server-side analytics computation |
| **Database / Realtime Tier** | Transactional stint lifecycle serialization, write-gate enforcement on finalized sessions, idempotent batch storage, Realtime fan-out to riders and spectators | Client UI responsiveness, offline track buffering |
| **API & Worker Tier** | Auxiliary HTTP endpoints, Redis caching, asynchronous ride-summary computation after stint finalization | Real-time foreground GPS cutoff on rider devices |

> **In-Development Hardware Extension (Not Shipped on Mobile `main`):** The backend repository includes a merged, unit-tested Meshtastic/LoRa packet codec and HQ serial gateway ingress path for cellular gap-filling. The corresponding mobile Bluetooth Low Energy (BLE) client and fallback UI remain on an unmerged feature branch behind a feature flag and are not yet part of the shipped mobile architecture.

---

## 2. Expo / React Native Application Structure

The mobile client uses a native stack navigator separating low-frequency management flows from high-frequency real-time map screens:

- **Low-frequency flows:** Authentication, Home activity feed, Events browser, Teams management, Profile & unit preferences, Event creation.
- **High-frequency map surfaces:**
  - **Live Map:** Real-time tracking for organized events and ad-hoc team Quick Share sessions, 2D/3D terrain, overlays, incident markers, and telemetry HUD.
  - **Course Editor:** Dedicated map editing workflow isolated from live tracking state, supporting route drawing, GPX import, waypoint icon placement, distance calculation, and undo/redo.
- **Platform boundaries:** Map-heavy components split into `.native.tsx` (native Mapbox SDK) and `.web.tsx` fallbacks so native-only Mapbox primitives never leak into non-native bundles.
- **Pure logic extraction:** Core domain logic—GPS filtering, haversine geometry, interpolation, persistence queues, ride analytics, status sanitization, and unit conversion—lives in pure TypeScript utility modules independent of React Native UI components. This allows fast Node-based unit tests (`651` tests on `main`) without booting a native runtime.

---

## 3. State Management & Render Isolation

High-frequency GPS updates (up to 1 Hz) and map-layer toggles can easily degrade frame rates in React Native if they trigger re-renders of the root `<MapView>`. MOGI mitigates this through strict Zustand store boundaries and leaf-component subscriptions:

```mermaid
flowchart TD
    subgraph Stores["Isolated Zustand Stores"]
        U["User & Profile Store"]
        ML["Map Layers Store\n(Basemap, Topo Contours)"]
        FR["Free-Ride / Quick Share Store\n(Session, Stop Gate, Queues)"]
        ED["Event Details Store"]
        C["Competitors Store"]
        DR["Course Draw Store\n(GeoJSON + Undo/Redo)"]
    end

    subgraph LiveMap["LiveMapScreen (Minimal Top-Level Subscriptions)"]
        MV["Mapbox Native Viewport"]
        FAB["MapLayersFab\n(Leaf Subscription)"]
        TC["TopoContoursLayer\n(Leaf Subscription)"]
        LM["LiveMarkers\n(Imperative Animation Controller)"]
        FRSheet["FreeRideControlSheet\n(Leaf Subscription)"]
    end

    ML --> FAB
    ML --> TC
    FR --> FRSheet
    C --> LM
    ED --> MV
```

### Key State Tradeoffs
- **Leaf subscriptions over prop drilling:** Controls like the Map Layers floating button and Topo Contours overlay subscribe directly to narrow Zustand selectors so toggling overlays does not re-render unrelated map children.
- **Imperative marker animation:** Rather than driving 60 fps React state updates per competitor ping, live rider movement passes through a dedicated competitor animation controller that smoothly interpolates coordinates and snaps to the latest position after app backgrounding so stale trajectories are never replayed on resume.
- **Course editing isolation:** Course geometry and undo/redo history live in a separate draw store, preventing editing mutations from interfering with live tracking subscriptions.

---

## 4. Native Mapbox Rendering & Layering Architecture

MOGI renders directly on `@rnmapbox/maps` using Mapbox's Standard style family rather than legacy static raster basemaps.

### Four-Mode Map Matrix
| Mode | Basemap Style | Camera Pitch | Elevation Model |
|---|---|---|---|
| **Standard 2D** *(default)* | Mapbox Standard | `0°` | Disabled |
| **Standard 3D** | Mapbox Standard | `55°` | `mapbox-terrain-dem-v1` (`1.5×` exaggeration) |
| **Satellite 2D** | Mapbox Standard Satellite | `0°` | Disabled |
| **Satellite 3D** | Mapbox Standard Satellite | `55°` | `mapbox-terrain-dem-v1` (`1.5×` exaggeration) |

Dynamic lighting (`day`, `dawn`, `dusk`, `night`) adapts automatically by time of day on Standard styles, and contour line/halo palettes adjust contrast for light vs. dark presets and satellite imagery.

### Native Layer Stack (Bottom to Top on `main`)

```mermaid
flowchart BT
    B0["1. Mapbox Standard or Standard Satellite Basemap\n(+ Optional 3D DEM Terrain Source)"]
    B1["2. Trail Network Overlay — slot='bottom'"]
    B2["3. Topo Contours Overlay — slot='bottom'\n(Index z11+, Labels z12+, Intermediate z14+, Native m/ft Expressions)"]
    B3["4. Mapbox Standard 2D/3D POI & Place Labels\n(Remains Above Ground Lines)"]
    B4["5. Recorded Ride Tracks & Event Course Geometry"]
    B5["6. Rider Status / Incident Markers"]
    B6["7. Native User Location Puck & GPU-Interpolated Live Rider Markers"]

    B0 --> B1 --> B2 --> B3 --> B4 --> B5 --> B6
```

### Concrete Native Rendering Tradeoffs & Fixes
1. **Preventing 2D POI Label Obscuration (`slot="bottom"`):** Ground trail lines and contours were initially mounted in `slot="middle"`. In 3D mode, Mapbox billboards POI labels above terrain so labels stayed readable; in flattened 2D mode, `slot="middle"` lines rendered across POI labels. Anchoring trails and contours in `slot="bottom"` keeps Mapbox place/POI labels readable in both 2D and 3D while preserving course and marker priority on top.
2. **Working Around iOS Native Layer-Waiter Limitations:** When a layer mounts before its target `belowLayerID` exists in the native style, `@rnmapbox/maps` queues it in an internal waiter map whose iOS completion hook was incomplete, causing default-ON contours to stay invisible on cold load until toggled OFF→ON. Mounting the anchor layer in deterministic order and synchronizing readiness resolved initial-load rendering.
3. **Zero Tile Waste When Disabled:** Disabled overlays return `null`, unmounting the underlying native vector source completely so no background tile fetches occur while off.
4. **Native Style Expressions for Elevation Units:** Metric (`m`) and imperial (`ft`) contour elevation labels are computed via pure Mapbox style expressions directly on the GPU rather than re-processing tile features in JS.

---

## 5. GPS Collection, Background Execution & Offline Upload Pipeline

```mermaid
flowchart LR
    OS["OS Location Services\n(Foreground Watch + Background Task)"]
    Filter["GPS Quality Filter\n(≤ 35 m Accuracy, Valid Bounds,\nMonotonic Timestamp)"]
    Gate["Fail-Closed Stop Gate\n(In-Memory + Persisted Active/Stopped Markers)"]
    Spool["Mutex-Serialized Local Spool\n(Per-Stint Entry Tagging)"]
    Upload["Peek-Upload-Ack Service\n(Cadence, NetInfo, AppState)"]
    Live["Debounced Live Presence Publisher\n(5 s Throttle + Immediate Safety Bypass)"]

    OS --> Gate
    Gate -->|"Active Session Only"| Filter
    Filter --> Spool
    Filter --> Live
    Spool --> Upload
```

- **Strict accuracy guardrail:** Fixes with horizontal accuracy worse than `35 m` or non-monotonic timestamps are rejected before entering durable storage so approximate fixes and GPS multipath jumps do not corrupt track geometry or distance metrics.
- **Debounced live vs. durable history:** Routine `OK` live presence upserts throttle to 5-second intervals to conserve battery and bandwidth, while non-`OK` safety status transitions (`BREAKDOWN`, `MEDICAL`, `NEED_ASSISTANCE`, `WITHDRAWN`) bypass the throttle immediately. Full-resolution track history spools locally and uploads in deterministic idempotent batches.
- **Cross-repo analytics parity:** Client-side live ride metrics and server-side post-ride summary computation share an explicit parity contract verified by unit tests in both repositories.

For the full concurrency analysis of offline Stops, background teardown, and stint isolation, see the flagship case study: **[Offline-First GPS Telemetry & Quick Share](./deep-dive-offline-gps-quick-share.md)**.
