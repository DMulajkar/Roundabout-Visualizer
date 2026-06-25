import * as turf from '@turf/turf';

const VEHICLE_SPEED_KM_PER_S = 0.012; // ~43 km/h
const MAX_VEHICLES = 120;
export const ARM_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'];

export const TIME_PERIODS = [
  { id: 'current',      label: 'Current',  sub: 'live / base',  multiplier: 1.0  },
  { id: 'morning_rush', label: 'AM Rush',  sub: '7–9 AM',       multiplier: 1.6  },
  { id: 'midday',       label: 'Midday',   sub: '10 AM–3 PM',   multiplier: 0.8  },
  { id: 'evening_rush', label: 'PM Rush',  sub: '4–7 PM',       multiplier: 1.5  },
  { id: 'night',        label: 'Night',    sub: '9 PM–6 AM',    multiplier: 0.25 },
  { id: 'weekend',      label: 'Weekend',  sub: 'Sat–Sun',      multiplier: 0.85 },
];

export class Simulation {
  constructor(roundaboutData, onUpdate, onStatsUpdate) {
    this.rb = roundaboutData;
    this.onUpdate = onUpdate;
    this.onStatsUpdate = onStatsUpdate;
    this.vehicles = [];
    this.completed = 0;
    this.totalDelay = 0;
    this.running = false;
    this.speed = 1;
    this._raf = null;
    this._lastTime = null;
    this._startTime = null;
    this._accumulators = roundaboutData.arms.map(() => 0);
    this._statsInterval = null;
    this._timeMult = 1;
  }

  start() {
    if (this.running) return;
    this.running = true;
    if (!this._startTime) this._startTime = performance.now();
    this._lastTime = performance.now();
    this._loop();
    this._statsInterval = setInterval(() => this._emitStats(), 500);
  }

  pause() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    clearInterval(this._statsInterval);
  }

  reset() {
    this.pause();
    this.vehicles = [];
    this.completed = 0;
    this.totalDelay = 0;
    this._startTime = null;
    this._accumulators = this.rb.arms.map(() => 0);
    this.onUpdate([]);
  }

  setSpeed(s) { this.speed = s; }

  setTimePeriod(multiplier) { this._timeMult = multiplier; }

  // Returns { pos: [lng, lat], segFrom: [lng, lat], segTo: [lng, lat] }
  getPositionAndHeading(vehicle) {
    const traveled = vehicle.progress * vehicle.path.totalLen;
    for (const seg of vehicle.path.segments) {
      if (traveled <= seg.cumLen) {
        const t = seg.len > 0 ? (traveled - (seg.cumLen - seg.len)) / seg.len : 0;
        return {
          pos: [
            seg.from[0] + t * (seg.to[0] - seg.from[0]),
            seg.from[1] + t * (seg.to[1] - seg.from[1]),
          ],
          segFrom: seg.from,
          segTo: seg.to,
        };
      }
    }
    const last = vehicle.path.segments.at(-1);
    return { pos: last.to, segFrom: last.from, segTo: last.to };
  }

  _emitStats() {
    if (!this.onStatsUpdate || !this._startTime) return;
    const elapsedHours = (performance.now() - this._startTime) / 3_600_000;
    this.onStatsUpdate({
      throughput: elapsedHours > 0 ? Math.round(this.completed / elapsedHours) : 0,
      avgDelay: this.completed > 0 ? (this.totalDelay / this.completed).toFixed(1) : '—',
      activeVehicles: this.vehicles.length,
    });
  }

  _loop() {
    if (!this.running) return;
    const now = performance.now();
    const dt = Math.min((now - this._lastTime) / 1000, 0.1) * this.speed;
    this._lastTime = now;

    this._spawn(dt);
    this._update(dt);
    this.onUpdate([...this.vehicles]);
    this._raf = requestAnimationFrame(() => this._loop());
  }

  _spawn(dt) {
    if (this.vehicles.length >= MAX_VEHICLES) return;
    this.rb.arms.forEach((arm, i) => {
      this._accumulators[i] += (arm.trafficVolume * this._timeMult / 3600) * dt;
      while (this._accumulators[i] >= 1 && this.vehicles.length < MAX_VEHICLES) {
        this._accumulators[i] -= 1;
        this.vehicles.push(this._makeVehicle(i));
      }
    });
  }

  _makeVehicle(entryIdx) {
    let exitIdx;
    do { exitIdx = Math.floor(Math.random() * this.rb.arms.length); }
    while (exitIdx === entryIdx && this.rb.arms.length > 1);

    return {
      id: Math.random().toString(36).slice(2),
      path: this._buildPath(this.rb.arms[entryIdx], this.rb.arms[exitIdx]),
      progress: 0,
      spawnTime: performance.now(),
      color: ARM_COLORS[entryIdx % ARM_COLORS.length],
    };
  }

  _buildPath(entryArm, exitArm) {
    const { center, radiusKm } = this.rb;
    const laneKm = this.rb.circulatoryRadiusKm ?? radiusKm; // drive in the lane, not on the curb
    const roadWidthM = this.rb.roadWidthM ?? 9;
    const eB = entryArm.bearing, xB = exitArm.bearing;
    const arc = buildArc(center, laneKm, eB, xB, 28);

    // Cars travel in lanes offset from the centerline, NOT on it — the centerline is
    // where the landscaped median sits. Entry = right of inbound travel (bearing-90);
    // exit = right of outbound travel (bearing+90). Opposite sides => never on the median.
    const d = (from, km, brng) => turf.destination(turf.point(from), km, brng, { units: 'kilometers' }).geometry.coordinates;
    const q = (roadWidthM * 0.24) / 1000; // lane-centre offset
    const entryOuter = d(entryArm.entryPoint, q, eB - 90);
    const entryRing = d(d(center, radiusKm * 0.92, eB), q, eB - 90);
    const exitRing = d(d(center, radiusKm * 0.92, xB), q, xB + 90);
    const exitOuter = d(exitArm.entryPoint, q, xB + 90);

    const waypoints = [
      entryOuter, entryRing,
      ...arc,                   // circulate
      exitRing, exitOuter,
    ];

    let totalLen = 0;
    const segments = [];
    for (let i = 1; i < waypoints.length; i++) {
      const dx = waypoints[i][0] - waypoints[i - 1][0];
      const dy = waypoints[i][1] - waypoints[i - 1][1];
      const len = Math.hypot(dx, dy);
      totalLen += len;
      segments.push({ from: waypoints[i - 1], to: waypoints[i], len, cumLen: totalLen });
    }
    return { segments, totalLen };
  }

  _update(dt) {
    // speed already baked into dt from _loop
    const degPerFrame = VEHICLE_SPEED_KM_PER_S * dt / 111.32;
    const done = [];

    for (const v of this.vehicles) {
      v.progress += degPerFrame / v.path.totalLen;
      if (v.progress >= 1) {
        this.completed++;
        this.totalDelay += (performance.now() - v.spawnTime) / 1000;
        done.push(v.id);
      }
    }
    if (done.length) this.vehicles = this.vehicles.filter(v => !done.includes(v.id));
  }
}

function buildArc(center, radiusKm, startBearing, endBearing, steps) {
  // counterclockwise = decreasing compass bearing
  let span = (startBearing - endBearing + 360) % 360;
  if (span < 5) span = 350;
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const b = (startBearing - (span * i / steps) + 720) % 360;
    const pt = turf.destination(center, radiusKm, b, { units: 'kilometers' });
    points.push(pt.geometry.coordinates);
  }
  return points;
}
