import { useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import 'leaflet-draw';
import { Simulation, ARM_COLORS } from '../lib/simulation';

const MapView = forwardRef(function MapView(
  { selection, roundaboutData, onSelectionComplete, onStatsUpdate },
  ref
) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({ roads: null, roundabout: null });
  const simRef = useRef(null);
  const vehiclesRef = useRef([]);
  const drawnItemsRef = useRef(null);

  // Init map once
  useEffect(() => {
    if (mapRef.current) return;

    const map = L.map(containerRef.current, { zoomControl: true });
    mapRef.current = map;

    // Satellite aerial base — so a generated design reads as the real site, not an
    // overlay on a cartoon street map (StreetCraft-style "here's the proposal" render).
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics',
      maxZoom: 19,
    }).addTo(map);

    let alive = true;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => { if (alive) map.setView([coords.latitude, coords.longitude], 16); },
        () => { if (alive) map.setView([40.758, -73.9855], 16); }
      );
    } else {
      map.setView([40.758, -73.9855], 16);
    }

    // Draw controls
    const drawnItems = new L.FeatureGroup().addTo(map);
    drawnItemsRef.current = drawnItems;

    new L.Control.Draw({
      edit: { featureGroup: drawnItems, edit: false, remove: false },
      draw: {
        polygon: { shapeOptions: { color: '#6366f1', fillOpacity: 0.15, weight: 2 } },
        rectangle: { shapeOptions: { color: '#6366f1', fillOpacity: 0.15, weight: 2 } },
        polyline: false, circle: false, circlemarker: false, marker: false,
      },
    }).addTo(map);

    map.on(L.Draw.Event.CREATED, (e) => {
      drawnItems.clearLayers();
      drawnItems.addLayer(e.layer);
      onSelectionComplete(e.layer.toGeoJSON());
    });

    // Canvas overlay sized to map container
    const canvas = canvasRef.current;
    const resize = () => {
      const c = map.getContainer();
      canvas.width = c.offsetWidth;
      canvas.height = c.offsetHeight;
    };
    map.on('resize', resize);
    resize();

    return () => {
      alive = false;
      map.remove();
      mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // No cartoon road overlay: the satellite base already shows the real roads, and the
  // generated design sits on top as the proposal. (roads geojson is still used to
  // compute the roundabout geometry upstream.)

  // Roundabout layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layersRef.current.roundabout) { map.removeLayer(layersRef.current.roundabout); layersRef.current.roundabout = null; }
    if (!roundaboutData) return;

    const group = L.featureGroup();
    const center = [roundaboutData.center[1], roundaboutData.center[0]]; // [lat, lng]
    const m = km => km * 1000;

    const toLatLng = p => [p[1], p[0]]; // [lng,lat] → [lat,lng] for Leaflet
    const poly = (ring, style) => L.polygon(ring.map(toLatLng), style).addTo(group);

    // --- Approach roads: asphalt ribbons + crosswalk (under the circle) ---
    roundaboutData.arms.forEach((arm) => {
      if (arm.approachRoad) {
        poly(arm.approachRoad, { color: '#d8dade', weight: 1.5, fillColor: '#3a3d44', fillOpacity: 1 });
      }
      if (arm.crosswalk) {
        for (const bar of arm.crosswalk) {
          L.polyline(bar.map(toLatLng), { color: '#f8f9fb', weight: 4, opacity: 0.95, lineCap: 'butt' }).addTo(group);
        }
      }
    });

    // --- Roundabout body: concentric discs largest→smallest = clean ring effect ---
    // Circulatory asphalt + crisp white outer curb line
    L.circle(center, { radius: m(roundaboutData.radiusKm), color: '#f8f9fb', weight: 2.5, opacity: 0.9, fillColor: '#3a3d44', fillOpacity: 1 }).addTo(group);
    // Dashed lane edge line just inside the outer curb
    L.circle(center, { radius: m(roundaboutData.radiusKm) * 0.97, color: '#f8f9fb', weight: 1, opacity: 0.5, fill: false, dashArray: '5 12' }).addTo(group);
    // Truck apron (brick red)
    L.circle(center, { radius: m(roundaboutData.apronRadiusKm), color: '#7f1d1d', weight: 1, fillColor: '#a85a45', fillOpacity: 1 }).addTo(group);
    // Central island (grass) with a lighter inner planting ring for a landscaped read
    L.circle(center, { radius: m(roundaboutData.islandRadiusKm), color: '#2b4a30', weight: 2, fillColor: '#5c8a48', fillOpacity: 1 }).addTo(group);
    L.circle(center, { radius: m(roundaboutData.islandRadiusKm) * 0.55, color: '#3f6b3a', weight: 1, fillColor: '#6fa055', fillOpacity: 0.9 }).addTo(group);

    // --- Splitter islands, yield teeth, volume labels (top layer) ---
    roundaboutData.arms.forEach((arm, i) => {
      if (arm.splitter) {
        poly(arm.splitter, { color: '#3f5d34', weight: 1, fillColor: '#5c8a48', fillOpacity: 1 });
      }
      if (arm.yieldTeeth) {
        for (const tooth of arm.yieldTeeth) {
          poly(tooth, { color: '#f5f5f5', weight: 0.5, fillColor: '#f5f5f5', fillOpacity: 0.95 });
        }
      }

      const color = ARM_COLORS[i % ARM_COLORS.length];
      L.marker([arm.entryPoint[1], arm.entryPoint[0]], {
        icon: L.divIcon({
          className: '',
          html: `<div style="background:${color};color:#fff;font:bold 10px/1.4 sans-serif;padding:2px 6px;border-radius:99px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.5)">${arm.trafficVolume} veh/hr</div>`,
          iconAnchor: [0, 0],
        }),
        interactive: false,
      }).addTo(group);
    });

    group.addTo(map);
    layersRef.current.roundabout = group;
    // Frame on the roundabout disc (not the whole group) so the long legs that run out
    // onto the real roads don't force a zoom-out that shrinks the ring under the cars.
    map.fitBounds(L.latLng(center).toBounds(m(roundaboutData.radiusKm) * 5));
  }, [roundaboutData]);

  // Redraw canvas vehicles on map pan/zoom
  const redrawVehicles = useCallback(() => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!map || !canvas || !sim) return;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Pixels-per-metre at the current zoom, so cars are drawn at real size (~4.6 m long,
    // 2.0 m wide) and stay inside their lane instead of a fixed px size that spills over.
    const lat = map.getCenter().lat;
    const ppm = Math.pow(2, map.getZoom() + 8) / (40075016.686 * Math.cos((lat * Math.PI) / 180));

    for (const v of vehiclesRef.current) {
      const { pos, segFrom, segTo } = sim.getPositionAndHeading(v);
      const pt = map.latLngToContainerPoint(L.latLng(pos[1], pos[0]));
      const fromPt = map.latLngToContainerPoint(L.latLng(segFrom[1], segFrom[0]));
      const toPt = map.latLngToContainerPoint(L.latLng(segTo[1], segTo[0]));
      const dx = toPt.x - fromPt.x;
      const dy = toPt.y - fromPt.y;
      const angle = Math.atan2(dx, -dy); // compass-clockwise in canvas space
      drawCar(ctx, pt.x, pt.y, angle, v.color, ppm);
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.on('move zoom', redrawVehicles);
    return () => map.off('move zoom', redrawVehicles);
  }, [redrawVehicles]);

  // Simulation update handler (called every RAF)
  const handleSimUpdate = useCallback((vehicles) => {
    vehiclesRef.current = vehicles;
    redrawVehicles();
  }, [redrawVehicles]);

  // Reset sim when roundabout changes
  useEffect(() => {
    simRef.current?.reset();
    simRef.current = null;
    vehiclesRef.current = [];
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
  }, [roundaboutData]);

  // Expose controls via ref
  useImperativeHandle(ref, () => ({
    startSim() {
      if (!roundaboutData) return;
      if (!simRef.current) {
        simRef.current = new Simulation(roundaboutData, handleSimUpdate, onStatsUpdate);
      }
      simRef.current.start();
    },
    pauseSim() { simRef.current?.pause(); },
    resetSim() {
      simRef.current?.reset();
      simRef.current = null;
      vehiclesRef.current = [];
      const ctx = canvasRef.current?.getContext('2d');
      if (ctx && canvasRef.current) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    },
    setSimSpeed(s) { simRef.current?.setSpeed(s); },
    setTimePeriod(mult) { simRef.current?.setTimePeriod(mult); },
    clearMap() {
      drawnItemsRef.current?.clearLayers();
      if (layersRef.current.roads) { mapRef.current?.removeLayer(layersRef.current.roads); layersRef.current.roads = null; }
      if (layersRef.current.roundabout) { mapRef.current?.removeLayer(layersRef.current.roundabout); layersRef.current.roundabout = null; }
    },
  }), [roundaboutData, handleSimUpdate, onStatsUpdate]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 450 }}
      />
    </div>
  );
});

// Top-down 2D car shape on canvas. ppm = pixels per metre (zoom-dependent) so the car is
// drawn at real-world size; clamped to a min so it stays visible when zoomed out.
function drawCar(ctx, x, y, angle, color, ppm = 1) {
  const W = Math.max(1.0 * ppm, 2.5);  // half-width  (~2.0 m car)
  const H = Math.max(2.3 * ppm, 4);    // half-length (~4.6 m car)

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Body
  ctx.fillStyle = color;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 0.8;
  carRect(ctx, -W, -H, W * 2, H * 2, 2.5);
  ctx.fill();
  ctx.stroke();

  // Front windshield (lighter, near top of local rect)
  ctx.fillStyle = 'rgba(210,240,255,0.85)';
  carRect(ctx, -W + 1.5, -H + 1.5, W * 2 - 3, H * 0.38, 1.2);
  ctx.fill();

  // Rear windshield
  ctx.fillStyle = 'rgba(150,190,215,0.55)';
  carRect(ctx, -W + 1.5, H - 4, W * 2 - 3, 2.5, 1);
  ctx.fill();

  ctx.restore();
}

function carRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

export default MapView;
