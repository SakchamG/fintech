import React, { useEffect, useState } from 'react';
import { Check, Database, FileSpreadsheet, Trash2, Upload } from 'lucide-react';
import { api } from '../../services/api';
import type { DatasetSummary } from '../../types';

interface DatasetViewProps {
  onDatasetChanged: () => void;
}

export const DatasetView: React.FC<DatasetViewProps> = ({ onDatasetChanged }) => {
  const [datasets, setDatasets] = useState<DatasetSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [schemaHint, setSchemaHint] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await api.listDatasets();
    setDatasets(res.datasets || []);
    setActiveId(res.active_dataset);
  };

  useEffect(() => {
    load();
  }, []);

  const handleGenerate = async (schema: 'paysim' | 'amlsim') => {
    setLoading(true);
    setError(null);
    try {
      await api.generateSampleDataset(schema, 800);
      await load();
      onDatasetChanged();
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      await api.uploadDataset(file, schemaHint || undefined);
      await load();
      onDatasetChanged();
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async (id: string) => {
    await api.activateDataset(id);
    await load();
    onDatasetChanged();
  };

  const handleDelete = async (id: string) => {
    await api.deleteDataset(id);
    await load();
    onDatasetChanged();
  };

  const selected = datasets.find((d) => d.dataset_id === activeId) || datasets[0];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-white">Dataset Ingestion (PaySim & IBM AMLSim)</h3>
          <p className="text-xs text-slate-400 mt-1">
            Original CSVs are preserved in <code className="text-slate-300">data/raw/</code> and normalized to canonical schema in <code className="text-slate-300">data/normalized/</code>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => handleGenerate('paysim')}
            disabled={loading}
            className="px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-medium cursor-pointer"
          >
            + Synthetic PaySim (800)
          </button>
          <button
            onClick={() => handleGenerate('amlsim')}
            disabled={loading}
            className="px-3.5 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs font-medium cursor-pointer"
          >
            + Synthetic AMLSim (800)
          </button>
          <select
            value={schemaHint}
            onChange={(e) => setSchemaHint(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200"
          >
            <option value="">Auto-detect schema</option>
            <option value="paysim">PaySim Adapter</option>
            <option value="amlsim">IBM AMLSim Adapter</option>
          </select>
          <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Upload CSV
            <input type="file" accept=".csv" onChange={handleUpload} className="hidden" />
          </label>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">{error}</div>
      )}

      {/* Dataset List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {datasets.map((ds) => {
          const isActive = ds.dataset_id === activeId;
          return (
            <div
              key={ds.dataset_id}
              className={`rounded-xl border p-4 transition ${
                isActive ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-slate-800 bg-[#0b1120]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-xs font-semibold text-white truncate">{ds.filename}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300 uppercase">
                  {ds.schema_type}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-3 text-xs text-slate-400">
                <div>Working: <span className="text-slate-200 font-medium">{ds.row_count}</span> {typeof (ds as unknown as Record<string, unknown>).original_row_count === 'number' ? <span className="text-slate-500">/ {String((ds as unknown as Record<string, unknown>).original_row_count)}</span> : null}</div>
                <div>Fraud: <span className="text-rose-400 font-medium">{ds.fraud_count}</span></div>
                <div>Volume: <span className="text-slate-200 font-medium">${ds.total_volume.toLocaleString()}</span></div>
                <div>Accounts: <span className="text-slate-200 font-medium">{ds.unique_accounts}</span></div>
              </div>
              <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center justify-between">
                <span className="text-[11px] text-slate-500 font-mono truncate">{ds.dataset_id}</span>
                <div className="flex items-center gap-3">
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                      <Check className="w-3.5 h-3.5" /> Active
                    </span>
                  ) : (
                    <button
                      onClick={() => handleActivate(ds.dataset_id)}
                      className="text-xs text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                    >
                      Activate
                    </button>
                  )}
                  <button
                    onClick={() => handleDelete(ds.dataset_id)}
                    title="Delete dataset"
                    className="text-slate-500 hover:text-rose-400 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Data Quality & Sample Rows */}
      {selected && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="rounded-xl border border-slate-800 bg-[#0b1120] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Database className="w-4 h-4 text-emerald-400" /> Data Quality Report
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between"><span className="text-slate-400">Duplicate rows</span><span>{selected.quality_report.duplicate_rows}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Negative amounts</span><span>{selected.quality_report.negative_amounts}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Self-transfers</span><span>{selected.quality_report.self_transfers}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">Invalid timestamps</span><span>{selected.quality_report.invalid_timestamps}</span></div>
            </div>
            {selected.quality_report.warnings.length > 0 && (
              <div className="pt-2 border-t border-slate-800 space-y-1">
                {selected.quality_report.warnings.map((w, i) => (
                  <p key={i} className="text-[11px] text-amber-300">• {w}</p>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-[#0b1120] p-5 overflow-x-auto">
            <h4 className="text-sm font-semibold text-white mb-3">Normalized Transaction Sample</h4>
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">TX ID</th>
                  <th className="py-2 pr-3">Step</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Destination</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2">Fraud</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {selected.sample_rows.map((r, idx) => (
                  <tr key={idx} className="text-slate-300">
                    <td className="py-2 pr-3 font-mono">{String(r.tx_id)}</td>
                    <td className="py-2 pr-3">{String(r.step)}</td>
                    <td className="py-2 pr-3">{String(r.tx_type)}</td>
                    <td className="py-2 pr-3 font-mono">{String(r.src_account)}</td>
                    <td className="py-2 pr-3 font-mono">{String(r.dst_account)}</td>
                    <td className="py-2 pr-3">${Number(r.amount).toLocaleString()}</td>
                    <td className="py-2">
                      {Number(r.is_fraud) === 1 ? (
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300">FRAUD</span>
                      ) : (
                        <span className="text-slate-500">0</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
