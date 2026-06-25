import * as turf from '@turf/turf';

export const TRAFFIC_BY_HIGHWAY = {
  motorway: 1200, trunk: 1000, primary: 800, secondary: 500,
  tertiary: 300, residential: 200, unclassified: 150,
};

// Approach road full widths (meters) by road class — drives the roundabout scale.
const WIDTH_BY_HIGHWAY = {
  motorway: 14, trunk: 12, primary: 11, secondary: 9,
  tertiary: 8, residential: 6.5, unclassified: 6,
};

export function generateRoundabout(selectionFeature, roadsGeoJSON) {
  // Place center at the actual road intersection, not bbox centroid
  const center = findBestCenter(selectionFeature, roadsGeoJSON);

  // Find arms first (bearings + road class), then size the circle to the road width.
  const arms = findArms(center, selectionFeature, roadsGeoJSON);
  const finalArms = arms.length >= 2 ? arms : defaultArms(center);

  // Scale: a single-lane roundabout inscribed radius is ~2.4× the approach width.
  const roadWidthM = Math.max(...finalArms.map(a => WIDTH_BY_HIGHWAY[a.highway] ?? 8), 8);

  // Eminent domain: the whole circle (+ curb margin) must stay inside the parcel.
  // The center is the road intersection, which can be off-center — so cap the radius
  // at the distance from center to the nearest boundary, less a half-road margin.
  let domainRadiusKm = Infinity;
  try {
    const boundary = turf.polygonToLine(selectionFeature);
    const snap = turf.nearestPointOnLine(boundary, center, { units: 'kilometers' });
    domainRadiusKm = snap.properties.dist - roadWidthM / 2 / 1000;
  } catch (_) {}
  // Target a real single-lane inscribed radius (~2.8× approach width), floor of 16 m so
  // the ring is always big enough to actually drive cars around — but never exceed the
  // parcel (eminent domain caps only the circle).
  const radiusKm = Math.min(Math.max(roadWidthM * 2.8, 16) / 1000, domainRadiusKm);

  // Now that radius is known, place each arm. Approaches are STRAIGHT and radial:
  // a through-road's two arms stay collinear, so it reads as one road crossing the
  // circle instead of a forked pair (the old bezier flare made one road look like two).
  // Eminent domain constrains only the circle — legs may run outside the parcel so they
  // reach the real roads. Extend each entry one road-width past the boundary to tie in.
  finalArms.forEach(arm => {
    arm.widthM = WIDTH_BY_HIGHWAY[arm.highway] ?? 8;
    arm.entryPoint = dest(arm.entryPoint, arm.widthM / 1000, arm.bearing);
    arm.circlePoint = dest(center.geometry.coordinates, radiusKm, arm.bearing);
    arm.curvePoints = [arm.entryPoint, arm.circlePoint]; // straight radial centerline
  });

  // Procedural metric proportions (classic single-lane: big island, thin ring road)
  const islandRadiusKm = radiusKm * 0.62;
  const apronRadiusKm = radiusKm * 0.72;
  const circulatoryRadiusKm = radiusKm * 0.86; // lane centerline (where cars drive)

  // Decorate each arm with metric road geometry + markings
  finalArms.forEach(arm => decorateArm(center, arm, radiusKm));

  return {
    center: center.geometry.coordinates, // [lng, lat]
    radiusKm,
    roadWidthM,
    islandRadiusKm,
    apronRadiusKm,
    circulatoryRadiusKm,
    arms: finalArms,
  };
}

const dest = (fromCoords, km, bearing) =>
  turf.destination(turf.point(fromCoords), km, bearing, { units: 'kilometers' }).geometry.coordinates;

// Build a flat-capped road ribbon polygon from a centerline by offsetting each
// vertex ±halfWidth along the local perpendicular. Returns a closed ring [lng,lat].
export function offsetRibbon(centerline, halfWidthM) {
  const hwKm = halfWidthM / 1000;
  const left = [], right = [];
  for (let i = 0; i < centerline.length; i++) {
    const prev = centerline[Math.max(0, i - 1)];
    const next = centerline[Math.min(centerline.length - 1, i + 1)];
    const dir = turf.bearing(turf.point(prev), turf.point(next)); // local travel heading
    left.push(dest(centerline[i], hwKm, dir - 90));
    right.push(dest(centerline[i], hwKm, dir + 90));
  }
  return [...left, ...right.reverse(), left[0]];
}

