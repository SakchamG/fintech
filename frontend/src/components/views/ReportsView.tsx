import React, { useEffect, useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { api } from '../../services/api';

export const ReportsView: React.FC = () => {
  const [reports, setReports] = useState<Record<string, unknown>[]>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await api.listReports();
    setReports(res.reports || []);
    if (res.reports?.length && !selected) {
      setSelected(res.reports[0]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const rpt = await api.generateReport({});
      setSelected(rpt);
      await load();
    } finally {
      setLoading(false);
    }
  };

  const body = selected?.report as Record<string, unknown> | undefined;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-400" /> Investigation Reports
          </h3>
          <button
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {loading ? 'Generating...' : 'New Report'}
          </button>
        </div>

        <div className="space-y-2 max-h-[520px] overflow-y-auto">
          {reports.map((r) => (
            <button
              key={String(r.report_id)}
              onClick={() => setSelected(r)}
              className={`w-full text-left p-3 rounded-lg border text-xs transition cursor-pointer ${
                selected?.report_id === r.report_id
                  ? 'border-emerald-500/50 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
              }`}
            >
              <div className="font-mono text-emerald-300 font-semibold">{String(r.report_id)}</div>
              <div className="text-slate-300 mt-0.5">Focus: {String(r.focus_account)}</div>
              <div className="text-[10px] text-slate-500 mt-1">{String(r.generation_mode)}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0b1120] p-6 space-y-5">
        {body ? (
          <>
            <div className="border-b border-slate-800 pb-4">
              <div className="text-[11px] font-mono text-cyan-300">{String(selected?.report_id)} • {String(selected?.generation_mode)}</div>
              <h3 className="text-lg font-bold text-white mt-1">{String(body.title)}</h3>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">Executive Summary</h4>
              <p className="text-xs text-slate-200 leading-relaxed">{String(body.executive_summary)}</p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-cyan-400 mb-1.5">Account Relationship Summary</h4>
              <p className="text-xs text-slate-200 leading-relaxed">{String(body.account_relationship_summary)}</p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Evidence-Based Explanations</h4>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {((body.evidence_based_explanations as string[]) || []).map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1.5">Recovery Priority Explanations</h4>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {((body.recovery_priority_explanations as string[]) || []).map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-rose-400 mb-1.5">Confidence & Limitations</h4>
              <ul className="space-y-1 text-xs text-slate-400">
                {((body.confidence_and_limitations as string[]) || []).map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-400">Select or generate a report to view evidence-grounded investigation findings.</div>
        )}
      </div>
    </div>
  );
};
