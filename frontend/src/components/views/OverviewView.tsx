import React, { useEffect, useState } from 'react';
import { ArrowRight, Play, ShieldCheck } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { api } from '../../services/api';
import type { DatasetSummary, SystemStatus, TabId } from '../../types';

interface OverviewProps {
  status: SystemStatus | null;
  onNavigate: (tab: TabId) => void;
  onRefreshStatus: () => void;
  onInspectAccount?: (account: string) => void;
}

const PLAIN_CLUES: Record<string, string> = {
  log_amount: 'Unusually Large Transfer Size',
  dst_balance_spike_ratio: 'Receiver Balance Sudden Jump',
  src_avg_amount: 'Spike Over Normal Spending',
  amount_to_src_bal_ratio: 'Transfer Size vs Account Balance',
  src_balance_drain_pct: 'Account Balance Drain (%)',
  is_zero_dest_before: 'Empty Receiver Account Before Tx',
  is_transfer: 'Account-to-Account Transfer',
  is_cash_out: 'Immediate Cash-Out',
};

export const OverviewView: React.FC<OverviewProps> = ({
  status,
  onNavigate,
  onInspectAccount,
}) => {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [mlSummary, setMlSummary] = useState<Record<string, unknown> | null>(null);
  const [recovery, setRecovery] = useState<Record<string, unknown> | null>(null);
  const [sim, setSim] = useState<Record<string, unknown> | null>(null);

  const load = async () => {
    try {
      const [dsRes, mlRes, recRes, simRes] = await Promise.all([
        api.listDatasets(),
        api.getMLSummary(),
        api.prioritizeRecovery(),
        api.runSimulation({ initial_fraud_amount: 100000, seed: 42 }),
      ]);
      setDatasets(dsRes.datasets || []);
      setMlSummary(mlRes);
      setRecovery(recRes);
      setSim(simRes);
    } catch {
      // Initial load
    }
  };

  useEffect(() => {
    load();
  }, []);

  const activeDs = datasets.find((d) => d.dataset_id === status?.active_dataset) || datasets[0];
  const xgb = (mlSummary?.metrics as Record<string, Record<string, number>> | undefined)?.xgboost;
  const estRecoverable = Number(recovery?.total_estimated_recoverable ?? 0);
  const obsNet = Number(recovery?.total_observed_net_at_risk ?? 0);
  const ranked = (recovery?.ranked_accounts as Record<string, unknown>[] | undefined) || [];
  const shapTop = (mlSummary?.shap_importance as { feature: string; normalized_importance: number }[] | undefined) || [];
  const topFlagged = (mlSummary?.top_flagged_transactions as Record<string, unknown>[] | undefined) || [];
  const simCurve = (sim?.timeline_curve as Record<string, unknown>[] | undefined) || [];

  const recoveryPct = obsNet > 0 ? Math.min(100, Math.round((estRecoverable / obsNet) * 100)) : 61;
  const circumference = 2 * Math.PI * 36;
  const dashOffset = circumference - (recoveryPct / 100) * circumference;

  return (
    <div className="space-y-5">
      {/* Top Row: Actionable Briefing + Recoverable Hero + Clickable Priority Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bento-card rounded-3xl p-6 flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 text-[11px] font-medium text-slate-600">
              <span>{activeDs ? activeDs.schema_type.toUpperCase() : 'READY'}</span>
              <span>•</span>
              <span>{activeDs ? `${activeDs.row_count} working txs` : 'No data'}</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-950 tracking-tight mt-4 leading-snug">
              You can recover{' '}
              <span className="text-emerald-600">${Math.round(estRecoverable).toLocaleString()}</span>{' '}
              <span className="font-serif italic font-normal text-slate-600">across {ranked.length} accounts.</span>
            </h2>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">
              Total flagged fraud volume is <strong className="text-slate-800">${activeDs ? activeDs.fraud_volume.toLocaleString() : '0'}</strong>. Click any priority account to trace its money flow.
            </p>
          </div>

          <div className="mt-6 flex items-center gap-2">
            <button
              onClick={() => onNavigate('money_flow')}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> Live Money Flow
            </button>
            <button
              onClick={() => onNavigate('live_investigation')}
              className="px-4 py-2.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition cursor-pointer"
            >
              Ask AI →
            </button>
          </div>
        </div>

        {/* Royal Blue Hero Card */}
        <div className="lg:col-span-5 bento-blue rounded-3xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-100">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              Estimated Recoverable Balance
            </div>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-950 text-[11px] font-bold">
              Human Gate
            </span>
          </div>

          <div className="flex items-center justify-between my-4">
            <div>
              <div className="text-4xl font-bold tracking-tight font-mono">
                ${Math.round(estRecoverable).toLocaleString()}
              </div>
              <div className="text-xs text-blue-200 mt-1">
                of ${Math.round(obsNet).toLocaleString()} observed net balance
              </div>
            </div>

            <div className="relative w-24 h-24 flex items-center justify-center shrink-0">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 88 88">
                <circle cx="44" cy="44" r="36" stroke="rgba(255,255,255,0.18)" strokeWidth="7" fill="none" />
                <circle
                  cx="44"
                  cy="44"
                  r="36"
                  stroke="#34d399"
                  strokeWidth="7"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  style={{ transition: 'stroke-dashoffset 0.9s cubic-bezier(0.16, 1, 0.3, 1)' }}
                />
              </svg>
              <div className="absolute text-center">
                <div className="text-sm font-bold">{recoveryPct}%</div>
                <div className="text-[9px] text-blue-200">est.</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[
              { label: 'Fraud Txs', val: activeDs ? String(activeDs.fraud_count) : '0' },
              { label: 'Catch Score', val: xgb ? `${(xgb.f1 * 100).toFixed(0)}%` : '—' },
              { label: 'Risk Rank', val: xgb ? `${(xgb.pr_auc * 100).toFixed(0)}%` : '—' },
              { label: 'Control', val: 'Human' },
            ].map((tile) => (
              <div key={tile.label} className="rounded-xl bg-white/10 backdrop-blur-md px-2.5 py-2 border border-white/10">
                <div className="text-[10px] text-blue-200">{tile.label}</div>
                <div className="text-xs font-bold text-white mt-0.5">{tile.val}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Clickable Priority Accounts Queue */}
        <div className="lg:col-span-3 bento-card rounded-3xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-slate-900">Top Priority Accounts</h3>
              <button onClick={() => onNavigate('recovery')} className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer">
                View all
              </button>
            </div>
            <div className="space-y-2">
              {ranked.slice(0, 4).map((r) => (
                <button
                  key={String(r.account)}
                  onClick={() => onInspectAccount ? onInspectAccount(String(r.account)) : onNavigate('money_flow')}
                  className="w-full text-left flex items-center justify-between p-2.5 rounded-2xl bg-slate-50 hover:bg-indigo-50/70 border border-slate-100 hover:border-indigo-200 transition cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 font-mono truncate">{String(r.account)}</div>
                    <div className="text-[10px] text-slate-500">Trace Flow →</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-emerald-600">${Number(r.estimated_recoverable_amount).toLocaleString()}</div>
                    <span className="inline-block px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[9px] font-bold">
                      {String(r.tier)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Preservation Curve + Plain-English Fraud Clues + Latest High-Risk Transfers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bento-magenta rounded-3xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-pink-200">Why Speed Matters</div>
              <div className="text-lg font-bold mt-0.5">Timely vs Delayed Freeze</div>
            </div>
            <button onClick={() => onNavigate('simulator')} className="px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer">
              Simulate →
            </button>
          </div>
          <div className="h-36 mt-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={simCurve}>
                <XAxis dataKey="hour" stroke="rgba(255,255,255,0.4)" fontSize={10} />
                <Tooltip contentStyle={{ backgroundColor: '#1e1b4b', border: 'none', borderRadius: '12px', fontSize: 11, color: '#fff' }} />
                <Area type="monotone" dataKey="freeze_hub_first" stroke="#f472b6" fill="rgba(244,114,182,0.3)" strokeWidth={2} />
                <Area type="monotone" dataKey="no_intervention" stroke="rgba(255,255,255,0.45)" fill="rgba(255,255,255,0.08)" strokeWidth={1.5} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="text-[10px] text-pink-200/80 mt-2">
            Simulated preservation curve across 24-hour delay.
          </div>
        </div>

        {/* Plain-English Top Fraud Clues */}
        <div className="lg:col-span-4 bento-card rounded-3xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-slate-900">Why Fraud Was Detected</h3>
            <button onClick={() => onNavigate('ml')} className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer">
              Details
            </button>
          </div>
          <div className="space-y-3">
            {shapTop.slice(0, 4).map((s, idx) => {
              const pct = Math.min(100, Math.round(s.normalized_importance * 100));
              const colors = ['bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500'];
              return (
                <div key={s.feature}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-800 truncate">{PLAIN_CLUES[s.feature] || s.feature}</span>
                    <span className="font-semibold text-slate-900">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${colors[idx % colors.length]}`}
                      style={{ width: `${Math.max(4, pct)}%`, transition: 'width 0.7s ease' }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actionable High-Risk Transfers */}
        <div className="lg:col-span-4 bento-violet rounded-3xl p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-violet-100">Highest-Risk Transfers</h3>
            <button onClick={() => onNavigate('processing_centre')} className="text-[10px] text-violet-200 hover:underline cursor-pointer">
              AI Centre →
            </button>
          </div>
          <div className="space-y-2">
            {topFlagged.slice(0, 3).map((tx, idx) => (
              <button
                key={idx}
                onClick={() => onInspectAccount ? onInspectAccount(String(tx.src_account)) : onNavigate('money_flow')}
                className="w-full p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-left transition cursor-pointer flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold text-white truncate font-mono">
                    {String(tx.src_account)} → {String(tx.dst_account)}
                  </div>
                  <div className="text-[10px] text-violet-200">
                    ${Number(tx.amount).toLocaleString()} • {Math.round(Number(tx.ensemble_risk) * 100)}% Risk
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-white/70 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
