import React, { useState } from 'react';
import { Bot, CheckCircle2, Play, ShieldCheck } from 'lucide-react';
import { api } from '../../services/api';

export const AgentsView: React.FC = () => {
  const [targetAccount, setTargetAccount] = useState('');
  const [state, setState] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const launch = async (approved = false, threadId?: string) => {
    setLoading(true);
    try {
      const res = await api.runInvestigation(targetAccount || undefined, approved, threadId);
      setState(res);
    } finally {
      setLoading(false);
    }
  };

  const trace = (state?.agent_trace as { agent: string; tool: string; summary: string; timestamp: string }[] | undefined) || [];
  const evidence = (state?.evidence_verification as { verified_tx_ids: string[]; passed: boolean } | undefined);
  const statusStr = String(state?.status || '');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-emerald-400" /> LangGraph Multi-Agent Investigation Workspace
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            6 Specialist Agents • Real Backend Tool Calls • Evidence Verification • Human Approval Checkpoint
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={targetAccount}
            onChange={(e) => setTargetAccount(e.target.value)}
            placeholder="Target account (optional)"
            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
          />
          <button
            onClick={() => launch(false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> {loading ? 'Investigating...' : 'Start Investigation'}
          </button>
        </div>
      </div>

      {statusStr === 'awaiting_human_approval' && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-amber-200">
            <strong className="text-amber-300">Human Approval Checkpoint Reached:</strong> Evidence Verification Agent verified{' '}
            {evidence?.verified_tx_ids?.length ?? 0} transaction reference(s). Approve to authorize the Investigation Report Agent.
          </div>
          <button
            onClick={() => launch(true, String(state?.thread_id))}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" /> Approve & Generate Final Report
          </button>
        </div>
      )}

      {statusStr === 'completed' && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-center gap-2 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4" /> Investigation completed and report{' '}
          <code className="font-mono">{String((state?.final_report as Record<string, unknown> | undefined)?.report_id || '')}</code> saved.
        </div>
      )}

      {trace.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-white">Agent Execution Trace</h4>
            <span className="text-[11px] font-mono text-cyan-300">{String(state?.orchestrator || '')}</span>
          </div>
          <div className="space-y-2.5">
            {trace.map((step, i) => (
              <div key={i} className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 flex items-start justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-emerald-300">{step.agent}</div>
                  <div className="text-slate-300 mt-0.5">{step.summary}</div>
                </div>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">{step.tool}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
