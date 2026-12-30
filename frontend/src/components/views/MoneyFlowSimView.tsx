import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Cpu, GitFork, History, ShieldAlert, X } from 'lucide-react';
import { api } from '../../services/api';

interface FlowReason {
  reason: string;
  evidence: string;
  severity: string;
}

interface FlowEvent {
  tx_id: string;
  step: number;
  timestamp: string;
  tx_type: string;
  src_account: string;
  dst_account: string;
  amount: number;
  xgb_prob: number;
  rf_prob: number;
  anomaly_score: number;
  risk_score: number;
  risk_level: string;
  is_suspicious: boolean;
  reasons: FlowReason[];
  feature_snapshot: Record<string, unknown>;
}

interface FlowNode {
  id: string;
  label: string;
  layer: number;
  is_suspicious: boolean;
  max_risk_score: number;
  total_in: number;
  total_out: number;
}

interface MoneyFlowSimProps {
  initialAccount?: string;
  onOpenProcessingCentre: (txId: string, mode: 'demo_inr' | 'dataset') => void;
  onOpenGraphInvestigation: (account: string) => void;
}

export const MoneyFlowSimView: React.FC<MoneyFlowSimProps> = ({
  initialAccount,
  onOpenProcessingCentre,
  onOpenGraphInvestigation,
}) => {
  const [mode, setMode] = useState<'demo_inr' | 'dataset'>(initialAccount ? 'dataset' : 'demo_inr');
  const [customAccount, setCustomAccount] = useState(initialAccount || '');
  const [simData, setSimData] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);

  // Particle-flight animation state: `done` = completed transfers, `flightProgress` = 0..1 when flying
  const [done, setDone] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<number>(1);
  const [flightProgress, setFlightProgress] = useState<number | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<string | null>(null);
  const [popupEvent, setPopupEvent] = useState<FlowEvent | null>(null);
  const [impactNode, setImpactNode] = useState<string | null>(null);

  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});

  const loadSimulation = async (targetMode: 'demo_inr' | 'dataset', acct?: string) => {
    setLoading(true);
    setPlaying(false);
    setFlightProgress(null);
    setDone(0);
    setPopupEvent(null);
    try {
      const res = await api.getMoneyFlowSimulation(targetMode, acct);
      setSimData(res);
      const nodes = (res.nodes as FlowNode[] | undefined) || [];
      if (nodes.length > 0) setSelectedAccount(nodes[0].id);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialAccount) {
      setMode('dataset');
      setCustomAccount(initialAccount);
      loadSimulation('dataset', initialAccount);
    }
  }, [initialAccount]);

  useEffect(() => {
    loadSimulation(mode, mode === 'dataset' && customAccount.trim() ? customAccount.trim() : undefined);
  }, [mode]);

  const currency = String(simData?.currency || '₹');
  const rawNodes = (simData?.nodes as FlowNode[] | undefined) || [];
  const events = (simData?.events as FlowEvent[] | undefined) || [];

  const money = (n: number) => `${currency}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Layout nodes proportionally on 1100x540 SVG stage
  const stageLayout = useMemo(() => {
    const W = 170;
    const H = 84;
    const layers = Array.from(new Set(rawNodes.map((n) => n.layer ?? 0))).sort((a, b) => a - b);
    const colSpan = layers.length > 1 ? (900 - 40) / (layers.length - 1) : 0;
    const pos: Record<string, { x: number; y: number; role: string }> = {};

    layers.forEach((layer, colIdx) => {
      const colNodes = rawNodes.filter((n) => (n.layer ?? 0) === layer);
      const spacing = 540 / (colNodes.length + 1);
      colNodes.forEach((n, rIdx) => {
        const role =
          colIdx === 0
            ? 'Origin'
            : n.total_out > 0 && n.total_in > 0
              ? colIdx === 1
                ? 'Hub'
                : 'Mule'
              : 'Exit';
        pos[n.id] = {
          x: layers.length === 1 ? 460 : 25 + colIdx * colSpan,
          y: Math.max(16, Math.min(440, spacing * (rIdx + 1) - H / 2)),
          role,
        };
      });
    });

    const maxAmt = Math.max(1, ...events.map((e) => e.amount));
    return { W, H, pos, maxAmt };
  }, [rawNodes, events]);

  // Animate particle flight along active edge
  useEffect(() => {
    if (!playing) return;
    if (done >= events.length) {
      setPlaying(false);
      setFlightProgress(null);
      return;
    }

    let rafId = 0;
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    const dur = 1200 / speed;
    const start = performance.now();

    const frame = (now: number) => {
      const k = Math.min(1, (now - start) / dur);
      const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      setFlightProgress(eased);
      if (k < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        const arrivedTx = events[done];
        setFlightProgress(null);
        setImpactNode(arrivedTx?.dst_account || null);
        setTimeout(() => setImpactNode(null), 650);
        setDone((d) => d + 1);
        delayTimer = setTimeout(() => {}, 350 / speed);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      if (delayTimer) clearTimeout(delayTimer);
    };
  }, [playing, done, events, speed]);

  // Compute live running balances up to `done`
  const { bal, totalLeftOrigin, reachedExit, heldInMules } = useMemo(() => {
    const b: Record<string, number> = {};
    const g: Record<string, number> = {};
    rawNodes.forEach((n) => {
      b[n.id] = 0;
      g[n.id] = 0;
    });
    events.slice(0, done).forEach((t) => {
      b[t.src_account] = (b[t.src_account] || 0) - t.amount;
      b[t.dst_account] = (b[t.dst_account] || 0) + t.amount;
      g[t.dst_account] = (g[t.dst_account] || 0) + t.amount;
    });
    const originId = rawNodes[0]?.id;
    const exitNodes = rawNodes.filter((n) => n.total_out === 0 && n.total_in > 0).map((n) => n.id);
    const leftOrigin = originId ? Math.max(0, -(b[originId] || 0)) : 0;
    const exitSum = exitNodes.reduce((acc, id) => acc + (g[id] || 0), 0);
    return {
      bal: b,
      got: g,
      totalLeftOrigin: leftOrigin,
      reachedExit: exitSum,
      heldInMules: Math.max(0, leftOrigin - exitSum),
    };
  }, [rawNodes, events, done]);

  const activeIdx = flightProgress !== null ? done : Math.max(0, done - 1);
  const activeTx = events[activeIdx] || events[0] || null;
  const activeAcct = selectedAccount || activeTx?.dst_account || rawNodes[0]?.id || '';
  const activeHistory = events.slice(0, done).filter((e) => e.src_account === activeAcct || e.dst_account === activeAcct);

  // Compute glowing particle coordinates along current SVG path
  const particleDots = useMemo(() => {
    if (flightProgress === null || !events[done]) return [];
    const pathEl = pathRefs.current[events[done].tx_id];
    if (!pathEl) return [];
    const len = pathEl.getTotalLength();
    return Array.from({ length: 7 }, (_, i) => {
      const pt = pathEl.getPointAtLength(Math.max(0, flightProgress * len - i * 13));
      return { x: pt.x, y: pt.y, r: 8.5 - i * 0.9, opacity: 1 - i * 0.13, isHead: i === 0 };
    });
  }, [flightProgress, done, events]);

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      setFlightProgress(null);
    } else {
      if (done >= events.length) setDone(0);
      setPlaying(true);
    }
  };

  return (
    <div className="rounded-3xl bg-[#070b16] text-[#eef2ff] p-6 space-y-4 border border-[#22304d] shadow-2xl">
      {/* Header & Controls */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-[#ff4d5e] shadow-[0_0_12px_#ff4d5e] animate-ping" />
          <div>
            <h2 className="text-lg font-bold tracking-tight">Live Money Flow Simulation</h2>
            <p className="text-[11px] text-[#93a0bd]">{String(simData?.source_label || 'Loading...')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'demo_inr' | 'dataset')}
            className="bg-[#17233f] border border-[#22304d] text-[#eef2ff] rounded-xl h-10 px-3 text-xs font-medium"
          >
            <option value="demo_inr">Demo Scenario (₹2,00,000 Ring)</option>
            <option value="dataset">Active Dataset Ring</option>
          </select>

          <input
            value={customAccount}
            onChange={(e) => setCustomAccount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customAccount.trim()) {
                setMode('dataset');
                loadSimulation('dataset', customAccount.trim());
              }
            }}
            placeholder="Custom Account (e.g. C_MULE_HUB_07)"
            className="bg-[#17233f] border border-[#22304d] text-[#eef2ff] rounded-xl h-10 px-3 text-xs font-mono w-48"
          />
          <button
            onClick={() => {
              setMode('dataset');
              loadSimulation('dataset', customAccount.trim() || undefined);
            }}
            className="bg-[#17233f] hover:bg-[#213257] border border-[#22304d] rounded-xl h-10 px-3.5 text-xs font-semibold cursor-pointer"
          >
            Load
          </button>

          <button
            onClick={togglePlay}
            disabled={loading || events.length === 0}
            className="bg-[#22d3a0] hover:shadow-[0_0_20px_#22d3a066] text-[#03231a] font-bold rounded-xl h-10 px-4 text-xs cursor-pointer transition"
          >
            {playing ? '❚❚ Pause' : done >= events.length && events.length > 0 ? '↻ Replay' : '▶ Start'}
          </button>
          <button
            onClick={() => { setPlaying(false); setFlightProgress(null); setDone((d) => Math.max(0, d - 1)); }}
            className="bg-[#17233f] hover:bg-[#213257] border border-[#22304d] rounded-xl h-10 px-3 text-xs cursor-pointer"
          >
            ←
          </button>
          <button
            onClick={() => { setPlaying(false); setFlightProgress(null); setDone((d) => Math.min(events.length, d + 1)); }}
            className="bg-[#17233f] hover:bg-[#213257] border border-[#22304d] rounded-xl h-10 px-3 text-xs cursor-pointer"
          >
            →
          </button>
          <button
            onClick={() => { setPlaying(false); setFlightProgress(null); setDone(0); }}
            className="bg-[#17233f] hover:bg-[#213257] border border-[#22304d] rounded-xl h-10 px-3 text-xs cursor-pointer"
          >
            ↻ Reset
          </button>
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="bg-[#17233f] border border-[#22304d] text-[#eef2ff] rounded-xl h-10 px-2.5 text-xs"
          >
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
          </select>
        </div>
      </header>

      {/* 4 Live KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
          <span className="text-xs text-[#93a0bd]">Left origin</span>
          <b className="block text-2xl font-bold mt-0.5 tabular-nums">{money(totalLeftOrigin)}</b>
        </div>
        <div className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
          <span className="text-xs text-[#93a0bd]">Reached exit accounts</span>
          <b className="block text-2xl font-bold mt-0.5 text-[#ff4d5e] tabular-nums">{money(reachedExit)}</b>
        </div>
        <div className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
          <span className="text-xs text-[#93a0bd]">Held in hub & mules</span>
          <b className="block text-2xl font-bold mt-0.5 text-[#ffcc33] tabular-nums">{money(heldInMules)}</b>
        </div>
        <div className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
          <span className="text-xs text-[#93a0bd]">Transfers shown</span>
          <b className="block text-2xl font-bold mt-0.5 tabular-nums">{done} / {events.length}</b>
        </div>
      </section>

      {/* Live Transaction Story Banner */}
      <section className="rounded-2xl bg-[#0f1729] border border-[#5a4a16] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <strong className="text-[#ffcc33] font-mono">
            {done === 0 && flightProgress === null ? 'Ready' : `Tx ${activeIdx + 1}/${events.length} (${activeTx?.tx_id})`}
          </strong>
          <code className="font-mono text-[#eef2ff] bg-[#070b16] px-2.5 py-1 rounded-lg border border-[#22304d]">
            {activeTx ? `${activeTx.src_account} → ${activeTx.dst_account}` : 'Press Start to replay the money trail'}
          </code>
          {activeTx && <span className="font-bold text-[#22d3a0] font-mono">{money(activeTx.amount)}</span>}
          {activeTx && <span className="text-[#93a0bd]">{activeTx.reasons[0]?.reason}</span>}
        </div>
        {activeTx && activeTx.is_suspicious && (
          <button
            onClick={() => setPopupEvent(activeTx)}
            className="px-3 py-1 rounded-full bg-[#ff4d5e] text-white text-[11px] font-bold cursor-pointer"
          >
            Why Flagged?
          </button>
        )}
      </section>

      {/* Segmented Timeline Progress Bars */}
      <nav className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, events.length)}, minmax(0, 1fr))` }}>
        {events.map((ev, i) => {
          const pct = i < done ? 100 : flightProgress !== null && i === done ? Math.round(flightProgress * 100) : 0;
          return (
            <button
              key={ev.tx_id}
              onClick={() => { setPlaying(false); setFlightProgress(null); setDone(i + 1); }}
              title={`${ev.tx_id}: ${ev.src_account} -> ${ev.dst_account}`}
              className="py-2 cursor-pointer"
            >
              <div className="h-1.5 rounded-full bg-[#24324f] overflow-hidden">
                <div
                  className="h-full transition-all duration-100"
                  style={{ width: `${pct}%`, background: i < done ? '#ff4d5e' : '#ffcc33' }}
                />
              </div>
            </button>
          );
        })}
      </nav>

      {/* Main Graph + Side Evidence Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Animated SVG Money Flow Graph */}
        <section className="xl:col-span-8 rounded-2xl bg-[#0f1729] border border-[#22304d] p-4 overflow-x-auto">
          <div className="text-xs font-semibold mb-2 text-[#eef2ff]">
            Network <span className="text-[#93a0bd] font-normal">(click an account to inspect history)</span>
          </div>
          <svg viewBox="0 0 1100 540" className="w-full min-w-[740px] h-auto block">
            {/* Edges */}
            {events.map((ev, i) => {
              const a = stageLayout.pos[ev.src_account];
              const b = stageLayout.pos[ev.dst_account];
              if (!a || !b) return null;
              const x1 = a.x + stageLayout.W;
              const y1 = a.y + stageLayout.H / 2;
              const x2 = b.x;
              const y2 = b.y + stageLayout.H / 2;
              const mx = (x1 + x2) / 2;
              const d = `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
              const isDone = i < done;
              const isActive = flightProgress !== null && i === done;
              const sw = 2 + Math.sqrt(ev.amount) / 28;

              return (
                <path
                  key={ev.tx_id}
                  ref={(el) => { pathRefs.current[ev.tx_id] = el; }}
                  d={d}
                  fill="none"
                  stroke={isActive ? '#ffcc33' : isDone ? '#ff4d5e99' : '#2b3a5c'}
                  strokeWidth={Math.min(11, sw)}
                  strokeLinecap="round"
                  strokeDasharray={isActive ? '14 8' : isDone ? '10 8' : undefined}
                />
              );
            })}

            {/* Amount Pill Tags */}
            {events.map((ev, i) => {
              const a = stageLayout.pos[ev.src_account];
              const b = stageLayout.pos[ev.dst_account];
              if (!a || !b) return null;
              const x1 = a.x + stageLayout.W;
              const y1 = a.y + stageLayout.H / 2;
              const x2 = b.x;
              const y2 = b.y + stageLayout.H / 2;
              const px = x1 + (x2 - x1) * (i % 2 === 0 ? 0.38 : 0.62);
              const py = y1 + (y2 - y1) * (i % 2 === 0 ? 0.38 : 0.62);
              const isActive = flightProgress !== null && i === done;
              const isDone = i < done;

              return (
                <g key={`tag-${ev.tx_id}`} transform={`translate(${px} ${py})`} onClick={() => { setPlaying(false); setDone(i + 1); }} className="cursor-pointer">
                  <rect x="-46" y="-12" width="92" height="24" rx="12" fill={isActive ? '#ffcc33' : '#0b1324'} stroke={isActive ? '#ffcc33' : isDone ? '#ff4d5e88' : '#22304d'} />
                  <text y="4" textAnchor="middle" fontSize="11" fontWeight="700" fontFamily="monospace" fill={isActive ? '#191200' : isDone ? '#eef2ff' : '#93a0bd'}>
                    {money(ev.amount)}
                  </text>
                </g>
              );
            })}

            {/* Account Nodes */}
            {rawNodes.map((n, idx) => {
              const p = stageLayout.pos[n.id];
              if (!p) return null;
              const touched = events.slice(0, done).some((e) => e.src_account === n.id || e.dst_account === n.id);
              const isCurr = activeTx && (activeTx.src_account === n.id || activeTx.dst_account === n.id);
              const isSel = selectedAccount === n.id;
              const val = idx === 0 ? Math.max(0, -(bal[n.id] || 0)) : Math.max(0, bal[n.id] || 0);

              return (
                <g key={n.id} transform={`translate(${p.x} ${p.y})`} onClick={() => setSelectedAccount(n.id)} className="cursor-pointer">
                  <rect
                    width={stageLayout.W}
                    height={stageLayout.H}
                    rx="14"
                    fill={touched && n.is_suspicious ? '#4a1420' : '#141f37'}
                    stroke={isCurr ? '#ffcc33' : isSel ? '#7db4ff' : touched && n.is_suspicious ? '#ff4d5e' : '#33456b'}
                    strokeWidth={isCurr || isSel ? 3 : 1.5}
                  />
                  <text x="14" y="24" fontSize="13" fontWeight="700" fill="#eef2ff">{p.role}</text>
                  <text x="14" y="42" fontSize="10.5" fontFamily="monospace" fill="#c3cde6">{n.id}</text>
                  <text x="14" y="68" fontSize="13.5" fontWeight="700" fontFamily="monospace" fill="#eef2ff">
                    {(idx === 0 ? 'Sent ' : 'Holds ') + money(val)}
                  </text>
                </g>
              );
            })}

            {/* Glowing Particle Trail & Impact Ring */}
            {particleDots.map((d, i) => (
              <circle
                key={i}
                cx={d.x}
                cy={d.y}
                r={d.r}
                fill={d.isHead ? '#ffffff' : '#ffcc33'}
                opacity={d.opacity}
                style={{ filter: 'drop-shadow(0 0 8px #ffcc33)' }}
              />
            ))}
            {impactNode && stageLayout.pos[impactNode] && (
              <circle
                cx={stageLayout.pos[impactNode].x}
                cy={stageLayout.pos[impactNode].y + stageLayout.H / 2}
                r="26"
                fill="none"
                stroke="#ffcc33"
                strokeWidth="3"
                className="animate-ping"
              />
            )}
          </svg>
        </section>

        {/* Side Evidence Panel */}
        <aside className="xl:col-span-4 space-y-4">
          {/* Risk Gauge */}
          <section className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
            <h3 className="text-xs font-bold mb-3">Risk score · {activeTx?.tx_id || '—'}</h3>
            <div className="flex items-center gap-4">
              <svg viewBox="0 0 104 104" className="w-24 shrink-0">
                <circle cx="52" cy="52" r="42" fill="none" stroke="#24324f" strokeWidth="10" />
                <circle
                  cx="52"
                  cy="52"
                  r="42"
                  fill="none"
                  stroke="#ff4d5e"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={264}
                  strokeDashoffset={264 * (1 - (activeTx?.risk_score ?? 0) / 100)}
                  transform="rotate(-90 52 52)"
                  style={{ transition: 'stroke-dashoffset 0.8s ease' }}
                />
                <text x="52" y="59" textAnchor="middle" fill="#eef2ff" fontSize="20" fontWeight="700" fontFamily="monospace">
                  {(activeTx?.risk_score ?? 0).toFixed(1)}
                </text>
              </svg>
              <p className="text-xs text-[#93a0bd] leading-relaxed">
                {activeTx?.reasons[0]?.reason || 'Start simulation to inspect real-time risk scoring.'}
              </p>
            </div>
          </section>

          {/* Model Evidence Meters */}
          <section className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4 space-y-2.5 text-xs">
            <h3 className="font-bold">Model evidence · {activeTx?.tx_id || '—'}</h3>
            <div>
              <div className="flex justify-between mb-1"><span>XGBoost</span><b>{((activeTx?.xgb_prob ?? 0) * 100).toFixed(1)}%</b></div>
              <div className="h-2 rounded bg-[#24324f] overflow-hidden"><div className="h-full bg-[#ff4d5e]" style={{ width: `${(activeTx?.xgb_prob ?? 0) * 100}%` }} /></div>
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Random Forest</span><b>{((activeTx?.rf_prob ?? 0) * 100).toFixed(1)}%</b></div>
              <div className="h-2 rounded bg-[#24324f] overflow-hidden"><div className="h-full bg-[#ff4d5e]" style={{ width: `${(activeTx?.rf_prob ?? 0) * 100}%` }} /></div>
            </div>
            <div>
              <div className="flex justify-between mb-1"><span>Isolation Forest (limit 0.65)</span><b>{(activeTx?.anomaly_score ?? 0).toFixed(3)}</b></div>
              <div className="h-2 rounded bg-[#24324f] overflow-hidden"><div className="h-full bg-[#ffcc33]" style={{ width: `${(activeTx?.anomaly_score ?? 0) * 100}%` }} /></div>
            </div>
            {activeTx && (
              <button
                onClick={() => onOpenProcessingCentre(activeTx.tx_id, mode)}
                className="w-full mt-1 py-2 rounded-xl bg-[#17233f] hover:bg-[#213257] border border-[#22304d] text-xs font-semibold cursor-pointer"
              >
                Open 12-Stage AI Analysis →
              </button>
            )}
          </section>

          {/* Account History */}
          <section className="rounded-2xl bg-[#0f1729] border border-[#22304d] p-4">
            <h3 className="text-xs font-bold mb-2 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#22d3a0]" /> History · <span className="font-mono">{activeAcct}</span>
            </h3>
            <ul className="space-y-1.5 text-[11px] font-mono max-h-40 overflow-y-auto">
              {activeHistory.length === 0 ? (
                <li className="text-[#93a0bd]">No transfers reached this account yet</li>
              ) : (
                activeHistory.map((h) => {
                  const isOut = h.src_account === activeAcct;
                  return (
                    <li key={h.tx_id} className="flex justify-between py-1 border-b border-[#22304d]">
                      <span className={isOut ? 'text-[#ff4d5e]' : 'text-[#22d3a0]'}>
                        {isOut ? `OUT → ${h.dst_account}` : `IN ← ${h.src_account}`}
                      </span>
                      <b>{money(h.amount)}</b>
                    </li>
                  );
                })
              )}
            </ul>
          </section>
        </aside>
      </div>

      {/* AI Fraud Detection Popup Modal */}
      {popupEvent && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5 text-rose-600" />
                </div>
                <div>
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">POTENTIAL FRAUD DETECTED</span>
                  <h3 className="text-base font-bold mt-1">{popupEvent.tx_id} • {money(popupEvent.amount)}</h3>
                </div>
              </div>
              <button onClick={() => setPopupEvent(null)} className="p-1.5 rounded-full hover:bg-slate-100 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> Why did AI detect this?</div>
              {popupEvent.reasons.map((r, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-rose-50 border border-rose-100">
                  <div className="font-medium">{r.reason}</div>
                  <div className="font-mono text-[10px] text-slate-500">{r.evidence}</div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => { setPopupEvent(null); onOpenProcessingCentre(popupEvent.tx_id, mode); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-slate-950 text-white text-xs font-semibold cursor-pointer">
                <Cpu className="w-3.5 h-3.5" /> View AI Analysis
              </button>
              <button onClick={() => { setPopupEvent(null); onOpenGraphInvestigation(popupEvent.src_account); }} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer">
                <GitFork className="w-3.5 h-3.5" /> View Path
              </button>
              <button onClick={() => setPopupEvent(null)} className="px-4 py-2 rounded-full border border-slate-200 text-xs font-semibold cursor-pointer">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
