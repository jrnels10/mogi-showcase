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