// Add metric road geometry + markings to an arm. Coords are [lng, lat].
// `arm.bearing` points outward from center toward the arm's outer end. Arms are
// straight and radial, so everything is parametrised by distance-from-center along
// the bearing axis, with signed lateral offset perpendicular (+ = bearing+90 side).
function decorateArm(center, arm, radiusKm) {
  const c = center.geometry.coordinates;
  const wM = arm.widthM;
  const half = wM / 2;
  const onAxis = km => dest(c, km, arm.bearing);
  const lat = (pt, m) => offsetAlong(pt, m / 1000, arm.bearing + 90); // signed metres across road

  const entryDistKm = turf.distance(turf.point(c), turf.point(arm.entryPoint), { units: 'kilometers' });
  const legLenKm = Math.max(entryDistKm - radiusKm, wM / 1000);

  // Asphalt ribbon — straight, from under the ring disc out to the entry point.
  arm.approachRoad = offsetRibbon([arm.entryPoint, onAxis(radiusKm * 0.82)], half);

  // Landscaped median down the centre. Cars pass on both sides; the sim keeps them off
  // it. Nose pinched toward the circle, widening outward — a real splitter/refuge.
  const medHalf = Math.max(wM * 0.09, 0.7);
  const medNoseKm = radiusKm + wM * 0.2 / 1000;
  const medTailKm = radiusKm + legLenKm * 0.55;
  const steps = 5;
  const spine = [];
  for (let i = 0; i <= steps; i++) spine.push(onAxis(medNoseKm + (medTailKm - medNoseKm) * i / steps));
  const body = offsetRibbon(spine, medHalf);
  arm.splitter = [spine[0], ...body.slice(1)]; // pinch nose at the circle

  // Crosswalk — white zebra bars across the full road, set back from the ring edge.
  const cwKm = radiusKm + Math.min(Math.max(wM * 1.4, 3) / 1000, legLenKm * 0.7);
  const cwCenter = onAxis(cwKm);
  const barLenKm = wM * 0.5 / 1000;
  const nBars = Math.max(5, Math.round(wM / 1.6));
  arm.crosswalk = [];
  for (let i = 0; i < nBars; i++) {
    const off = -half + (wM * i) / (nBars - 1);
    const bc = lat(cwCenter, off);
    arm.crosswalk.push([dest(bc, barLenKm, arm.bearing), dest(bc, barLenKm, arm.bearing + 180)]);
  }

  // Yield "shark teeth" across the entry lane (bearing-90 side) at the ring edge.
  const yCenter = onAxis(radiusKm + wM * 0.25 / 1000);
  const toothKm = wM * 0.10 / 1000;
  const nTeeth = 4;
  arm.yieldTeeth = [];
  for (let i = 0; i < nTeeth; i++) {
    const base = lat(yCenter, -half * 0.5 - i * wM * 0.11);
    arm.yieldTeeth.push([
      dest(base, toothKm, arm.bearing + 90),
      dest(base, toothKm, arm.bearing - 90),
      dest(base, toothKm * 2, arm.bearing + 180), // tip toward oncoming circle traffic
    ]);
  }
}

// Offset a point by `meters` (signed) along a bearing.
function offsetAlong(coords, meters, bearing) {
  if (meters === 0) return coords;
  return dest(coords, Math.abs(meters) / 1000, meters < 0 ? bearing + 180 : bearing);
}

// Find where roads actually cross inside the selection — that's the natural roundabout center.
// Falls back to polygon centroid if no intersections are found.
function findBestCenter(polygon, roads) {
  const inArea = roads.features.filter(r => {
    try { return turf.booleanIntersects(r, polygon); } catch (_) { return false; }
  });

  const pts = [];
  for (let i = 0; i < inArea.length; i++) {
    for (let j = i + 1; j < inArea.length; j++) {
      try {
        const hits = turf.lineIntersect(inArea[i], inArea[j]);
        for (const pt of hits.features) {
          try {
            if (turf.booleanWithin(pt, polygon)) pts.push(pt.geometry.coordinates);
          } catch (_) {}
        }
      } catch (_) {}
    }
  }

  if (pts.length === 0) return turf.centroid(polygon);

  // Average of all intersection points — converges on the actual junction
  const lng = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return turf.point([lng, lat]);
}

// Find arms (entry point on the selection boundary + bearing + road class).
// circlePoint/curvePoints are filled in later, once the radius is known.
function findArms(center, polygon, roads) {
  let boundary;
  try { boundary = turf.polygonToLine(polygon); } catch (_) { return []; }

  const arms = [];
  for (const road of roads.features) {
    try {
      if (!turf.booleanIntersects(road, polygon)) continue;
      const intersections = turf.lineIntersect(road, boundary);
      for (const pt of intersections.features) {
        arms.push({
          entryPoint: pt.geometry.coordinates,
          bearing: turf.bearing(center, pt),
          highway: road.properties.highway,
          trafficVolume: TRAFFIC_BY_HIGHWAY[road.properties.highway] ?? 200,
        });
      }
    } catch (_) {}
  }

  return deduplicateArms(arms, 20);
}

function defaultArms(center) {
  return [0, 90, 180, 270].map(bearing => ({
    entryPoint: turf.destination(center, 0.06, bearing, { units: 'kilometers' }).geometry.coordinates,
    bearing,
    highway: 'primary',
    trafficVolume: 600,
  }));
}

function deduplicateArms(arms, minDeg) {
  const result = [];
  for (const arm of arms) {
    const tooClose = result.some(a => {
      const diff = Math.abs(a.bearing - arm.bearing);
      return Math.min(diff, 360 - diff) < minDeg;
    });
    if (!tooClose) result.push(arm);
  }
  return result;
}

// Self-check for the ribbon primitive — call __check() from a console to verify.
export function __check() {
  const line = [[0, 0], [0, 0.001], [0, 0.002]]; // 3 pts heading north
  const ring = offsetRibbon(line, 5);
  console.assert(ring.length === 2 * line.length + 1, 'ribbon should be 2N+1 (closed)');
  console.assert(
    ring[0][0] !== ring[ring.length - 1 - line.length][0],
    'left and right edges should differ in lng'
  );
  // lateral-offset handedness: +90 must move east (+lng) — entry/exit lanes depend on it
  console.assert(offsetAlong([0, 0], 0.001, 90)[0] > 0, 'offsetAlong +90 should move +lng (east)');
  return ring;
}
