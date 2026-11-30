# MOGI Capabilities & Verification Scope

This catalog documents capabilities implemented on the `main` branches of MOGI, explicitly separating **what is implemented and merged**, **what has automated or simulator/database evidence**, and **what still requires physical-device validation**. Unmerged features (such as USFS MVUM overlays and mobile Meshtastic BLE integration) are intentionally excluded from this list until merged to `main`.

> *Sanitized iOS screenshots for each section below will be added in Phase 4.*

---

## 1. Mapbox Standard, Satellite Imagery & 3D Terrain

- **What is implemented (`main`):**
  - Four-mode map matrix combining **Mapbox Standard** (default) and **Mapbox Standard Satellite** with independent **2D (`0°` pitch)** and **3D (`55°` pitch + DEM elevation at `1.5×` exaggeration)** toggles.
  - Camera coordinates, zoom, follow state, overlays, and markers persist seamlessly across basemap and 2D/3D switches.
  - Time-of-day dynamic lighting presets (`day`, `dawn`, `dusk`, `night`) on Standard basemap styles.
- **Validation status:** **Implemented / Unit-tested** (`17` dedicated tests covering the 4-mode matrix, preference persistence, and late-hydration handling; `0` TypeScript errors). Physical iOS/Android visual verification and screenshot capture pending.

---

## 2. Topographic Contours & Native Layer Stacking

- **What is implemented (`main`):**
  - Transparent vector elevation contours sourced from Mapbox Terrain v2, enabled by default (`contoursVisible: true`) with persisted user toggle.
  - Adaptive zoom stepping: index contours at `z11+`, elevation labels at `z12+`, and intermediate contours at `z14+` (excluding coastline artifacts).
  - Pure native Mapbox style expressions switching between metric (`m`) and imperial (`ft`) elevation labels, with contrast palettes adapted for light/dark lighting and satellite imagery.
  - Anchored in `slot="bottom"` alongside trail overlays so Mapbox Standard POI and place labels remain readable in 2D mode while preserving 3D terrain billboarding and higher-priority course/marker layers.
  - Unmounts the native vector source completely when toggled off so zero background contour tiles are requested.
- **Validation status:** **Verified on iOS Simulator** for initial Phase 2 rollout; subsequent initial-render sync and `slot="bottom"` 2D POI fixes verified with `21` unit/regression tests. **Android unverified.**

---

## 3. Quick Share (Free-Ride) & Offline-First GPS Telemetry

- **What is implemented (`main` across mobile & backend):**
  - On-demand live location sharing for solo rides or shared team sessions with configurable fixed durations (`1h`, `3h`, `6h`), session extension, and server-enforced expiration.
  - Synchronous local Stop cutoff with immediate UI reset, fail-closed foreground/background stop gates, and a dedicated durable offline stop-notification queue (works even with 0 recorded GPS pings).
  - Strict GPS quality filtering (`≤ 35 m` horizontal accuracy, coordinate bounds, monotonic timestamps), mutex-serialized write-ahead local spooling, per-stint attribution across restarts, and peek-upload-ack batch delivery.
  - Server-side per-`(session, rider)` advisory locking and late-batch presence guards enforcing latest-device-intent-wins semantics.
- **Validation status:** **Implemented / Unit + Live Local PostgreSQL Verified; Native Device Pending** (`67` focused mobile tests independently verified; 7 sequential SQL assertions + live 2-connection Postgres concurrency test passed; physical iOS/Android background/offline recovery tracked in an open QA verification issue).
- **Deep dive:** See [Offline-First GPS Telemetry & Quick Share](./deep-dive-offline-gps-quick-share.md).

---

## 4. Real-Time Team & Event Safety Tracking

- **What is implemented (`main` across mobile & web spectator boundary):**
  - Real-time live rider markers on native Mapbox driven by an imperative competitor animation controller (smooth coordinate interpolation + immediate target snap on app resume to avoid stale trajectory playback).
  - Structured safety status broadcasts (`OK`, `BREAKDOWN`, `MEDICAL`, `NEED_ASSISTANCE`, `WITHDRAWN`) with 140-character sanitized notes that bypass routine 5-second location throttling immediately.
  - Rider incident map markers, device battery-level normalization and low/critical indicators, offline status banner, disconnection detection, and push notifications with deep-link routing into the live map.
  - Live spectator tracking views and incident banners on the companion web portal.
- **Validation status:** **Implemented / Unit-tested** across mobile and web suites; full multi-device live E2E regression remains tracked under open Maestro QA issues.

---

## 5. On-Device Course Authoring & Event Management

- **What is implemented (`main`):**
  - Mobile event creation and management flows alongside a dedicated **Edit Map** screen.
  - Interactive route line drawing, GPX upload, waypoint placement with selectable icons, GPU-rendered vertex handles, live total-distance readout, and undo/redo editing history isolated in a dedicated Zustand store.
  - Shared client/server ride analytics contracts for distance, speed, elevation, and event leaderboards.
- **Validation status:** **Implemented / Unit-tested** (drawing history, line/waypoint studio utilities, GPU vertex layer generation, and analytics parity contracts). Mobile physical-device E2E not formally documented.

*(Note: Event track replay playback is implemented on the companion web portal `main` branch only, not in the mobile client.)*
