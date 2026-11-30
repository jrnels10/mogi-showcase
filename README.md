<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/mogi-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/brand/mogi-wordmark.svg" />
  <img alt="MOGI" src="./assets/brand/mogi-wordmark.svg" width="180" />
</picture>

# MOGI — Engineering & Architecture Showcase

Off-road motorcycle and trail live tracking, navigation, and team safety built with **Expo React Native**, **Mapbox native rendering**, and a **PostgreSQL / Realtime + Fastify** backend boundary.

> **Private Source Notice:** This repository is a public architecture and engineering showcase. The MOGI mobile, web, and backend application repositories are private and closed source (see [LICENSE](./LICENSE)).

**[Live Showcase Site (GitHub Pages)](https://jrnels10.github.io/mogi-showcase/)** · **[System Architecture](./docs/architecture.md)** · **[Flagship Case Study: Offline-First GPS & Quick Share](./docs/deep-dive-offline-gps-quick-share.md)** · **[Verified Capabilities](./docs/features.md)**

---

## Application Visuals

> *Sanitized real iOS screenshots (Standard 3D + Contours, Satellite 3D Terrain, Quick Share Controls, and Mobile Course Editor) are scheduled for capture and publication in Phase 4. No synthetic mockups are presented here as runtime evidence.*

---

## Technical Stack

| Layer | Technologies |
|---|---|
| **Mobile Client** | Expo SDK 57, React Native 0.86, TypeScript, React Navigation, Zustand 5, React Native Reanimated 4 |
| **Native Maps & Terrain** | `@rnmapbox/maps` (Mapbox Standard & Standard Satellite styles, DEM 3D terrain, Terrain v2 vector contours) |
| **Location & Offline Durability** | `expo-location`, `expo-task-manager`, AsyncStorage mutex-serialized spool, NetInfo reconnect listeners |
| **Cloud & Web Boundary** | Supabase (Auth, PostgreSQL, Realtime, transactional RPCs), Fastify 4 + TypeScript API, Redis cache, React/Vite web spectator & organizer portal |

---

## Standout Engineering Capabilities

1. **Four-Mode Native Mapbox Rendering & 3D Terrain** — Supports Mapbox Standard and Satellite imagery in both 2D and true DEM 3D terrain (`1.5×` elevation exaggeration), adaptive vector topo contours (`z11` / `z12` / `z14` with native metric/imperial style expressions), `slot="bottom"` layering to prevent 2D POI label obscuration, and GPU-interpolated live rider markers.
2. **Offline-First GPS Telemetry & Quick Share Lifecycle** — Decouples immediate local Stop cutoff from network/history I/O, enforces strict GPS accuracy filtering (`≤ 35 m`), preserves per-stint attribution across offline restarts, gates native background tasks fail-closed across JS runtime restarts, and uses server-side transaction advisory locking so delayed old Stop requests cannot delete newer active stints.
3. **Real-Time Team & Event Safety** — Broadcasts live rider coordinates alongside structured safety statuses (`OK`, `BREAKDOWN`, `MEDICAL`, `NEED_ASSISTANCE`, `WITHDRAWN`), 140-character sanitized notes, battery health indicators, disconnection detection, and push notification deep-links.
4. **On-Device Course Authoring** — Interactive route drawing, GPX import, waypoint icon placement, GPU-rendered vertex handles, live distance readouts, and undo/redo editing state isolated from live tracking.

---

## High-Level System Architecture

```mermaid
flowchart LR
    subgraph Mobile["Mobile Client (Expo React Native — iOS / Android)"]
        UI["Screens & Leaf Overlays"]
        Stores["Isolated Zustand Stores"]
        Map["Mapbox Native Engine\n(Standard/Satellite, 3D DEM, Contours, GPU Markers)"]
        GPS["Foreground & Background GPS\n(Accuracy Filter + Fail-Closed Gate)"]
        Spool["Durable Local Persistence\n(Write-Ahead Spool + Stop Queue)"]

        UI <--> Stores
        Stores --> Map
        GPS --> Spool
        Stores <--> Spool
    end

    subgraph Cloud["Cloud Boundary (Supabase + Fastify / Redis)"]
        RT["Realtime Presence & Incident Fan-Out"]
        RPC["Transactional Lifecycle &\nIdempotent Telemetry Ingestion"]
        API["Fastify API + Redis Cache +\nRide Analytics Worker"]
        DB["PostgreSQL\n(Sessions, Telemetry, Summaries)"]

        RPC --> DB
        API --> DB
        DB --> RT
    end

    subgraph Web["Web Portal (React / Vite)"]
        Spec["Live Spectator View &\nOrganizer Course / Replay Tools"]
    end

    Spool -->|"Peek-Upload-Ack Batches &\nStint-Scoped Stop Sync"| RPC
    Stores -->|"Live Presence & Safety Status"| RT
    RT -->|"Live Rider & Incident Updates"| Map
    RT --> Spec
    DB --> Spec
```

---

## Documentation

- **[Architecture & Design Tradeoffs](./docs/architecture.md)** — Application structure, Zustand render isolation, Mapbox native layering, GPS/background pipeline, and mobile/server/database responsibilities.
- **[Flagship Case Study: Offline-First GPS Telemetry & Quick Share](./docs/deep-dive-offline-gps-quick-share.md)** — How MOGI solves cellular dead zones, reentrant mutex deadlocks, rapid `Start`/`Stop` races, per-stint spool isolation, and `READ COMMITTED` server concurrency—along with explicit validation boundaries.
- **[Verified Feature Breakdown](./docs/features.md)** — Honest inventory of implemented capabilities on `main`, test evidence, and remaining native-device verification scope.

---

## Contact & Source Availability

The MOGI application repositories are private. For engineering inquiries, architecture walkthroughs, or recruiting discussions:

- **GitHub:** [github.com/jrnels10](https://github.com/jrnels10)
- **LinkedIn:** *(placeholder — link to be added)*
- **Email:** *(placeholder — contact email to be added)*
