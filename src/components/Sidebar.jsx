export default function Sidebar({ step, loading, error, onGenerate, onClear }) {
  const steps = [
    {
      id: 'draw',
      num: 1,
      label: 'Draw Area',
      desc: 'Use the rectangle or polygon tool on the map to mark the eminent domain area.',
    },
    {
      id: 'generate',
      num: 2,
      label: 'Generate Roundabout',
      desc: 'Fetch road data from OpenStreetMap and fit a roundabout to the selected area.',
    },
    {
      id: 'simulate',
      num: 3,
      label: 'Simulate Traffic',
      desc: 'Animate vehicles through the roundabout and view live traffic stats.',
    },
  ];

  const stepIndex = steps.findIndex(s => s.id === step);

  return (
    <div className="w-72 bg-gray-900 border-r border-gray-700 flex flex-col p-5 gap-5 shrink-0">
      <div>
        <h1 className="text-lg font-bold text-white tracking-tight">Roundabout Designer</h1>
        <p className="text-xs text-gray-400 mt-1">Plan and simulate roundabout conversions</p>
      </div>

      <div className="flex flex-col gap-2">
        {steps.map((s, i) => {
          const done = i < stepIndex;
          const active = s.id === step;
          return (
            <div
              key={s.id}
              className={`rounded-xl p-3 border transition-all ${
                active
                  ? 'border-indigo-500 bg-indigo-950/60'
                  : done
                  ? 'border-gray-600 bg-gray-800/40'
                  : 'border-gray-700/50 bg-gray-800/10 opacity-40'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    done
                      ? 'bg-green-500 text-white'
                      : active
                      ? 'bg-indigo-500 text-white'
                      : 'bg-gray-700 text-gray-400'
                  }`}
                >
                  {done ? '✓' : s.num}
                </span>
                <span
                  className={`text-sm font-medium ${
                    active ? 'text-white' : done ? 'text-gray-300' : 'text-gray-500'
                  }`}
                >
                  {s.label}
                </span>
              </div>
              {active && <p className="text-xs text-gray-400 mt-2 ml-8.5 leading-relaxed">{s.desc}</p>}
            </div>
          );
        })}
      </div>

      {step === 'generate' && (
        <button
          onClick={onGenerate}
          disabled={loading}
          className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800 disabled:cursor-not-allowed text-white rounded-xl py-2.5 px-4 text-sm font-medium transition-colors"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <span className="animate-spin">⟳</span> Loading road data…
            </span>
          ) : (
            'Generate Roundabout'
          )}
        </button>
      )}

      {error && (
        <div className="bg-red-950/50 border border-red-700/60 rounded-xl p-3 text-xs text-red-300 leading-relaxed">
          {error}
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <div className="text-xs text-gray-600 leading-relaxed">
          Road data from{' '}
          <a
            href="https://www.openstreetmap.org"
            target="_blank"
            rel="noreferrer"
            className="text-gray-400 hover:text-white transition-colors"
          >
            OpenStreetMap
          </a>
          . Traffic volumes estimated by road classification.
        </div>
        {step !== 'draw' && (
          <button
            onClick={onClear}
            className="w-full rounded-xl py-2 px-4 text-sm font-medium border border-gray-600 text-gray-400 hover:border-red-500 hover:text-red-400 hover:bg-red-950/20 transition-colors"
          >
            Clear &amp; Start Over
          </button>
        )}
      </div>
    </div>
  );
}
