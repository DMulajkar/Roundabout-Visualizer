import { useState, useRef, useCallback } from 'react';
import * as turf from '@turf/turf';
import MapView from './components/MapView';
import Sidebar from './components/Sidebar';
import StatsPanel from './components/StatsPanel';
import { fetchRoadsInBbox } from './lib/overpass';
import { generateRoundabout } from './lib/roundabout';
import { enrichArmsWithTraffic } from './lib/traffic';
import { TIME_PERIODS } from './lib/simulation';

export default function App() {
  const [step, setStep] = useState('draw');
  const [selection, setSelection] = useState(null);
  const [roads, setRoads] = useState(null);
  const [roundaboutData, setRoundaboutData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [simRunning, setSimRunning] = useState(false);
  const [simSpeed, setSimSpeed] = useState(1);
  const [timePeriodId, setTimePeriodId] = useState('current');
  const [stats, setStats] = useState({ throughput: 0, avgDelay: '—', activeVehicles: 0 });
  const mapViewRef = useRef(null);

  const handleSelectionComplete = useCallback((geoJSON) => {
    setSelection(geoJSON);
    setRoads(null);
    setRoundaboutData(null);
    setStep('generate');
    setSimRunning(false);
    setError(null);
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!selection) return;
    setLoading(true);
    setError(null);
    try {
      const [west, south, east, north] = turf.bbox(selection);
      const fetchedRoads = await fetchRoadsInBbox([south, west, north, east]);
      setRoads(fetchedRoads);
      const rbData = generateRoundabout(selection, fetchedRoads);
      const enrichedArms = await enrichArmsWithTraffic(rbData.arms);
      setRoundaboutData({ ...rbData, arms: enrichedArms });
      setStep('simulate');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [selection]);

  const handleClear = useCallback(() => {
    mapViewRef.current?.resetSim();
    mapViewRef.current?.clearMap();
    setStep('draw');
    setSelection(null);
    setRoads(null);
    setRoundaboutData(null);
    setSimRunning(false);
    setError(null);
    setStats({ throughput: 0, avgDelay: '—', activeVehicles: 0 });
  }, []);

  const handleSimStart = useCallback(() => {
    mapViewRef.current?.startSim();
    setSimRunning(true);
  }, []);

  const handleSimPause = useCallback(() => {
    mapViewRef.current?.pauseSim();
    setSimRunning(false);
  }, []);

  const handleSimReset = useCallback(() => {
    mapViewRef.current?.resetSim();
    setSimRunning(false);
    setStats({ throughput: 0, avgDelay: '—', activeVehicles: 0 });
  }, []);

  const handleSpeedChange = useCallback((speed) => {
    setSimSpeed(speed);
    mapViewRef.current?.setSimSpeed(speed);
  }, []);

  const handleTimePeriodChange = useCallback((id) => {
    setTimePeriodId(id);
    const period = TIME_PERIODS.find(p => p.id === id);
    mapViewRef.current?.setTimePeriod(period?.multiplier ?? 1);
  }, []);

  return (
    <div className="flex h-screen bg-gray-900 text-white overflow-hidden">
      <Sidebar
        step={step}
        loading={loading}
        error={error}
        onGenerate={handleGenerate}
        onClear={handleClear}
      />

      <div className="flex-1 relative min-w-0">
        <MapView
          ref={mapViewRef}
          selection={selection}
          roads={roads}
          roundaboutData={roundaboutData}
          onSelectionComplete={handleSelectionComplete}
          onStatsUpdate={setStats}
        />
      </div>

      {roundaboutData && (
        <StatsPanel
          stats={stats}
          simRunning={simRunning}
          simSpeed={simSpeed}
          arms={roundaboutData.arms}
          timePeriodId={timePeriodId}
          onTimePeriodChange={handleTimePeriodChange}
          onStart={handleSimStart}
          onPause={handleSimPause}
          onReset={handleSimReset}
          onSpeedChange={handleSpeedChange}
        />
      )}
    </div>
  );
}
