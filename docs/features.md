# What's Built & How It's Tested

Everything listed below is merged on `main`, along with an honest note on how it has been tested so far. Unfinished work on feature branches (like USFS MVUM maps and mobile Meshtastic Bluetooth) is left out until it's merged and verified.

> *Clean iOS screenshots for each section will be added in Phase 4.*

---

## 1. Standard & Satellite Maps with 3D Terrain

- **What's built (`main`):**
  - Switch between **Mapbox Standard** (default) and **Satellite** maps, with an independent **2D (`0°`) / 3D (`55°` tilted elevation)** toggle.
  - Keeps your camera position, zoom, overlays, and live markers intact when switching maps or toggling 3D.
  - Automatically adjusts Standard map lighting for time of day (`day`, `dawn`, `dusk`, `night`).
- **Testing status:** **Built & unit-tested** (`17` dedicated tests + `0` TypeScript errors). Still needs physical iOS/Android check and screenshots.

---

## 2. Topo Elevation Contours

- **What's built (`main`):**
  - Vector elevation contour lines from Mapbox Terrain v2, turned on by default and saved across app restarts.
  - Smart zoom levels so the map stays clean: major lines at `z11+`, elevation numbers at `z12+`, finer lines at `z14+`.
  - Labels show in feet or meters based on your unit setting, and colors adjust for light/dark lighting and satellite imagery.
  - Layered underneath Mapbox place names (`slot="bottom"`) so trails and contours don't cover up mountain or city labels in 2D view.
  - Completely unmounts the layer when switched off so it doesn't waste data downloading tiles in the background.
- **Testing status:** **Tested on iOS Simulator** for the initial rollout; follow-up fixes for cold-start rendering and 2D label overlap have `21` passing unit tests. **Not tested on Android yet.**

---

## 3. Quick Share & Offline-First GPS Tracking

- **What's built (`main` on mobile & backend):**
  - Quick live location sharing for solo rides or shared team sessions (`1h`, `3h`, or `6h` durations, extendable, auto-expiring on the server).
  - Instant local Stop button cutoff, background GPS stop checks, and a saved offline Stop queue (works even if 0 GPS points were recorded).
  - Drops inaccurate GPS fixes (`> 35 m` off), saves track points locally with per-ride IDs, and uploads in batches once online.
  - Server-side session locking so a slow old Stop can't erase a brand-new Start.
- **Testing status:** **Built + unit & live local Postgres tested; real-device test still open** (`67` focused mobile tests + 7 sequential SQL checks + 2-connection Postgres concurrency test passed; physical iOS/Android background recovery tracked in an open QA ticket).
- **Read more:** [Offline GPS & Quick Share Deep Dive](./deep-dive-offline-gps-quick-share.md).

---

## 4. Live Team & Event Safety

- **What's built (`main` on mobile & web):**
  - Smoothly animated live rider pins on the map that snap straight to the latest spot when you reopen the app.
  - Quick safety status check-ins (`OK`, `Breakdown`, `Medical`, `Need Assistance`, `Withdrawn`) with an optional 140-character note that sends immediately instead of waiting for the 5-second GPS timer.
  - Incident pins on the map, phone battery indicators, offline banner, rider disconnection detection, and push notifications that jump straight to the live map.
  - Live spectator map and incident banner on the companion web portal.
- **Testing status:** **Built & unit-tested** on mobile and web; full multi-device Maestro E2E runs are still open QA tickets.

---

## 5. On-Device Route Editor & Event Tools

- **What's built (`main`):**
  - Create and manage events from your phone, plus a dedicated **Edit Map** screen.
  - Draw route lines, upload GPX files, drop waypoint pins with icons, drag vertices, see total route distance live, and undo/redo edits.
  - Shared distance, speed, elevation, and leaderboard calculations across mobile and backend.
- **Testing status:** **Built & unit-tested** (drawing history, editing tools, vertex layers, and stats parity tests). Formal mobile E2E testing not recorded yet.

*(Note: Post-event track replay is built in the companion web portal on `main`, not in the mobile app.)*
