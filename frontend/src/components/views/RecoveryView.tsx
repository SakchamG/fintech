import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, Target } from 'lucide-react';
import { api } from '../../services/api';

export const RecoveryView: React.FC = () => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.prioritizeRecovery();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const ranked = (data?.ranked_accounts as Record<string, unknown>[] | undefined) || [];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-amber-200">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
          <div>
            <span className="font-semibold">Advisory Prioritisation Only:</span> {String(data?.advisory_notice || 'Human approval required before any freeze action.')}
          </div>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Recompute
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Ranked Accounts</div>
          <div className="text-xl font-bold text-white mt-1">{String(data?.total_ranked_accounts ?? 0)}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Observed Net At Risk <span className="text-emerald-400">(OBSERVED)</span></div>
          <div className="text-xl font-bold text-emerald-400 mt-1">${Number(data?.total_observed_net_at_risk ?? 0).toLocaleString()}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-4">
          <div className="text-xs text-slate-400">Estimated Recoverable <span className="text-cyan-400">(ESTIMATED)</span></div>
          <div className="text-xl font-bold text-cyan-400 mt-1">${Number(data?.total_estimated_recoverable ?? 0).toLocaleString()}</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 overflow-x-auto">
        <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
          <Target className="w-4 h-4 text-emerald-400" /> Recovery Priority Ranking
        </h4>
        <table className="w-full text-xs text-left">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 pr-3">Account</th>
              <th className="py-2 pr-3">Priority</th>
              <th className="py-2 pr-3">Tier</th>
              <th className="py-2 pr-3">Observed Net</th>
              <th className="py-2 pr-3">Est. Recoverable</th>
              <th className="py-2 pr-3">Move Risk</th>
              <th className="py-2 pr-3">Evidence</th>
              <th className="py-2">Rationale</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {ranked.map((r, i) => (
              <tr key={i} className="text-slate-300 align-top">
                <td className="py-2.5 pr-3 font-mono font-semibold">{String(r.account)}</td>
                <td className="py-2.5 pr-3 font-bold text-emerald-400">{Number(r.priority_score).toFixed(1)}</td>
                <td className="py-2.5 pr-3">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    r.tier === 'CRITICAL' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
                  }`}>
                    {String(r.tier)}
                  </span>
                </td>
                <td className="py-2.5 pr-3">${Number(r.observed_net_balance).toLocaleString()}</td>
                <td className="py-2.5 pr-3 text-cyan-300">${Number(r.estimated_recoverable_amount).toLocaleString()}</td>
                <td className="py-2.5 pr-3">{Number(r.movement_risk).toFixed(2)}</td>
                <td className="py-2.5 pr-3">{Number(r.evidence_strength).toFixed(2)}</td>
                <td className="py-2.5 text-slate-400 max-w-md">{String(r.rationale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
