<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/mogi-wordmark-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./assets/brand/mogi-wordmark.svg" />
  <img alt="MOGI" src="./assets/brand/mogi-wordmark.svg" width="180" />
</picture>

# MOGI

MOGI is a live tracking app that lets you see multiple people on one shared map at the same time, in 2D or 3D, and keeps tracking even when there's no cell service.

**[Visit the Showcase Site](https://jrnels10.github.io/mogi-showcase/)** · **[How It Works](./docs/how-it-works.md)** · **[How It Was Built](./docs/architecture.md)** · **[Features](./docs/features.md)**

> This repo is a public overview of the MOGI project. The app source code is private (see [LICENSE](./LICENSE)).

---

## Who It's For

- **Events & races** — Organizers set up a course, participants share their live location, and everyone can follow along.
- **Teams & groups** — Friends, crews, or teams share their location with each other and check in on safety.
- **Outdoor & backcountry users** — Anyone heading into areas where cell service is spotty or doesn't exist.

---

## Key Capabilities

- **Multi-user live map** — See everyone in your group or event moving on the same map in real time.
- **2D & 3D maps** — Switch between standard and satellite maps, flat or tilted 3D terrain, with topo contour lines.
- **Safety check-ins** — Send a quick status like `OK`, `Breakdown`, `Medical`, or `Need Assistance` with a short note, plus battery level and push alerts.
- **Off-grid tracking** — Location points are saved on the phone when signal drops and sent once it's back, and Meshtastic radios relay location where there's no cell coverage at all.
- **Routes on your phone** — Draw a route, import a GPX file, drop waypoints, and see the distance as you go.

---

## How It Works

1. **Start a session or join an event** — Share your location with a group for a set amount of time, or join an event with a planned route.
2. **See everyone on one map** — All participants show up live on the same 2D or 3D map.
3. **Stay tracked off-grid** — When cell service drops, MOGI keeps recording and catches up later, or relays through Meshtastic.
4. **Stop and review** — Stop sharing anytime and get a summary of distance, speed, and elevation.

More detail in **[How It Works](./docs/how-it-works.md)**.

---

## How It Was Built

| Part | Tools |
|---|---|
| **Mobile app** | Expo, React Native, TypeScript, Zustand |
| **Maps** | Mapbox (standard & satellite styles, 3D terrain, contour lines) |
| **Location** | Expo Location with background tracking and local offline storage |
| **Off-grid** | Meshtastic LoRa radios |
| **Backend** | Supabase (Postgres, Auth, Realtime), Fastify API, Redis |
| **Web** | React + Vite web portal for spectators and organizers |

```mermaid
flowchart LR
    App["Mobile App\n(Expo React Native + Mapbox)"]
    Mesh["Meshtastic\nLoRa Radios"]
    Backend["Backend\n(Supabase + Fastify)"]
    Web["Web Portal\n(Spectators & Organizers)"]

    App -->|"Live location & check-ins"| Backend
    App -.->|"No cell service"| Mesh
    Mesh -.-> Backend
    Backend -->|"Live updates"| App
    Backend --> Web
```

More detail in **[How It Was Built](./docs/architecture.md)**.

---

## Contact

- **GitHub:** [github.com/jrnels10](https://github.com/jrnels10)
