import React, { useEffect, useState } from 'react';
import { TrendingUp, Play } from 'lucide-react';
import { api } from '../../services/api';

export const PredictiveView: React.FC = () => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    try {
      const res = await api.trainPredictive();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    run();
  }, []);

  const preds = (data?.predictions as Record<string, unknown>[] | undefined) || [];
  const gnn = (data?.gnn_high_risk_accounts as Record<string, unknown>[] | undefined) || [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-cyan-400" /> Predictive AI (LSTM Sequence + GNN Propagation)
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Sequence Backend: <code className="text-emerald-300">{String(data?.model_backend || '—')}</code> • GNN Backend:{' '}
            <code className="text-cyan-300">{String(data?.gnn_backend || '—')}</code> • Cutoff Step: {String(data?.chronological_cutoff_step ?? '—')}
          </p>
        </div>
        <button
          onClick={run}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" /> {loading ? 'Running...' : 'Run Predictive Models'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0b1120] p-5 overflow-x-auto">
          <h4 className="text-sm font-semibold text-white mb-3">Estimated Next-Step Dissipation & Uncertainty</h4>
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 pr-3">Account</th>
                <th className="py-2 pr-3">Dissipation Prob</th>
                <th className="py-2 pr-3">95% Confidence Band</th>
                <th className="py-2 pr-3">Est. Next Outflow</th>
                <th className="py-2">Tag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {preds.slice(0, 15).map((p, i) => (
                <tr key={i} className="text-slate-300">
                  <td className="py-2 pr-3 font-mono">{String(p.account)}</td>
                  <td className="py-2 pr-3 font-bold text-amber-300">{Number(p.dissipation_probability).toFixed(3)}</td>
                  <td className="py-2 pr-3 font-mono text-slate-400">
                    [{(p.confidence_band as number[])[0]} – {(p.confidence_band as number[])[1]}]
                  </td>
                  <td className="py-2 pr-3">${Number(p.estimated_next_outflow).toLocaleString()}</td>
                  <td className="py-2">
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px]">ESTIMATED</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5">
          <h4 className="text-sm font-semibold text-white mb-3">GNN Structural Propagation Risk</h4>
          <div className="space-y-2 text-xs">
            {gnn.slice(0, 12).map((g, i) => (
              <div key={i} className="flex items-center justify-between p-2 rounded bg-slate-900/60 border border-slate-800">
                <span className="font-mono text-slate-200">{String(g.account)}</span>
                <span className="font-semibold text-rose-400">{Number(g.gnn_propagation_risk).toFixed(3)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
