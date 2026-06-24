import * as turf from '@turf/turf';

export const TRAFFIC_BY_HIGHWAY = {
  motorway: 1200, trunk: 1000, primary: 800, secondary: 500,
  tertiary: 300, residential: 200, unclassified: 150,
};

export function generateRoundabout(selectionFeature, roadsGeoJSON) {
  // Place center at the actual road intersection, not bbox centroid
  const center = findBestCenter(selectionFeature, roadsGeoJSON);

  const bbox = turf.bbox(selectionFeature);
  const [west, south, east, north] = bbox;
  const widthKm = turf.distance([west, south], [east, south], { units: 'kilometers' });
  const heightKm = turf.distance([west, south], [west, north], { units: 'kilometers' });
  const radiusKm = Math.min(widthKm, heightKm) * 0.30;

  const arms = findArms(center, selectionFeature, roadsGeoJSON, radiusKm);
  const finalArms = arms.length >= 2 ? arms : defaultArms(center, radiusKm);

  const circle = turf.circle(center, radiusKm, { steps: 64, units: 'kilometers' });
  const island = turf.circle(center, radiusKm * 0.3, { steps: 32, units: 'kilometers' });

  return {
    center: center.geometry.coordinates, // [lng, lat]
    radiusKm,
    arms: finalArms,
    circle,
    island,
  };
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

function findArms(center, polygon, roads, radiusKm) {
  let boundary;
  try { boundary = turf.polygonToLine(polygon); } catch (_) { return []; }

  const arms = [];
  for (const road of roads.features) {
    try {
      if (!turf.booleanIntersects(road, polygon)) continue;
      const intersections = turf.lineIntersect(road, boundary);
      for (const pt of intersections.features) {
        const bearing = turf.bearing(center, pt);
        const circleEdge = turf.destination(center, radiusKm, bearing, { units: 'kilometers' });
        const entryPoint = pt.geometry.coordinates;
        const circlePoint = circleEdge.geometry.coordinates;
        arms.push({
          entryPoint,
          circlePoint,
          bearing,
          highway: road.properties.highway,
          trafficVolume: TRAFFIC_BY_HIGHWAY[road.properties.highway] ?? 200,
          // Bezier curve waypoints for smooth tangential entry into the circle
          curvePoints: computeArmCurve(entryPoint, circlePoint, bearing),
        });
      }
    } catch (_) {}
  }

  return deduplicateArms(arms, 20);
}

function defaultArms(center, radiusKm) {
  return [0, 90, 180, 270].map(bearing => {
    const entryPt = turf.destination(center, radiusKm * 2, bearing, { units: 'kilometers' });
    const circlePt = turf.destination(center, radiusKm, bearing, { units: 'kilometers' });
    const entryPoint = entryPt.geometry.coordinates;
    const circlePoint = circlePt.geometry.coordinates;
    return {
      entryPoint,
      circlePoint,
      bearing,
      highway: 'primary',
      trafficVolume: 600,
      curvePoints: computeArmCurve(entryPoint, circlePoint, bearing),
    };
  });
}

// Quadratic bezier that curves each approach arm to enter the circle tangentially.
// For a CCW roundabout, vehicles yield-and-merge by curving to the right just before entry.
// The control point is offset 35% of the arm length to the right of the approach direction.
function computeArmCurve(entryPoint, circlePoint, bearing, steps = 14) {
  const mid = turf.midpoint(turf.point(entryPoint), turf.point(circlePoint));
  const armKm = turf.distance(turf.point(entryPoint), turf.point(circlePoint), { units: 'kilometers' });
  // Right of approach (CCW entry): bearing - 90
  const ctrl = turf.destination(mid, armKm * 0.35, bearing - 90, { units: 'kilometers' });
  const p1 = ctrl.geometry.coordinates;

  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    points.push([
      u * u * entryPoint[0] + 2 * u * t * p1[0] + t * t * circlePoint[0],
      u * u * entryPoint[1] + 2 * u * t * p1[1] + t * t * circlePoint[1],
    ]);
  }
  return points;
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
