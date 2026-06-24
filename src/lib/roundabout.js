import * as turf from '@turf/turf';

export const TRAFFIC_BY_HIGHWAY = {
  motorway: 1200, trunk: 1000, primary: 800, secondary: 500,
  tertiary: 300, residential: 200, unclassified: 150,
};

export function generateRoundabout(selectionFeature, roadsGeoJSON) {
  const center = turf.centroid(selectionFeature);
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

function findArms(center, polygon, roads, radiusKm) {
  let boundary;
  try {
    boundary = turf.polygonToLine(polygon);
  } catch (_) {
    return [];
  }

  const arms = [];
  for (const road of roads.features) {
    try {
      if (!turf.booleanIntersects(road, polygon)) continue;
      const intersections = turf.lineIntersect(road, boundary);
      for (const pt of intersections.features) {
        const bearing = turf.bearing(center, pt);
        const circleEdge = turf.destination(center, radiusKm, bearing, { units: 'kilometers' });
        arms.push({
          entryPoint: pt.geometry.coordinates,
          circlePoint: circleEdge.geometry.coordinates,
          bearing,
          highway: road.properties.highway,
          trafficVolume: TRAFFIC_BY_HIGHWAY[road.properties.highway] ?? 200,
        });
      }
    } catch (_) { /* skip invalid geometries */ }
  }

  return deduplicateArms(arms, 20);
}

function defaultArms(center, radiusKm) {
  return [0, 90, 180, 270].map(bearing => {
    const entryPt = turf.destination(center, radiusKm * 2, bearing, { units: 'kilometers' });
    const circlePt = turf.destination(center, radiusKm, bearing, { units: 'kilometers' });
    return {
      entryPoint: entryPt.geometry.coordinates,
      circlePoint: circlePt.geometry.coordinates,
      bearing,
      highway: 'primary',
      trafficVolume: 600,
    };
  });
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
