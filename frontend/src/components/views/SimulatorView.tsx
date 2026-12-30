import React, { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FlaskConical, Play } from 'lucide-react';
import { api } from '../../services/api';

export const SimulatorView: React.FC = () => {
  const [amount, setAmount] = useState(100000);
  const [mules, setMules] = useState(5);
  const [halfLife, setHalfLife] = useState(4.5);
  const [timelyH, setTimelyH] = useState(1.5);
  const [delayedH, setDelayedH] = useState(8.0);
  const [strategy, setStrategy] = useState('hybrid_priority_freeze');
  const [seed] = useState(42);
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  const runSim = async () => {
    const res = await api.runSimulation({
      initial_fraud_amount: amount,
      num_mules: mules,
      dissipation_half_life_hours: halfLife,
      timely_delay_hours: timelyH,
      delayed_delay_hours: delayedH,
      strategy,
      seed,
    });
    setData(res);
  };

  useEffect(() => {
    runSim();
  }, []);

  const outcomes = (data?.outcomes as Record<string, number> | undefined) || {};
  const timingScenarios = (data?.timing_scenarios as { label: string; delay_hours: number; simulated_preserved: number; simulated_preserved_pct: number }[] | undefined) || [];
  const curve = (data?.timeline_curve as Record<string, unknown>[] | undefined) || [];
  const comparisons = (data?.strategies_comparison as Record<string, unknown>[] | undefined) || [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 text-xs text-cyan-200 flex items-center justify-between">
        <span>
          <strong className="uppercase">Synthetic Simulation Mode:</strong> All recovery figures below are simulated with reproducible random seed ({seed}).
        </span>
        <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono text-[10px]">SIMULATED</span>
      </div>

      {/* Controls */}
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 items-end">
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Initial Fraud ($)</label>
          <input type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Mule Count</label>
          <input type="number" value={mules} onChange={(e) => setMules(Number(e.target.value))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Half-Life (hrs)</label>
          <input type="number" step="0.5" value={halfLife} onChange={(e) => setHalfLife(Number(e.target.value))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Timely Delay (h)</label>
          <input type="number" step="0.5" value={timelyH} onChange={(e) => setTimelyH(Number(e.target.value))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Delayed (h)</label>
          <input type="number" step="0.5" value={delayedH} onChange={(e) => setDelayedH(Number(e.target.value))} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white" />
        </div>
        <div>
          <label className="block text-[11px] text-slate-400 mb-1">Strategy</label>
          <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">
            <option value="hybrid_priority_freeze">Hybrid Priority</option>
            <option value="freeze_hub_first">Freeze Hub First</option>
            <option value="freeze_high_velocity_mules">High Velocity Mules</option>
            <option value="freeze_exit_nodes">Freeze Exit Nodes</option>
          </select>
        </div>
        <button onClick={runSim} className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer">
          <Play className="w-3.5 h-3.5" /> Simulate
        </button>
      </div>

      {/* Timing Preset Comparison (Immediate, 30m, 2h, 24h) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {timingScenarios.map((ts) => (
          <button
            key={ts.label}
            onClick={() => {
              setTimelyH(ts.delay_hours);
              runSim();
            }}
            className="rounded-xl border border-slate-700/60 bg-[#0b1120] hover:border-emerald-500/50 p-4 text-left transition cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">{ts.label}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-mono">SIMULATED</span>
            </div>
            <div className="text-lg font-bold text-emerald-400 mt-1.5">
              ${ts.simulated_preserved.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">{ts.simulated_preserved_pct}% preserved</div>
          </button>
        ))}
      </div>

      {/* Outcomes */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Timely Simulated Preserved</div>
          <div className="text-xl font-bold text-emerald-400 mt-1">
            ${(outcomes.timely_simulated_preserved ?? 0).toLocaleString()} ({outcomes.timely_preserved_pct ?? 0}%)
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Delayed Simulated Preserved</div>
          <div className="text-xl font-bold text-amber-300 mt-1">
            ${(outcomes.delayed_simulated_preserved ?? 0).toLocaleString()} ({outcomes.delayed_preserved_pct ?? 0}%)
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Timely Advantage</div>
          <div className="text-xl font-bold text-cyan-400 mt-1">
            +${(outcomes.timely_advantage_over_delayed ?? 0).toLocaleString()}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0b1120] p-5">
          <h4 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-emerald-400" /> Simulated Fund Preservation Over Intervention Delay (Hours)
          </h4>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="hour" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="freeze_hub_first" stroke="#10b981" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="hybrid_priority_freeze" stroke="#06b6d4" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="freeze_exit_nodes" stroke="#f59e0b" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="no_intervention" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5">
          <h4 className="text-sm font-semibold text-white mb-3">Strategy Benchmark</h4>
          <div className="space-y-3 text-xs">
            {comparisons.map((c, i) => (
              <div key={i} className="p-3 rounded-lg bg-slate-900/60 border border-slate-800">
                <div className="font-mono text-emerald-300 font-semibold">{String(c.strategy)}</div>
                <div className="flex justify-between text-slate-300 mt-1">
                  <span>Timely: ${Number(c.timely_preserved).toLocaleString()}</span>
                  <span>{String(c.timely_recovery_rate)}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
