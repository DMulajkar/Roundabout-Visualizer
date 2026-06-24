# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # start Vite dev server (hot reload)
npm run build     # production build to dist/
npm run lint      # oxlint
npm run preview   # serve the production build locally
```

No test suite is configured.

## Architecture

Browser-only React + Vite app. No backend. All data fetching happens client-side.

### Data flow (three-step user journey)

1. **Draw** — user draws a polygon/rectangle on the Leaflet map via `leaflet-draw`. The GeoJSON shape is passed up to `App.jsx` via `onSelectionComplete`.

2. **Generate** — `App.jsx` calls `overpass.js` (Overpass API → OSM road geometries), then `roundabout.js` (geometry generation), then `traffic.js` (TomTom enrichment, falls back to OSM estimates on any error). The resulting `roundaboutData` object is passed into `MapView` which draws it as Leaflet layers.

3. **Simulate** — `App.jsx` calls `mapViewRef.current.startSim()`. `MapView` owns the `Simulation` instance and an HTML Canvas overlay. On each `requestAnimationFrame`, the simulation updates vehicle positions and the canvas redraws them as top-down car shapes. Stats bubble up via `onStatsUpdate` callback.

### Key files

| File | Role |
|---|---|
| `src/App.jsx` | State owner: step, selection, roads, roundaboutData, simRunning, stats. Holds `mapViewRef` to call imperative MapView methods. |
| `src/components/MapView.jsx` | Leaflet map, draw controls, road/roundabout layers, canvas animation overlay. Exposes `{ startSim, pauseSim, resetSim, setSimSpeed, clearMap }` via `forwardRef` + `useImperativeHandle`. |
| `src/lib/roundabout.js` | Finds best center (road intersection clustering), computes bezier arm curves, builds roundabout geometry. Exports `TRAFFIC_BY_HIGHWAY` base volumes. |
| `src/lib/simulation.js` | `Simulation` class — spawns vehicles, moves them along bezier+arc paths, calls `onUpdate(vehicles)` every RAF. Exports `ARM_COLORS`. |
| `src/lib/overpass.js` | POSTs to Overpass API, returns GeoJSON FeatureCollection of road LineStrings. |
| `src/lib/traffic.js` | Enriches arm traffic volumes via TomTom Flow API; silently returns OSM estimate on 429/403/network error. Reads `VITE_TOMTOM_KEY` from env. |

### Coordinate convention

All internal coordinates are **`[lng, lat]`** (GeoJSON/turf order). Convert to **`[lat, lng]`** only when calling Leaflet (`L.latLng`, `L.polyline`, etc.).

### Simulation path geometry

Each vehicle follows: `entryArm.curvePoints` (bezier approach) → arc around circle (CCW) → `exitArm.curvePoints` reversed (exit). Positions are in `[lng, lat]` degree space; the canvas converts to pixels via `map.latLngToContainerPoint()` each frame.

## Roadmap

| Status | Feature |
|---|---|
| ✅ | TomTom Traffic API integration with OSM fallback |
| ✅ | Intersection-based roundabout placement (not bbox centroid) |
| ✅ | Bezier-curved approach arms with tangential circle entry |
| ✅ | Per-arm input volume labels (map + stats panel) |
| ✅ | Time period shifter — AM Rush / Midday / PM Rush / Night / Weekend multipliers applied live to spawn rate |
| 🔲 | Multi-lane circulatory road (2-lane roundabout geometry) |
| 🔲 | Satellite/hybrid tile layer toggle |
| 🔲 | Export roundabout as GeoJSON or SVG for use in CAD tools |
| 🔲 | Historical traffic comparison (TomTom historical flow API) |
| 🔲 | Conflict point analysis — visualize vehicle path intersections |

## Environment

`VITE_TOMTOM_KEY` in `.env` — free tier key for TomTom Traffic Flow API (2,500 req/day). The app works without it, using OSM road-type estimates instead.
