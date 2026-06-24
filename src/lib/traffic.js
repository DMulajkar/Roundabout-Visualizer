import { TRAFFIC_BY_HIGHWAY } from './roundabout';

const TOMTOM_BASE = 'https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json';
const KEY = import.meta.env.VITE_TOMTOM_KEY;

// Enrich each arm with real traffic volume from TomTom, falling back to OSM estimates.
export async function enrichArmsWithTraffic(arms) {
  console.log('Enriching arms with traffic. TomTom key:', KEY ? 'present' : 'missing');
  if (!KEY) {
    console.warn('No TomTom key configured — using OSM estimates');
    return arms;
  }
  return Promise.all(arms.map(async arm => {
    const volume = await fetchVolume(arm);
    return volume !== null ? { ...arm, trafficVolume: volume } : arm;
  }));
}

async function fetchVolume(arm) {
  const [lng, lat] = arm.entryPoint;
  const url = `${TOMTOM_BASE}?key=${KEY}&point=${lat},${lng}&unit=KMPH`;
  try {
    console.log('Fetching TomTom traffic:', url);
    const res = await fetch(url);
    if (!res.ok) {
      console.warn(`TomTom request failed (${res.status}):`, await res.text());
      return null;
    }
    const { flowSegmentData: flow } = await res.json();
    const congestion = flow.currentSpeed / flow.freeFlowSpeed;
    const base = TRAFFIC_BY_HIGHWAY[arm.highway] ?? 200;
    const vol = Math.round(base * congestion);
    console.log(`Traffic for ${arm.highway}: ${flow.currentSpeed}/${flow.freeFlowSpeed} → ${vol} veh/hr`);
    return vol;
  } catch (e) {
    console.error('TomTom fetch error:', e.message);
    return null;
  }
}
