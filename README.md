<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/mogi-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/brand/mogi-wordmark.svg" />
  <img alt="MOGI" src="./assets/brand/mogi-wordmark.svg" width="180" />
</picture>

# MOGI — App & Architecture Showcase

MOGI is a live multi-user tracking and mapping app built with **Expo React Native**, **Mapbox**, and a **Supabase + Fastify** backend. It lets you track and visualize multiple people on a shared 2D/3D map at the same time, draw routes on your phone, and keep tracking when cell service drops out—with local offline queuing and **Meshtastic** LoRa gap-filling *(backend packet ingress merged on `main`; mobile Bluetooth integration currently in progress)*.

> **Note:** This repo is a public showcase of how MOGI works and what has been built. The actual MOGI app, web, and server repos are private (see [LICENSE](./LICENSE)).

**[Live Showcase Site](https://jrnels10.github.io/mogi-showcase/)** · **[How It's Built](./docs/architecture.md)** · **[Offline GPS & Quick Share Deep Dive](./docs/deep-dive-offline-gps-quick-share.md)** · **[Feature Breakdown](./docs/features.md)**

---

## Screenshots

> *Clean iOS screenshots (Standard 3D + Contours, Satellite 3D, Quick Share, and the Route Editor) will be added in Phase 4 once captured with demo data.*

---

## Tech Stack

| Part | Tools Used |
|---|---|
| **Mobile App** | Expo 57, React Native 0.86, TypeScript, React Navigation, Zustand 5, Reanimated 4 |
| **Maps & Terrain** | `@rnmapbox/maps` (Mapbox Standard & Satellite maps, 3D elevation terrain, vector topo lines) |
| **GPS & Offline Storage** | `expo-location`, `expo-task-manager`, local AsyncStorage queues, NetInfo reconnect listener |
| **Backend & Web** | Supabase (Auth, Postgres, Realtime), Fastify 4 + TypeScript API, Redis, React/Vite web portal |

---

## What Makes It Interesting

1. **Multi-User 2D & 3D Maps** — Track multiple users at the same time on Mapbox Standard or Satellite maps in flat 2D or tilted 3D terrain, with elevation contour lines (in feet or meters) layered underneath map labels so place names stay easy to read.
2. **Offline-First GPS & Instant Stop Sharing** — Designed for areas with spotty or zero cell service. MOGI saves GPS points on the phone when signal drops, filters out bad/jumpy GPS readings (`> 35 m` off), stops sharing immediately when you tap Stop (even with no signal), and makes sure old delayed requests never cancel a new session. *(Meshtastic LoRa backend ingress is also merged on `main` for no-cell relay, with the mobile Bluetooth client in progress.)*
3. **Live Group & Event Safety** — Share your live spot with your team or event spectators, send quick status check-ins (`OK`, `Breakdown`, `Medical`, `Need Assistance`, `Withdrawn`) with a short note, monitor phone battery levels, and get push notifications straight to the live map.
4. **Draw & Edit Routes on Your Phone** — Create events, draw routes, import GPX files, drop waypoint pins, drag vertices, see total distance live, and undo/redo changes right on the map.

---

## How Everything Connects

```mermaid
flowchart LR
    subgraph Mobile["Mobile App (Expo React Native — iOS / Android)"]
        UI["App Screens & Controls"]
        Stores["Separate Zustand Stores"]
        Map["Mapbox Native Map\n(Standard/Satellite, 3D Terrain, Contours, Live Markers)"]
        GPS["Foreground & Background GPS\n(Accuracy Filter + Stop Check)"]
        Local["Saved Locally on Phone\n(GPS Queue + Pending Stops)"]

        UI <--> Stores
        Stores --> Map
        GPS --> Local
        Stores <--> Local
    end

    subgraph Cloud["Backend (Supabase + Fastify / Redis)"]
        RT["Realtime Live Updates"]
        RPC["Postgres Session & Upload Functions"]
        API["Fastify API + Redis +\nPost-Ride Stats Worker"]
        DB["PostgreSQL\n(Sessions, Tracks, Summaries)"]

        RPC --> DB
        API --> DB
        DB --> RT
    end

    subgraph Web["Web Portal (React / Vite)"]
        Spec["Live Spectator Map &\nOrganizer Tools"]
    end

    Local -->|"Upload Saved GPS &\nSend Queued Stops"| RPC
    Stores -->|"Live Location & Safety Status"| RT
    RT -->|"Live Riders & Alerts"| Map
    RT --> Spec
    DB --> Spec
```

---

## Read More

- **[How It's Built (`docs/architecture.md`)](./docs/architecture.md)** — How the app is organized, how the map layers stack, and why certain tradeoffs were made.
- **[Offline GPS & Quick Share Deep Dive (`docs/deep-dive-offline-gps-quick-share.md`)](./docs/deep-dive-offline-gps-quick-share.md)** — A closer look at a real Stop-hanging bug, how offline tracking and Start/Stop timing races were fixed, and what still needs testing on physical phones.
- **[Feature Breakdown (`docs/features.md`)](./docs/features.md)** — What is merged to `main` right now and how each piece has been tested.

---

## Contact

The MOGI codebases are private. If you want to talk about the project or walk through how anything works:

- **GitHub:** [github.com/jrnels10](https://github.com/jrnels10)
- **LinkedIn:** *(link coming soon)*
- **Email:** *(email coming soon)*
