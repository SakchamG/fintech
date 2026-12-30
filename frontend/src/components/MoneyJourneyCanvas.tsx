import React, { useMemo } from 'react';

export interface SankeyNodeItem {
  id: string;
  simple_label: string;
  original_id: string;
  layer: number;
  is_suspicious: boolean;
  total_in: number;
  total_out: number;
}

export interface SankeyLinkItem {
  tx_id: string;
  source: string;
  target: string;
  source_label: string;
  target_label: string;
  amount: number;
  step: number;
  timestamp: string;
  risk_score: number;
  is_suspicious: boolean;
}

interface SankeyFlowProps {
  nodes: SankeyNodeItem[];
  links: SankeyLinkItem[];
  activeTxId?: string;
  selectedAccountId?: string;
  onSelectTx: (txId: string) => void;
  onSelectAccount: (accountId: string) => void;
  fullscreenHeight?: boolean;
}

export const AnimatedSankeyFlow: React.FC<SankeyFlowProps> = ({
  nodes,
  links,
  activeTxId,
  selectedAccountId,
  onSelectTx,
  onSelectAccount,
  fullscreenHeight = false,
}) => {
  const layout = useMemo(() => {
    const layers = Array.from(new Set(nodes.map((n) => n.layer))).sort((a, b) => a - b);
    const width = 1100;
    const height = 520;
    const colSpan = layers.length > 1 ? (width - 260) / (layers.length - 1) : 0;

    const posMap: Record<string, { x: number; y: number }> = {};
    layers.forEach((layer, colIdx) => {
      const colNodes = nodes.filter((n) => n.layer === layer);
      const spacing = height / (colNodes.length + 1);
      colNodes.forEach((n, rIdx) => {
        posMap[n.id] = {
          x: layers.length === 1 ? width / 2 : 135 + colIdx * colSpan,
          y: spacing * (rIdx + 1),
        };
      });
    });

    const maxAmt = Math.max(1, ...links.map((l) => l.amount));
    return { width, height, posMap, maxAmt };
  }, [nodes, links]);

  const activeLink = links.find((l) => l.tx_id === activeTxId);

  return (
    <div
      className={`relative w-full overflow-x-auto rounded-2xl border border-slate-800/80 shadow-2xl ${
        fullscreenHeight ? 'h-full min-h-[500px]' : 'h-[400px]'
      }`}
      style={{
        backgroundColor: '#070b14',
        backgroundImage: 'radial-gradient(rgba(148, 163, 184, 0.14) 1px, transparent 1px)',
        backgroundSize: '26px 26px',
      }}
    >
      <style>{`
        @keyframes flowDash {
          to { stroke-dashoffset: -22; }
        }
        @keyframes nodePulse {
          0%, 100% { box-shadow: 0 0 0 4px rgba(250, 204, 21, 0.18), 0 0 24px rgba(250, 204, 21, 0.38); }
          50% { box-shadow: 0 0 0 8px rgba(250, 204, 21, 0.06), 0 0 36px rgba(250, 204, 21, 0.58); }
        }
        .sankey-edge-active {
          stroke-dasharray: 12 10;
          filter: drop-shadow(0 0 8px rgba(250, 204, 21, 0.85));
          animation: flowDash 0.75s linear infinite;
        }
        .sankey-node-active {
          animation: nodePulse 1.5s infinite ease-in-out;
        }
      `}</style>

      <div className="relative w-full min-w-[780px] h-full">
        {/* SVG Curves */}
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {links.map((lnk) => {
            const a = layout.posMap[lnk.source];
            const b = layout.posMap[lnk.target];
            if (!a || !b) return null;
            const dx = (b.x - a.x) * 0.52;
            const d = `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
            const w = Math.max(2.5, Math.min(11, 2.5 + (lnk.amount / layout.maxAmt) * 8.5));
            const isActive = lnk.tx_id === activeTxId;

            return (
              <g key={lnk.tx_id}>
                <path
                  d={d}
                  fill="none"
                  stroke={lnk.is_suspicious ? 'rgba(127, 29, 29, 0.58)' : 'rgba(16, 185, 129, 0.45)'}
                  strokeWidth={w}
                  strokeLinecap="round"
                />
                {isActive && (
                  <path
                    d={d}
                    fill="none"
                    stroke="#facc15"
                    strokeWidth={Math.max(3.5, w * 0.72)}
                    strokeLinecap="round"
                    className="sankey-edge-active"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {/* Floating Amount Pill Labels */}
        {links.map((lnk, idx) => {
          const a = layout.posMap[lnk.source];
          const b = layout.posMap[lnk.target];
          if (!a || !b) return null;
          const isActive = lnk.tx_id === activeTxId;
          if (!isActive && links.length > 12) return null;
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2 + ((idx % 2 === 0 ? -1 : 1) * 10);

          return (
            <button
              key={`lbl-${lnk.tx_id}`}
              onClick={() => onSelectTx(lnk.tx_id)}
              style={{
                left: `${(mx / layout.width) * 100}%`,
                top: `${(my / layout.height) * 100}%`,
                transform: `translate(-50%, -50%) scale(${isActive ? 1.12 : 1})`,
              }}
              className={`absolute z-10 font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full transition-all cursor-pointer ${
                isActive
                  ? 'bg-gradient-to-r from-yellow-400 to-amber-500 text-amber-950 border border-yellow-200 shadow-[0_0_16px_rgba(250,204,21,0.65)]'
                  : 'bg-slate-900/90 text-slate-100 border border-slate-700/70 hover:border-slate-500'
              }`}
            >
              ${Math.round(lnk.amount).toLocaleString()}
            </button>
          );
        })}

        {/* Account Cards */}
        {nodes.map((n) => {
          const p = layout.posMap[n.id];
          if (!p) return null;
          const isActive = activeLink?.source === n.id || activeLink?.target === n.id || n.id === selectedAccountId;
          const role =
            n.simple_label === 'Origin'
              ? 'Origin'
              : n.total_out > 0 && n.total_in > 0
                ? 'Relay'
                : n.total_in > 0
                  ? 'Exit'
                  : 'Source';

          return (
            <div
              key={n.id}
              onClick={() => onSelectAccount(n.id)}
              style={{
                left: `${(p.x / layout.width) * 100}%`,
                top: `${(p.y / layout.height) * 100}%`,
                transform: 'translate(-50%, -50%)',
                background: n.is_suspicious
                  ? 'linear-gradient(145deg, rgba(127, 29, 29, 0.88), rgba(69, 10, 10, 0.94))'
                  : 'linear-gradient(145deg, rgba(6, 95, 70, 0.88), rgba(2, 44, 34, 0.94))',
              }}
              className={`absolute z-20 w-[166px] px-3.5 py-2.5 rounded-2xl cursor-pointer transition-all duration-200 hover:scale-[1.03] shadow-xl ${
                isActive
                  ? 'border-2 border-yellow-400 sankey-node-active'
                  : n.is_suspicious
                    ? 'border border-red-400/45'
                    : 'border border-emerald-400/45'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span className="text-xs font-bold text-white truncate">{n.simple_label}</span>
                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/35 text-rose-100">
                  {role}
                </span>
              </div>
              <div className="font-mono text-[10px] text-rose-200/80 truncate">{n.original_id}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
