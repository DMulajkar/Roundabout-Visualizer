import { useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-draw/dist/leaflet.draw.css';
import 'leaflet-draw';
import { Simulation, ARM_COLORS } from '../lib/simulation';

const ROAD_COLORS = {
  motorway: '#ff6b35', trunk: '#ff9f1c', primary: '#ffdc5e',
  secondary: '#a8dadc', tertiary: '#97c1a9', residential: '#c0c0c0',
  unclassified: '#999999',
};

const MapView = forwardRef(function MapView(
  { selection, roads, roundaboutData, onSelectionComplete, onStatsUpdate },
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

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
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

  // Roads layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layersRef.current.roads) { map.removeLayer(layersRef.current.roads); layersRef.current.roads = null; }
    if (!roads?.features?.length) return;

    layersRef.current.roads = L.geoJSON(roads, {
      style: f => ({ color: ROAD_COLORS[f.properties.highway] ?? '#999', weight: 3, opacity: 0.65 }),
    }).addTo(map);
  }, [roads]);

  // Roundabout layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layersRef.current.roundabout) { map.removeLayer(layersRef.current.roundabout); layersRef.current.roundabout = null; }
    if (!roundaboutData) return;

    const group = L.featureGroup();
    const center = [roundaboutData.center[1], roundaboutData.center[0]]; // [lat, lng]
    const rMeters = roundaboutData.radiusKm * 1000;

    // Approach arms — curved bezier road surface + center dashes + volume label
    roundaboutData.arms.forEach((arm, i) => {
      const curve = (arm.curvePoints ?? [arm.entryPoint, arm.circlePoint])
        .map(p => [p[1], p[0]]); // [lng,lat] → [lat,lng] for Leaflet

      L.polyline(curve, { color: '#2d2d2d', weight: 16, opacity: 1, lineCap: 'butt' }).addTo(group);
      L.polyline(curve, { color: '#e5e7eb', weight: 0.8, opacity: 0.5 }).addTo(group);
      L.polyline(curve, { color: '#facc15', weight: 1.5, opacity: 0.85, dashArray: '8 10' }).addTo(group);

      // Yield line at circle entry
      L.circleMarker([arm.circlePoint[1], arm.circlePoint[0]], {
        radius: 5, color: '#fff', weight: 2, fill: false, opacity: 0.7, dashArray: '3 3',
      }).addTo(group);

      // Volume label at arm entry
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

    // Road circle — asphalt disc
    L.geoJSON(roundaboutData.circle, {
      style: { color: '#444', weight: 3, fillColor: '#2d2d2d', fillOpacity: 1 },
    }).addTo(group);

    // Outer curb ring
    L.circle(center, { radius: rMeters, color: '#888', weight: 1.5, opacity: 0.6, fill: false }).addTo(group);

    // Dashed white lane line at ~65% radius
    L.circle(center, {
      radius: rMeters * 0.65, color: '#f0f0f0', weight: 1.5, opacity: 0.55, fill: false, dashArray: '6 14',
    }).addTo(group);

    // Center island — green grass
    L.geoJSON(roundaboutData.island, {
      style: { color: '#1a3a24', weight: 2, fillColor: '#3d7a4f', fillOpacity: 1 },
    }).addTo(group);

    // Inner curb ring
    L.circle(center, { radius: rMeters * 0.3, color: '#888', weight: 1.5, opacity: 0.5, fill: false }).addTo(group);

    group.addTo(map);
    layersRef.current.roundabout = group;
    map.fitBounds(group.getBounds().pad(0.4));
  }, [roundaboutData]);

  // Redraw canvas vehicles on map pan/zoom
  const redrawVehicles = useCallback(() => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    const sim = simRef.current;
    if (!map || !canvas || !sim) return;

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const v of vehiclesRef.current) {
      const { pos, segFrom, segTo } = sim.getPositionAndHeading(v);
      const pt = map.latLngToContainerPoint(L.latLng(pos[1], pos[0]));
      const fromPt = map.latLngToContainerPoint(L.latLng(segFrom[1], segFrom[0]));
      const toPt = map.latLngToContainerPoint(L.latLng(segTo[1], segTo[0]));
      const dx = toPt.x - fromPt.x;
      const dy = toPt.y - fromPt.y;
      const angle = Math.atan2(dx, -dy); // compass-clockwise in canvas space
      drawCar(ctx, pt.x, pt.y, angle, v.color);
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

// Top-down 2D car shape on canvas
function drawCar(ctx, x, y, angle, color) {
  const W = 5;  // half-width
  const H = 9;  // half-length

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
