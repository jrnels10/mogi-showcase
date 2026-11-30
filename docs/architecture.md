# How MOGI Is Built

This covers the actual architecture merged on `main` across the mobile app and backend. Diagrams stay high-level so private code and database internals stay private.

---

## 1. How Work Is Split Between Phone, Server, and Database

The main goal is to keep the phone fast and usable with zero cell service, while letting Postgres handle shared rides and post-ride stats reliably.

```mermaid
flowchart TD
    subgraph Client["Mobile App (Expo React Native)"]
        M1["Screens, Controls & Native Mapbox"]
        M2["GPS Collection, Filtering & Local Queue"]
        M3["Immediate Local Stop & Offline Retry Queue"]
    end

    subgraph Server["API & Background Worker (Fastify 4 / TypeScript / Redis)"]
        S1["HTTP Endpoints & Media Helpers"]
        S2["Redis Cache"]
        S3["Post-Ride Stats Worker"]
    end

    subgraph Data["Database & Realtime (PostgreSQL / Supabase)"]
        D1["Auth & Access Rules"]
        D2["Start / Stop Session Locking"]
        D3["Live Location & Alert Broadcasts"]
        D4["Saved Ride Summaries"]
    end

    Client -->|"Upload GPS Batches & Sync Stops"| Data
    Client -->|"Live Location & Status Updates"| Data
    Client -->|"API Calls"| Server
    Server --> Data
    Data -->|"Live Updates"| Client
```

| Part | What It Handles | What It Doesn't Handle |
|---|---|---|
| **Mobile App** | Fast UI, Mapbox maps, GPS filtering, saving tracks offline, instant Start/Stop response on the device | Ending a shared ride for other riders, calculating final server summaries |
| **Postgres / Realtime** | Locking Start/Stop safely, rejecting duplicate uploads, pushing live locations and alerts to viewers | Waiting on the user's screen or buffering tracks offline |
| **Fastify Server & Worker** | Extra API routes, Redis caching, building ride stats after a ride finishes | Controlling live GPS on the phone |

> **Work in progress (not yet on mobile `main`):** The backend already has merged, unit-tested support for receiving Meshtastic/LoRa packets over a serial gateway for no-cell areas. The mobile Bluetooth connection and UI are still on an unfinished feature branch behind a flag, so they aren't listed as shipped features.

---

## 2. Mobile App Setup

The mobile app uses a standard React Navigation stack split into two kinds of screens:

- **Regular screens:** Login/Sign Up, Home feed, Events, Teams, Profile & unit settings, Create Event.
- **Map screens:**
  - **Live Map:** Shows your live location, teammates, event courses, 2D/3D terrain, topo lines, Quick Share controls, and safety alerts.
  - **Edit Map:** Separate screen for drawing routes, importing GPX files, placing waypoint icons, checking route distance, and undo/redo.
- **Native vs. web split:** Mapbox components are split into `.native.tsx` and `.web.tsx` files so native-only map SDK code stays cleanly separated.
- **Plain TypeScript helpers:** Core logic—GPS filtering, distance math, offline queues, ride stats, status checks, and unit formatting—lives in plain TypeScript files outside of React components. That makes it easy to run `651` fast Node unit tests without spinning up a simulator.

---

## 3. Keeping the Map Smooth (State Management)

If every GPS ping or layer toggle re-rendered the whole map screen, the app would stutter. MOGI avoids that by keeping Zustand stores small and separate:

```mermaid
flowchart TD
    subgraph Stores["Separate Zustand Stores"]
        U["User & Profile"]
        ML["Map Layers\n(Standard/Satellite, Contours)"]
        FR["Quick Share\n(Active Ride, Stop Queue)"]
        ED["Event Details"]
        C["Live Riders"]
        DR["Route Drawing\n(GeoJSON + Undo/Redo)"]
    end

    subgraph LiveMap["Live Map Screen"]
        MV["Mapbox Native Map"]
        FAB["Map Layers Button"]
        TC["Topo Contours Layer"]
        LM["Live Rider Markers\n(Smooth Animation Controller)"]
        FRSheet["Quick Share Sheet"]
    end

    ML --> FAB
    ML --> TC
    FR --> FRSheet
    C --> LM
    ED --> MV
```

