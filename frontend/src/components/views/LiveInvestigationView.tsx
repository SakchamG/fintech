import React, { useEffect, useState } from 'react';
import { MessageSquare, Play, Send, Sparkles } from 'lucide-react';
import { api } from '../../services/api';

interface RiskyAccountRow {
  account: string;
  account_risk_score: number;
  risk_level: string;
  tx_count: number;
  fraud_tx_hits: number;
  max_tx_xgb_prob: number;
  max_anomaly_score: number;
  graph_pattern: string;
}

interface LiveInvestigationProps {
  onInspectInMoneyFlow?: (account: string) => void;
}

export const LiveInvestigationView: React.FC<LiveInvestigationProps> = ({ onInspectInMoneyFlow }) => {
  const [riskyData, setRiskyData] = useState<Record<string, unknown> | null>(null);
  const [workspace, setWorkspace] = useState<Record<string, unknown> | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [stepExplanation, setStepExplanation] = useState<Record<string, unknown> | null>(null);
  const [explaining, setExplaining] = useState(false);

  const [chatQuestion, setChatQuestion] = useState('');
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const [asking, setAsking] = useState(false);

  const loadRisky = async () => {
    const res = await api.getRiskyAccounts();
    setRiskyData(res);
    const list = (res.risky_accounts as RiskyAccountRow[] | undefined) || [];
    if (list.length > 0 && !selectedAccount) {
      await startInvestigation(list[0].account);
    }
  };

  const startInvestigation = async (account: string) => {
    const ws = await api.getLiveWorkspace({ account, max_hops: 2 });
    setWorkspace(ws);
    setSelectedAccount(String(ws.focus_account));

    const timeline = (ws.timeline as Record<string, unknown>[] | undefined) || [];
    const tx0 = timeline[0];
    if (tx0) {
      setExplaining(true);
      try {
        const exp = await api.explainStep({
          tx_id: tx0.tx_id,
          src_account: tx0.src_account,
          dst_account: tx0.dst_account,
          amount: tx0.amount,
          risk_score: tx0.risk_score,
          supervised: tx0.supervised,
          isolation_forest: tx0.isolation_forest,
        });
        setStepExplanation(exp);
      } finally {
        setExplaining(false);
      }
    }
  };

  useEffect(() => {
    loadRisky();
  }, []);

  const riskyAccounts = (riskyData?.risky_accounts as RiskyAccountRow[] | undefined) || [];
  const timeline = (workspace?.timeline as Record<string, unknown>[] | undefined) || [];
  const currentTx = timeline[0] || null;
  const accountIntel = (workspace?.account_intel as Record<string, Record<string, unknown>> | undefined) || {};
  const activeAcctIntel = (selectedAccount && accountIntel[selectedAccount]) || {};

  const handleAsk = async (qOverride?: string) => {
    const q = (qOverride ?? chatQuestion).trim();
    if (!q) return;
    setChatMessages((prev) => [...prev, { role: 'user', text: q }]);
    if (!qOverride) setChatQuestion('');
    setAsking(true);
    try {
      const res = await api.askRecoverAI(q, {
        focus_account: selectedAccount,
        current_tx: currentTx,
        account_intel: activeAcctIntel,
      });
      setChatMessages((prev) => [...prev, { role: 'assistant', text: String(res.answer || '') }]);
    } catch {
      setChatMessages((prev) => [...prev, { role: 'assistant', text: 'Unable to reach Gemini assistant.' }]);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Risky Account Discovery Table */}
      <div className="bento-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-950">Risky Account Discovery</h3>
            <p className="text-xs text-slate-500">
              Dataset: <span className="font-mono">{String(riskyData?.dataset_id || '—')}</span> • Working:{' '}
              <strong>{String(riskyData?.working_row_count ?? '—')}</strong> rows
            </p>
          </div>
        </div>

        <div className="overflow-x-auto max-h-56 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-200 sticky top-0 bg-white">
              <tr>
                <th className="py-2 pr-3">Account</th>
                <th className="py-2 pr-3">Risk Score</th>
                <th className="py-2 pr-3">Pattern</th>
                <th className="py-2 pr-3">Fraud Hits</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {riskyAccounts.slice(0, 10).map((r) => (
                <tr key={r.account} className={selectedAccount === r.account ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}>
                  <td className="py-2 pr-3 font-mono font-bold text-slate-900">{r.account}</td>
                  <td className="py-2 pr-3">
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-bold text-[10px]">
                      {r.account_risk_score}/100 ({r.risk_level})
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-slate-700">{r.graph_pattern}</td>
                  <td className="py-2 pr-3">{r.fraud_tx_hits}</td>
                  <td className="py-2 text-right">
                    <button
                      onClick={() => {
                        if (onInspectInMoneyFlow) {
                          onInspectInMoneyFlow(r.account);
                        } else {
                          startInvestigation(r.account);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Play className="w-3 h-3" /> Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Clean Gemini Summary + Ask RecoverAI Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bento-blue rounded-3xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Sparkles className="w-4 h-4 text-emerald-300" />
            AI Investigation Summary ({explaining ? 'Analyzing...' : selectedAccount || '—'})
          </div>
          <p className="text-sm text-blue-50 leading-relaxed">
            {String(stepExplanation?.simple_summary || 'Select any risky account above to get a plain-English Gemini summary.')}
          </p>
        </div>

        <div className="bento-card rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-950">
            <MessageSquare className="w-4 h-4 text-indigo-600" /> Ask RecoverAI (Gemini Assistant)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              'Why was this account marked risky?',
              'Where did the money go?',
              'What does the anomaly score mean?',
            ].map((q) => (
              <button
                key={q}
                onClick={() => handleAsk(q)}
                disabled={asking}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[10px] font-medium cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>

          {chatMessages.length > 0 && (
            <div className="space-y-2 max-h-40 overflow-y-auto bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs">
              {chatMessages.map((m, i) => (
                <div key={i} className={m.role === 'user' ? 'text-right' : 'text-left'}>
                  <span
                    className={`inline-block px-3 py-1.5 rounded-2xl max-w-[90%] ${
                      m.role === 'user' ? 'bg-slate-950 text-white' : 'bg-white border border-slate-200 text-slate-800'
                    }`}
                  >
                    {m.text}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <input
              value={chatQuestion}
              onChange={(e) => setChatQuestion(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAsk()}
              placeholder="Ask about this account or transaction..."
              className="flex-1 bg-slate-100 border border-slate-200 rounded-full px-3.5 py-2 text-xs text-slate-900"
            />
            <button
              onClick={() => handleAsk()}
              disabled={asking || !chatQuestion.trim()}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" /> {asking ? '...' : 'Ask'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
