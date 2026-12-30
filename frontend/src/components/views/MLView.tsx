import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Play, Sparkles } from 'lucide-react';
import { api } from '../../services/api';

const FEATURE_LABELS: Record<string, string> = {
  dst_balance_spike_ratio: 'Receiver Balance Sudden Jump',
  src_avg_amount: 'Unusual Amount vs Sender History',
  amount_to_src_bal_ratio: 'Transfer Size vs Account Balance',
  src_balance_drain_pct: 'Sender Account Drain (%)',
  log_amount: 'Transaction Amount Scale',
  is_transfer: 'Account-to-Account Transfer',
  is_cash_out: 'Immediate Cash-Out',
  is_zero_dest_before: 'Empty Receiver Account Before Tx',
  hour_mod_24: 'Time of Day Pattern',
  src_tx_count: 'Sender Transfer Frequency',
  src_unique_dst: 'Fan-Out (Multiple Receivers)',
  dst_unique_src: 'Fan-In (Multiple Senders)',
  amount_vs_src_avg: 'Spike Over Normal Spending',
};

export const MLView: React.FC = () => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getMLSummary();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleTrain = async () => {
    setLoading(true);
    try {
      const res = await api.trainML();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  const metrics = (data?.metrics as Record<string, Record<string, number>> | undefined) || {};
  const metricChart = [
    { metric: 'Alert Accuracy', XGBoost: metrics.xgboost?.precision ?? 0, RandomForest: metrics.random_forest?.precision ?? 0, IsolationForest: metrics.isolation_forest?.precision ?? 0 },
    { metric: 'Fraud Caught', XGBoost: metrics.xgboost?.recall ?? 0, RandomForest: metrics.random_forest?.recall ?? 0, IsolationForest: metrics.isolation_forest?.recall ?? 0 },
    { metric: 'Overall Score', XGBoost: metrics.xgboost?.f1 ?? 0, RandomForest: metrics.random_forest?.f1 ?? 0, IsolationForest: metrics.isolation_forest?.f1 ?? 0 },
    { metric: 'Risk Ranking', XGBoost: metrics.xgboost?.pr_auc ?? 0, RandomForest: metrics.random_forest?.pr_auc ?? 0, IsolationForest: metrics.isolation_forest?.pr_auc ?? 0 },
  ];

  const shapList = (data?.shap_importance as { feature: string; normalized_importance: number }[] | undefined) || [];
  const topTxs = (data?.top_flagged_transactions as Record<string, unknown>[] | undefined) || [];

  const xgbF1 = metrics.xgboost?.f1 ?? 0;
  const xgbCm = (metrics.xgboost as unknown as { confusion_matrix?: { tn: number; fp: number; fn: number; tp: number } } | undefined)?.confusion_matrix;
  const supervisedStatus = String(data?.supervised_status || 'trained');
  const topClue = shapList[0] ? FEATURE_LABELS[shapList[0].feature] || shapList[0].feature : 'Receiver Balance Jump';

  return (
    <div className="space-y-5">
      {supervisedStatus === 'insufficient_fraud_labels' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
          Insufficient labelled fraud examples in this dataset split — supervised XGBoost/Random Forest training was skipped; Isolation Forest anomaly detection is primary.
        </div>
      )}
      {/* 3 Simple Top Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bento-blue rounded-3xl p-5 flex flex-col justify-between">
          <div className="text-xs text-blue-100 font-medium">Overall Fraud Catch Score</div>
          <div className="text-3xl font-bold mt-2">{(xgbF1 * 100).toFixed(1)}%</div>
          <div className="text-[11px] text-blue-200 mt-1">Tested on latest 25% of transfers</div>
        </div>

        <div className="bento-card rounded-3xl p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 font-medium">#1 Fraud Clue Found</div>
          <div className="text-lg font-bold text-slate-900 mt-2 leading-snug">{topClue}</div>
          {xgbCm ? (
            <div className="text-[11px] text-slate-500 mt-1 font-mono">
              Confusion Matrix: TP={xgbCm.tp} FP={xgbCm.fp} TN={xgbCm.tn} FN={xgbCm.fn}
            </div>
          ) : (
            <div className="text-[11px] text-slate-500 mt-1">Explained via SHAP feature attribution</div>
          )}
        </div>

        <div className="bento-card rounded-3xl p-5 flex flex-col justify-between">
          <div className="text-xs text-slate-500 font-medium">Re-run AI Training</div>
          <p className="text-xs text-slate-600 mt-1">Scores every transfer using 3 models combined.</p>
          <button
            onClick={handleTrain}
            disabled={loading}
            className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-slate-950 hover:bg-slate-800 text-white font-semibold text-xs transition cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" /> {loading ? 'Training...' : 'Retrain Models'}
          </button>
        </div>
      </div>

      {/* Plain-English Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bento-card rounded-3xl p-6">
          <h4 className="text-sm font-bold text-slate-900">1. How Accurate Are Our 3 Models?</h4>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Higher bar (closer to 1.0) means better fraud detection.</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metricChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="metric" stroke="#64748b" fontSize={11} />
                <YAxis domain={[0, 1]} stroke="#64748b" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '12px', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="XGBoost" fill="#10b981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="RandomForest" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                <Bar dataKey="IsolationForest" fill="#f59e0b" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bento-card rounded-3xl p-6">
          <div className="flex items-center justify-between mb-1">
            <h4 className="text-sm font-bold text-slate-900">2. Why Were Transfers Flagged?</h4>
            <Sparkles className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-xs text-slate-500 mb-4">Top clues the AI used to spot suspicious behaviour:</p>
          <div className="space-y-3.5">
            {shapList.slice(0, 5).map((s, idx) => {
              const pct = Math.min(100, Math.round(s.normalized_importance * 100));
              const colors = ['bg-indigo-600', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-cyan-500'];
              return (
                <div key={s.feature}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-medium text-slate-800">{FEATURE_LABELS[s.feature] || s.feature}</span>
                    <span className="font-bold text-slate-900">{pct}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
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
      </div>

      {/* Clean Light Table */}
      <div className="bento-card rounded-3xl p-6 overflow-x-auto">
        <h4 className="text-sm font-bold text-slate-900 mb-1">3. Top Flagged Suspicious Transfers</h4>
        <p className="text-xs text-slate-500 mb-4">Ranked by combined AI risk score across all 3 models.</p>
        <table className="w-full text-xs text-left">
          <thead className="text-slate-400 border-b border-slate-200">
            <tr>
              <th className="py-2.5 pr-4">Transfer ID</th>
              <th className="py-2.5 pr-4">From Account</th>
              <th className="py-2.5 pr-4">To Account</th>
              <th className="py-2.5 pr-4">Amount</th>
              <th className="py-2.5 pr-4">AI Risk Score</th>
              <th className="py-2.5">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {topTxs.slice(0, 10).map((t, i) => {
              const riskPct = Math.round(Number(t.ensemble_risk) * 100);
              return (
                <tr key={i} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2.5 pr-4 font-mono text-slate-700">{String(t.tx_id)}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-900 font-medium">{String(t.src_account)}</td>
                  <td className="py-2.5 pr-4 font-mono text-slate-900 font-medium">{String(t.dst_account)}</td>
                  <td className="py-2.5 pr-4 font-semibold text-slate-900">${Number(t.amount).toLocaleString()}</td>
                  <td className="py-2.5 pr-4">
                    <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[11px]">
                      {riskPct}% Risk
                    </span>
                  </td>
                  <td className="py-2.5">
                    {Number(t.is_fraud) === 1 ? (
                      <span className="px-2 py-0.5 rounded-full bg-slate-950 text-white text-[10px] font-semibold">Confirmed Fraud</span>
                    ) : (
                      <span className="text-slate-400">Normal</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
