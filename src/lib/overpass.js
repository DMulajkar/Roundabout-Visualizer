const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

export async function fetchRoadsInBbox([south, west, north, east]) {
  const query = `[out:json][timeout:25];way[highway~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified)$"](${south},${west},${north},${east});out geom;`;
  const res = await fetch(OVERPASS_URL, {
    method: 'POST',
    body: `data=${encodeURIComponent(query)}`,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  if (!res.ok) throw new Error(`Road data fetch failed (${res.status}). Try again in a few seconds.`);
  const data = await res.json();
  return osmToGeoJSON(data);
}

function osmToGeoJSON(data) {
  const features = (data.elements || [])
    .filter(el => el.type === 'way' && el.geometry?.length >= 2)
    .map(el => ({
      type: 'Feature',
      properties: { highway: el.tags?.highway ?? 'unclassified', name: el.tags?.name ?? null },
      geometry: {
        type: 'LineString',
        coordinates: el.geometry.map(pt => [pt.lon, pt.lat]),
      },
    }));
  return { type: 'FeatureCollection', features };
}
