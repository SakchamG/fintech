import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CheckCircle2, Cpu, Play, AlertCircle } from 'lucide-react';
import { api } from '../../services/api';

interface PipelineStage {
  stage: number;
  name: string;
  status: 'completed' | 'unavailable' | string;
  input: Record<string, unknown>;
  output: Record<string, unknown>;
}

interface ContributionRow {
  feature_key: string;
  feature_label: string;
  raw_value: number;
  model_weight: number;
  contribution_score: number;
  contribution_level: string;
}

interface ProcessingCentreProps {
  initialTxId?: string;
  initialMode?: 'demo_inr' | 'dataset';
}

export const ProcessingCentreView: React.FC<ProcessingCentreProps> = ({
  initialTxId,
  initialMode = 'demo_inr',
}) => {
  const [mode, setMode] = useState<'demo_inr' | 'dataset'>(initialMode);
  const [txId, setTxId] = useState<string>(initialTxId || '');
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  // Stage-by-stage animation state
  const [activeStage, setActiveStage] = useState<number>(12);
  const [animating, setAnimating] = useState(false);
  const [selectedStage, setSelectedStage] = useState<number>(4);

  const runTrace = async (targetTx?: string, targetMode?: 'demo_inr' | 'dataset') => {
    setLoading(true);
    setAnimating(true);
    setActiveStage(0);
    try {
      const res = await api.tracePipeline(targetTx || undefined, targetMode || mode);
      setData(res);
      setTxId(String(res.tx_id || ''));

      // Animate through all 12 stages smoothly
      let curr = 1;
      const timer = setInterval(() => {
        setActiveStage(curr);
        setSelectedStage(curr);
        curr += 1;
        if (curr > 12) {
          clearInterval(timer);
          setAnimating(false);
        }
      }, 260);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runTrace(initialTxId, initialMode);
  }, [initialTxId, initialMode]);

  const stages = (data?.stages as PipelineStage[] | undefined) || [];
  const currentStageObj = stages.find((s) => s.stage === selectedStage) || stages[0];
  const explanation = (data?.explanation as Record<string, unknown> | undefined) || {};
  const probVsScore = (explanation.probabilities_vs_scores as Record<string, unknown> | undefined) || {};
  const contributions = (explanation.feature_contributions as ContributionRow[] | undefined) || [];

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="bento-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-indigo-600" />
            <h3 className="text-base font-bold text-slate-950">AI Processing Centre (12-Stage Backend Pipeline)</h3>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Watch how a single transaction ({String(data?.tx_id || '—')}) flows through all 12 backend stages with real model outputs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'demo_inr' | 'dataset')}
            className="bg-slate-100 border border-slate-200 rounded-full px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="demo_inr">Demo Scenario (₹ Ring)</option>
            <option value="dataset">Active Dataset</option>
          </select>
          <input
            value={txId}
            onChange={(e) => setTxId(e.target.value)}
            placeholder="TX ID (optional)"
            className="bg-slate-100 border border-slate-200 rounded-full px-3 py-1.5 text-xs font-mono text-slate-900 w-36"
          />
          <button
            onClick={() => runTrace(txId, mode)}
            disabled={loading || animating}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-950 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" /> {animating ? 'Executing Pipeline...' : 'Run 12-Stage Analysis'}
          </button>
        </div>
      </div>

      {/* 12 Connected Visual Processing Blocks */}
      <div className="bento-card rounded-3xl p-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {stages.map((st) => {
            const reached = st.stage <= activeStage;
            const isRunning = animating && st.stage === activeStage;
            const isSelected = st.stage === selectedStage;
            const isUnavail = st.status === 'unavailable';

            return (
              <button
                key={st.stage}
                onClick={() => setSelectedStage(st.stage)}
                className={`text-left p-3.5 rounded-2xl border transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? 'bg-slate-950 text-white border-slate-950 shadow-md scale-[1.01]'
                    : isRunning
                      ? 'bg-indigo-600 text-white border-indigo-600 animate-pulse'
                      : reached
                        ? 'bg-white border-slate-200 hover:border-indigo-400 text-slate-900'
                        : 'bg-slate-50 border-slate-100 text-slate-400 opacity-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                    Stage {st.stage}
                  </span>
                  {reached && (
                    isUnavail ? (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    )
                  )}
                </div>
                <div className="text-xs font-bold mt-1">{st.name}</div>
                <div className="text-[10px] mt-1 opacity-75">
                  {isUnavail ? 'Unavailable (honest)' : reached ? 'Completed' : 'Pending'}
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Stage Input / Output Inspector */}
        {currentStageObj && (
          <div className="mt-4 p-4 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Stage {currentStageObj.stage} Input ({currentStageObj.name})
              </div>
              <pre className="bg-white p-3 rounded-xl border border-slate-200 font-mono text-[11px] text-slate-800 overflow-x-auto">
                {JSON.stringify(currentStageObj.input, null, 2)}
              </pre>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 mb-1">
                Actual Backend Output
              </div>
              <pre className="bg-white p-3 rounded-xl border border-slate-200 font-mono text-[11px] text-slate-800 overflow-x-auto">
                {JSON.stringify(currentStageObj.output, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Detailed AI Explanation Panel (Distinguishing Probabilities, Anomaly & Final Risk Score) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bento-blue rounded-3xl p-6 space-y-4">
          <h4 className="text-sm font-bold">How the Model Made This Decision</h4>
          <p className="text-xs text-blue-100 leading-relaxed">
            {String(explanation.plain_english_summary || 'Run analysis to view explanation.')}
          </p>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-2xl bg-white/10 border border-white/10">
              <div className="text-[10px] text-blue-200">XGBoost Probability</div>
              <div className="text-lg font-bold">{(Number(probVsScore.xgboost_fraud_probability ?? 0) * 100).toFixed(1)}%</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/10 border border-white/10">
              <div className="text-[10px] text-blue-200">Random Forest Prob</div>
              <div className="text-lg font-bold">{(Number(probVsScore.random_forest_probability ?? 0) * 100).toFixed(1)}%</div>
            </div>
            <div className="p-3 rounded-2xl bg-white/10 border border-white/10">
              <div className="text-[10px] text-blue-200">Isolation Forest Anomaly</div>
              <div className="text-lg font-bold">{Number(probVsScore.isolation_forest_anomaly_score ?? 0).toFixed(3)}</div>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-400 text-slate-950">
              <div className="text-[10px] font-bold">Final Risk Score</div>
              <div className="text-lg font-bold">{String(probVsScore.final_risk_score_out_of_100 ?? 0)} / 100</div>
            </div>
          </div>

          <p className="text-[10px] text-blue-200 leading-relaxed">
            {String(probVsScore.note || '')}
          </p>
        </div>

        {/* SHAP Feature Contribution Table & Chart */}
        <div className="lg:col-span-7 bento-card rounded-3xl p-6 space-y-4">
          <h4 className="text-sm font-bold text-slate-900">SHAP Feature Contributions (Real Values)</h4>
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={contributions.slice(0, 6)} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis type="number" domain={[0, 1]} stroke="#64748b" fontSize={10} />
                <YAxis type="category" dataKey="feature_label" stroke="#334155" fontSize={10} width={160} />
                <Tooltip contentStyle={{ borderRadius: '12px', fontSize: 11 }} />
                <Bar dataKey="contribution_score" fill="#4f46e5" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-200">
              <tr>
                <th className="py-1.5 pr-3">Feature</th>
                <th className="py-1.5 pr-3">Value</th>
                <th className="py-1.5">Contribution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contributions.slice(0, 5).map((c) => (
                <tr key={c.feature_key}>
                  <td className="py-2 pr-3 font-medium text-slate-800">{c.feature_label}</td>
                  <td className="py-2 pr-3 font-mono text-slate-600">{c.raw_value}</td>
                  <td className="py-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      c.contribution_level === 'High'
                        ? 'bg-rose-100 text-rose-700'
                        : c.contribution_level === 'Medium'
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-600'
                    }`}>
                      {c.contribution_level}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
