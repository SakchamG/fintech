import React, { useEffect, useMemo, useState } from 'react';
import ReactFlow, { Background, Controls, MiniMap, type Edge, type Node } from 'reactflow';
import 'reactflow/dist/style.css';
import { Cpu, GitFork, Pause, Play, RotateCcw, Search, ShieldAlert, X } from 'lucide-react';
import { api } from '../../services/api';

interface EdgeDetail {
  tx_id: string;
  from: string;
  to: string;
  step: number;
  amount: number;
  tx_type: string;
  is_fraud: number;
}

export const GraphView: React.FC = () => {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [focusInput, setFocusInput] = useState('');
  const [maxHops, setMaxHops] = useState(3);
  const [loading, setLoading] = useState(false);

  // Flow simulation playback state
  const [playing, setPlaying] = useState(false);
  const [simIndex, setSimIndex] = useState<number>(-1);

  // Backend Detection Pop-up Modal state
  const [selectedEdge, setSelectedEdge] = useState<EdgeDetail | null>(null);
  const [flowReport, setFlowReport] = useState<Record<string, unknown> | null>(null);
  const [investigating, setInvestigating] = useState(false);

  const handleInvestigateFlow = async () => {
    setInvestigating(true);
    try {
      const res = await api.investigateFundFlow({ account: focusInput || undefined });
      setFlowReport(res);
    } finally {
      setInvestigating(false);
    }
  };

  const runAnalysis = async (account?: string) => {
    setLoading(true);
    setPlaying(false);
    setSimIndex(-1);
    try {
      const res = await api.analyzeGraph(undefined, account || undefined, maxHops);
      setData(res);
      setFocusInput(String(res.focus_account || ''));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runAnalysis();
  }, []);

  const rawRf = (data?.react_flow as { nodes: Node[]; edges: Edge[] } | undefined) || { nodes: [], edges: [] };
  const motifs = (data?.motifs as { fan_out: Record<string, unknown>[]; fan_in: Record<string, unknown>[] } | undefined) || {
    fan_out: [],
    fan_in: [],
  };
  const paths = (data?.chronological_paths as Record<string, unknown>[] | undefined) || [];

  // Chronologically sorted edges for step-by-step money flow animation
  const sortedEdges = useMemo(() => {
    return [...rawRf.edges].sort((a, b) => {
      const sa = Number((a.data as EdgeDetail | undefined)?.step ?? 0);
      const sb = Number((b.data as EdgeDetail | undefined)?.step ?? 0);
      return sa - sb;
    });
  }, [rawRf.edges]);

  useEffect(() => {
    if (!playing || sortedEdges.length === 0) return;
    const timer = setInterval(() => {
      setSimIndex((prev) => {
        if (prev + 1 >= sortedEdges.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1250);
    return () => clearInterval(timer);
  }, [playing, sortedEdges.length]);

  const activeSimEdge = simIndex >= 0 && simIndex < sortedEdges.length ? sortedEdges[simIndex] : null;
  const activeSimData = activeSimEdge?.data as EdgeDetail | undefined;

  // Highlight active simulation nodes & edges dynamically
  const styledNodes: Node[] = useMemo(() => {
    return rawRf.nodes.map((n) => {
      const isSimSrc = activeSimData?.from === n.id;
      const isSimDst = activeSimData?.to === n.id;
      if (isSimSrc || isSimDst) {
        return {
          ...n,
          style: {
            ...n.style,
            background: isSimSrc ? '#065f46' : '#991b1b',
            border: '3px solid #facc15',
            boxShadow: '0 0 22px rgba(250, 204, 21, 0.6)',
          },
        };
      }
      return n;
    });
  }, [rawRf.nodes, activeSimData]);

  const styledEdges: Edge[] = useMemo(() => {
    return rawRf.edges.map((e) => {
      const isActive = activeSimEdge?.id === e.id;
      const isPast =
        simIndex >= 0 &&
        sortedEdges.findIndex((se) => se.id === e.id) <= simIndex;
      return {
        ...e,
        animated: isActive || Boolean((e.data as EdgeDetail | undefined)?.is_fraud),
        style: {
          ...e.style,
          stroke: isActive ? '#facc15' : isPast ? '#10b981' : (e.style?.stroke as string) || '#94a3b8',
          strokeWidth: isActive ? 4 : isPast ? 2.6 : 1.6,
        },
      };
    });
  }, [rawRf.edges, activeSimEdge, simIndex, sortedEdges]);

  const togglePlay = () => {
    if (sortedEdges.length === 0) return;
    if (simIndex < 0 || simIndex >= sortedEdges.length - 1) {
      setSimIndex(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bento-card rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center">
            <GitFork className="w-4 h-4 text-emerald-700" />
          </div>
          <div>
            <div className="text-sm font-bold text-slate-900">Money Flow Explorer</div>
            <div className="text-[11px] text-slate-500">Click any node to refocus, or click any transfer line to see why AI flagged it.</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={focusInput}
            onChange={(e) => setFocusInput(e.target.value)}
            placeholder="Account ID (e.g. C_MULE_HUB_12)"
            className="bg-slate-100 border border-slate-200 rounded-full px-3.5 py-1.5 text-xs text-slate-900 font-mono"
          />
          <select
            value={maxHops}
            onChange={(e) => setMaxHops(Number(e.target.value))}
            className="bg-slate-100 border border-slate-200 rounded-full px-3 py-1.5 text-xs text-slate-800"
          >
            <option value={2}>2 Hops</option>
            <option value={3}>3 Hops</option>
            <option value={4}>4 Hops</option>
          </select>
          <button
            onClick={() => runAnalysis(focusInput)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-950 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> Trace
          </button>

          <button
            onClick={handleInvestigateFlow}
            disabled={investigating}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs cursor-pointer"
          >
            {investigating ? 'Investigating...' : 'Investigate This Fund Flow'}
          </button>

          {/* Flow Simulation Controls */}
          <button
            onClick={togglePlay}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs shadow-sm cursor-pointer"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause Flow' : 'Simulate Flow'}
          </button>
          {simIndex >= 0 && (
            <button
              onClick={() => {
                setPlaying(false);
                setSimIndex(-1);
              }}
              className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
              title="Reset simulation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live Flow Simulation Step Banner */}
      {activeSimData && (
        <div className="bento-blue rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 animate-view">
          <div className="text-xs">
            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold mr-2">
              Transfer {simIndex + 1} of {sortedEdges.length} • Time t={activeSimData.step}
            </span>
            <span className="font-mono font-bold text-white">{activeSimData.from}</span>
            <span className="mx-2 text-emerald-300 font-bold">──(${activeSimData.amount.toLocaleString()})──▶</span>
            <span className="font-mono font-bold text-white">{activeSimData.to}</span>
          </div>
          <button
            onClick={() => setSelectedEdge(activeSimData)}
            className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer"
          >
            Inspect Detection Logic →
          </button>
        </div>
      )}

      {/* React Flow Canvas */}
      <div className="h-[440px] rounded-3xl border border-slate-900/10 bg-[#0b1120] overflow-hidden shadow-lg">
        <ReactFlow
          nodes={styledNodes}
          edges={styledEdges}
          fitView
          onNodeClick={(_, node) => runAnalysis(node.id)}
          onEdgeClick={(_, edge) => {
            if (edge.data) setSelectedEdge(edge.data as EdgeDetail);
          }}
        >
          <Background color="#1e293b" gap={20} />
          <Controls />
          <MiniMap nodeColor="#10b981" maskColor="rgba(7, 11, 20, 0.8)" />
        </ReactFlow>
      </div>

      {/* Fund Flow Investigation Report Panel */}
      {flowReport && (
        <div className="bento-card rounded-3xl p-6 space-y-4 border-l-4 border-l-indigo-600 animate-view">
          <div className="flex items-center justify-between">
            <div>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-bold">
                FUND FLOW INVESTIGATION REPORT
              </span>
              <h4 className="text-sm font-bold text-slate-950 mt-1">
                Focus Account: <span className="font-mono">{String(flowReport.focus_account)}</span> • Total Observed Transferred: ${Number(flowReport.total_observed_amount_transferred ?? 0).toLocaleString()}
              </h4>
            </div>
            <button onClick={() => setFlowReport(null)} className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-900 mb-1.5">Connected Accounts ({((flowReport.connected_accounts as string[]) || []).length})</div>
              <div className="space-y-1 max-h-32 overflow-y-auto font-mono text-[11px]">
                {((flowReport.account_balances as { account: string; observed_remaining_balance: number; is_suspicious: boolean }[]) || []).map((ab) => (
                  <div key={ab.account} className="flex justify-between">
                    <span className={ab.is_suspicious ? 'text-rose-600 font-bold' : 'text-slate-700'}>{ab.account}</span>
                    <span className="text-slate-600">Rem: ${ab.observed_remaining_balance.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-rose-50/70 border border-rose-200">
              <div className="font-bold text-rose-900 mb-1.5">Possible Cash-Out Points</div>
              <div className="space-y-1 max-h-32 overflow-y-auto text-[11px]">
                {((flowReport.cash_out_points as { account: string; amount: number; via_tx_id: string }[]) || []).map((c, i) => (
                  <div key={i} className="flex justify-between">
                    <span className="font-mono text-rose-800">{c.account} ({c.via_tx_id})</span>
                    <span className="font-bold">${c.amount.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200">
              <div className="font-bold text-amber-900 mb-1.5">Missing / Unavailable Info</div>
              <ul className="space-y-1 text-[11px] text-amber-900/80">
                {((flowReport.missing_or_unavailable_information as string[]) || []).map((m, i) => (
                  <li key={i}>• {m}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Motifs & Chronological Paths */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bento-card rounded-3xl p-6">
          <h4 className="text-sm font-bold text-slate-900 mb-1">Detected Mule Hubs & Exit Accounts</h4>
          <p className="text-xs text-slate-500 mb-3">Click any hub to inspect its money-splitting network.</p>
          <div className="space-y-2 text-xs">
            {motifs.fan_out.slice(0, 4).map((m, i) => (
              <div
                key={`fo-${i}`}
                onClick={() => runAnalysis(String(m.account))}
                className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200/70 hover:border-amber-400 flex justify-between cursor-pointer transition"
              >
                <span className="font-mono font-semibold text-amber-900">{String(m.account)} (Splits to {String(m.unique_targets)} mules)</span>
                <span className="font-bold text-slate-900">${Number(m.total_outflow).toLocaleString()}</span>
              </div>
            ))}
            {motifs.fan_in.slice(0, 4).map((m, i) => (
              <div
                key={`fi-${i}`}
                onClick={() => runAnalysis(String(m.account))}
                className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-200/70 hover:border-indigo-400 flex justify-between cursor-pointer transition"
              >
                <span className="font-mono font-semibold text-indigo-900">{String(m.account)} (Collects from {String(m.unique_sources)})</span>
                <span className="font-bold text-slate-900">${Number(m.total_inflow).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bento-card rounded-3xl p-6">
          <h4 className="text-sm font-bold text-slate-900 mb-1">Step-by-Step Time-Ordered Paths</h4>
          <p className="text-xs text-slate-500 mb-3">Money moves strictly forward in time (t_start → t_end).</p>
          <div className="space-y-2.5 text-xs max-h-72 overflow-y-auto">
            {paths.slice(0, 6).map((p, i) => (
              <div key={i} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1">
                <div className="flex justify-between font-semibold text-emerald-700">
                  <span>{String(p.hop_count)}-Hop Chain (Time t={String(p.min_step)} → t={String(p.max_step)})</span>
                  <span>${Number(p.total_flow).toLocaleString()}</span>
                </div>
                <div className="text-slate-600 font-mono text-[11px]">
                  {(p.hops as { from: string; to: string; tx_id: string }[]).map((h) => `${h.from} → ${h.to}`).join('  |  ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Backend Detection Logic Pop-up Modal */}
      {selectedEdge && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-view">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-rose-100 flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950">How Backend Detected This Transfer</h3>
                  <p className="text-[11px] font-mono text-slate-500">{selectedEdge.tx_id} • Time Step t={selectedEdge.step}</p>
                </div>
              </div>
              <button onClick={() => setSelectedEdge(null)} className="p-1.5 rounded-full hover:bg-slate-100 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
              <div className="flex justify-between"><span className="text-slate-500">From → To:</span><span className="font-mono font-bold text-slate-900">{selectedEdge.from} → {selectedEdge.to}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Amount & Type:</span><span className="font-bold text-slate-900">${selectedEdge.amount.toLocaleString()} ({selectedEdge.tx_type})</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Status:</span><span className="font-bold text-rose-600">{selectedEdge.is_fraud ? 'Flagged Fraud / Laundering Hop' : 'Normal Transfer'}</span></div>
            </div>

            {/* Visual Backend Pipeline */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" /> Backend Detection Pipeline
              </div>
              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100">
                  <strong className="text-indigo-900">1. Timing & Velocity Check:</strong>
                  <p className="text-indigo-800/80 mt-0.5">
                    Transfer occurred at step <code className="font-mono">t={selectedEdge.step}</code> right after incoming funds arrived—matching rapid pass-through laundering timing.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                  <strong className="text-emerald-900">2. ML Ensemble (XGBoost + RF + Isolation Forest):</strong>
                  <p className="text-emerald-800/80 mt-0.5">
                    Scored receiver balance spike, sender drain ratio, and prior account history to flag anomalous movement.
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-100">
                  <strong className="text-amber-900">3. NetworkX Graph Motif:</strong>
                  <p className="text-amber-800/80 mt-0.5">
                    Linked this hop into a multi-hop Victim → Mule Hub → Mule → Exit chain forward in time.
                  </p>
                </div>
              </div>
            </div>

            <button
              onClick={() => setSelectedEdge(null)}
              className="w-full py-2.5 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
