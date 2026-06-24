export default function StatsPanel({ stats, simRunning, simSpeed, arms, onStart, onPause, onReset, onSpeedChange }) {
  return (
    <div className="w-60 bg-gray-900 border-l border-gray-700 flex flex-col p-5 gap-5 shrink-0">
      <h2 className="text-xs font-bold text-gray-400 uppercase tracking-widest">Simulation</h2>

      <div className="grid grid-cols-1 gap-2">
        <StatCard label="Throughput" value={stats.throughput} unit="veh / hr" accent="text-green-400" />
        <StatCard label="Avg Delay" value={stats.avgDelay} unit="seconds" accent="text-yellow-400" />
        <StatCard label="Active Vehicles" value={stats.activeVehicles} unit="on road" accent="text-blue-400" />
      </div>

      <div className="flex gap-2">
        <button
          onClick={simRunning ? onPause : onStart}
          className={`flex-1 rounded-xl py-2 text-sm font-medium transition-colors ${
            simRunning
              ? 'bg-yellow-600 hover:bg-yellow-500 text-white'
              : 'bg-green-600 hover:bg-green-500 text-white'
          }`}
        >
          {simRunning ? 'Pause' : 'Start'}
        </button>
        <button
          onClick={onReset}
          className="flex-1 rounded-xl py-2 text-sm font-medium bg-gray-700 hover:bg-gray-600 text-white transition-colors"
        >
          Reset
        </button>
      </div>

      <div>
        <div className="flex justify-between text-xs text-gray-400 mb-2">
          <span>Simulation Speed</span>
          <span className="text-white font-medium">{simSpeed}×</span>
        </div>
        <input
          type="range"
          min="0.5"
          max="4"
          step="0.5"
          value={simSpeed}
          onChange={e => onSpeedChange(Number(e.target.value))}
          className="w-full accent-indigo-500 cursor-pointer"
        />
        <div className="flex justify-between text-xs text-gray-600 mt-1">
          <span>0.5×</span>
          <span>4×</span>
        </div>
      </div>

      {arms?.length > 0 && (
        <div className="mt-auto">
          <div className="text-xs text-gray-500 mb-2 uppercase tracking-wider">Input Volume / Arm</div>
          <div className="flex flex-col gap-1">
            {arms.map((arm, i) => (
              <div key={i} className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ARM_COLORS[i % ARM_COLORS.length] }} />
                  <span className="text-gray-400 capitalize">{arm.highway}</span>
                </div>
                <span className="text-white font-semibold tabular-nums">{arm.trafficVolume} veh/hr</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, unit, accent }) {
  return (
    <div className="bg-gray-800 rounded-xl p-3">
      <div className={`text-2xl font-bold ${accent}`}>{value}</div>
      <div className="text-xs text-gray-400 mt-0.5">
        {label} <span className="text-gray-600">· {unit}</span>
      </div>
    </div>
  );
}

const ARM_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#ec4899'];