### Practical Choices Made
- **Subscribe only where needed:** Buttons and map overlays read only the tiny slice of state they care about, so flipping topo contours on/off doesn't re-render the rest of the map.
- **Smooth markers without React lag:** Rider markers move through a small animation controller instead of forcing React to re-render 60 times a second. When you come back from the background, markers jump straight to the rider's current spot instead of replaying old movements.
- **Separate drawing state:** Route drawing and undo/redo live in their own store so editing a course never messes with live tracking.

---

## 4. Mapbox 3D Terrain & Layer Order

MOGI uses Mapbox's newer Standard styles and supports four combinations cleanly:

| Mode | Map Style | Tilt | 3D Elevation |
|---|---|---|---|
| **Standard 2D** *(default)* | Mapbox Standard | `0°` | Off |
| **Standard 3D** | Mapbox Standard | `55°` | On (`1.5×` height) |
| **Satellite 2D** | Mapbox Standard Satellite | `0°` | Off |
| **Satellite 3D** | Mapbox Standard Satellite | `55°` | On (`1.5×` height) |

On the Standard map, lighting adjusts automatically for time of day (`day`, `dawn`, `dusk`, `night`), and contour colors switch to stay readable on both dark lighting and satellite imagery.

### Layer Order (Bottom to Top on `main`)

```mermaid
flowchart BT
    B0["1. Mapbox Standard or Satellite Map\n(+ Optional 3D Elevation Terrain)"]
    B1["2. Trail Lines — slot='bottom'"]
    B2["3. Topo Contour Lines — slot='bottom'\n(Major lines z11+, Labels z12+, Minor lines z14+, Feet or Meters)"]
    B3["4. Mapbox Place & Peak Names\n(Stay Readable Above Trails in 2D)"]
    B4["5. Recorded Ride Tracks & Event Course"]
    B5["6. Safety / Incident Pins"]
    B6["7. Your Location Dot & Live Rider Markers"]

    B0 --> B1 --> B2 --> B3 --> B4 --> B5 --> B6
```

### Real Mapbox Problems We Ran Into & Fixed
1. **Trail lines covering up place names in 2D:** Putting trails and contours in `slot="middle"` looked fine in 3D because Mapbox floats labels above 3D hills, but in flat 2D mode the green trail lines drew right over mountain and place names. Moving trails and contours to `slot="bottom"` fixed 2D readability while keeping courses and rider markers on top.
2. **Contours not showing on first load on iOS:** On iOS, mounting the contour layer before its target trail layer existed caused `@rnmapbox/maps` to miss attaching it until you toggled it off and back on. Fixing the mount order and layer sync made default-ON contours show up immediately.
3. **No wasted data when turned off:** When an overlay is toggled off, the component returns `null`, which unmounts the Mapbox source so it stops downloading tiles completely.
4. **Native feet/meters labels:** Converting meters to feet for contour labels runs directly inside Mapbox's native style expression instead of re-processing every line in JavaScript.

---

## 5. GPS Filtering & Offline Uploads

```mermaid
flowchart LR
    OS["Phone GPS\n(Foreground + Background)"]
    Gate["Stop Check\n(In-Memory + Saved Markers)"]
    Filter["GPS Cleanup\n(Under 35 m Accuracy,\nValid Coords & Timestamps)"]
    Queue["Local Saved Queue\n(Tagged by Ride ID)"]
    Upload["Batch Uploader\n(Timer, Reconnect, App Open)"]
    Live["Live Map Ping\n(Every 5 s, or Instant for Safety Alerts)"]

    OS --> Gate
    Gate -->|"Only While Active"| Filter
    Filter --> Queue
    Filter --> Live
    Queue --> Upload
```

- **Bad GPS points get dropped early:** Readings less accurate than `35 m` or with out-of-order timestamps are ignored so jumpy GPS doesn't ruin routes or mileage.
- **Battery-friendly live pings with instant alerts:** Normal `OK` location updates go out every 5 seconds to save battery, while safety status changes (`Breakdown`, `Medical`, `Need Assistance`, `Withdrawn`) send right away.
- **Same math on phone and server:** Live stats shown on the phone and final stats built on the server follow the same shared calculation rules, checked by matching unit tests in both repos.

For the full story on how offline tracking, Stop hangs, and Start/Stop timing races work, see **[Offline GPS & Quick Share Deep Dive](./deep-dive-offline-gps-quick-share.md)**.
