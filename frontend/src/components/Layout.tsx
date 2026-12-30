import React, { useState } from 'react';
import {
  Activity,
  Database,
  Brain,
  GitFork,
  TrendingUp,
  Target,
  FlaskConical,
  BookOpen,
  Bot,
  FileText,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Cpu,
  PlayCircle,
} from 'lucide-react';
import type { SystemStatus, TabId } from '../types';

interface LayoutProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  status: SystemStatus | null;
  children: React.ReactNode;
}

interface NavItem {
  id: TabId;
  step?: number;
  label: string;
  hint: string;
  howItWorks: string;
  vivaAnswer: string;
  nextTab?: TabId;
  nextLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PHASES: { phase: string; items: NavItem[] }[] = [
  {
    phase: 'Overview',
    items: [
      {
        id: 'overview',
        label: 'Overview Dashboard',
        hint: 'Executive summary of fraud exposure, recoverable funds, and phase workflow.',
        howItWorks:
          'Combines live metrics from the active dataset, XGBoost accuracy, Recovery Priority ranking, and Simulator preservation curve into a single manager briefing.',
        vivaAnswer:
          '"RecoverAI is not just a fraud classifier—it traces stolen money across mule accounts, predicts dissipation, ranks recoverable accounts, and requires human approval before action."',
        nextTab: 'live_investigation',
        nextLabel: 'Live Investigation',
        icon: Activity,
      },
      {
        id: 'live_investigation',
        label: 'Live AI Investigation',
        hint: 'Unified two-panel workspace: animated money flow synchronised with XGBoost, Isolation Forest, LSTM & Graph.',
        howItWorks:
          'Discovers risky accounts from the working dataset and synchronises step-by-step money flow playback with real transaction-level XGBoost/RF, Isolation Forest, LSTM, and NetworkX outputs.',
        vivaAnswer:
          '"As money moves across accounts in the left panel, all four AI models in the right panel update in real time for that exact transaction and account."',
        nextTab: 'money_flow',
        nextLabel: 'Money Flow Sim',
        icon: ShieldCheck,
      },
      {
        id: 'money_flow',
        label: 'Money Flow Simulation',
        hint: 'Interactive animated demonstration of stolen money moving across accounts with AI fraud alerts.',
        howItWorks:
          'Plays back chronological money movement (e.g., Victim -> Account A -> B/C -> D/E) scored by real XGBoost, Random Forest, and Isolation Forest models, triggering an AI Fraud Alert popup on suspicious hops.',
        vivaAnswer:
          '"We simulate money moving step-by-step in real time, score each hop with our trained ML ensemble, and pop up explainable fraud evidence when suspicious behaviour occurs."',
        nextTab: 'processing_centre',
        nextLabel: 'AI Processing Centre',
        icon: PlayCircle,
      },
      {
        id: 'processing_centre',
        label: 'AI Processing Centre',
        hint: 'Visual 12-stage backend pipeline showing how AI analyses a transaction step-by-step.',
        howItWorks:
          'Executes all 12 backend stages (Input -> Validation -> Preprocessing -> Feature Engineering -> ML -> Anomaly -> LSTM -> Graph -> Risk Score -> SHAP -> Investigation -> Assessment) with live inputs/outputs.',
        vivaAnswer:
          '"The AI Processing Centre opens the black box by animating all 12 backend stages and clearly distinguishing model probabilities, anomaly scores, and the final risk score."',
        nextTab: 'datasets',
        nextLabel: 'Transactions',
        icon: Cpu,
      },
    ],
  },
  {
    phase: '1 • Detect',
    items: [
      {
        id: 'datasets',
        step: 1,
        label: 'Transactions',
        hint: 'Upload PaySim/AMLSim CSVs or generate sample transaction data.',
        howItWorks:
          'Auto-detects PaySim or IBM AMLSim columns, saves the untouched raw CSV in data/raw/, normalizes all columns to a unified format in data/normalized/, and checks data quality.',
        vivaAnswer:
          '"We use separate adapters for PaySim and IBM AMLSim, preserve the raw file for auditability, and run quality checks for duplicates, negative amounts, and self-transfers."',
        nextTab: 'ml',
        nextLabel: 'Fraud Risk',
        icon: Database,
      },
      {
        id: 'ml',
        step: 2,
        label: 'Fraud Risk',
        hint: 'Model accuracy, key risk drivers (SHAP), and top flagged transactions.',
        howItWorks:
          'Engineers 13 behavioural features (balance drain %, receiver balance spike, fan-out count), splits data chronologically (75% train / 25% test to avoid future leakage), and trains XGBoost, Random Forest, and Isolation Forest.',
        vivaAnswer:
          '"We combine supervised models (XGBoost, Random Forest) with unsupervised Isolation Forest, evaluate with Precision, Recall, F1, PR-AUC, and ROC-AUC, and explain predictions using SHAP."',
        nextTab: 'graph',
        nextLabel: 'Money Flow',
        icon: Brain,
      },
    ],
  },
  {
    phase: '2 • Trace',
    items: [
      {
        id: 'graph',
        step: 3,
        label: 'Money Flow',
        hint: 'Interactive fund-flow map from victim to mule hubs and exit accounts.',
        howItWorks:
          'Builds a directed temporal NetworkX graph, detects fan-out hubs (1 account splitting to 3+ mules) and fan-in exit nodes (3+ mules consolidating), and reconstructs chronological paths (step_next >= step_prev).',
        vivaAnswer:
          '"We use NetworkX to trace multi-hop laundering paths strictly forward in time and render the interactive subgraph in React Flow."',
        nextTab: 'predictive',
        nextLabel: 'Next Move',
        icon: GitFork,
      },
      {
        id: 'predictive',
        step: 4,
        label: 'Next Move',
        hint: 'Predicted outflow timing and uncertainty intervals.',
        howItWorks:
          'Feeds chronological account transaction sequences into a PyTorch LSTM (with MC-dropout for 95% uncertainty bands) and runs a 2-layer message-passing GNN over the transaction graph.',
        vivaAnswer:
          '"Our PyTorch LSTM predicts the probability and amount of the next fund outflow with uncertainty intervals, while the GNN scores structural propagation risk across connected accounts."',
        nextTab: 'recovery',
        nextLabel: 'Priority List',
        icon: TrendingUp,
      },
    ],
  },
  {
    phase: '3 • Recover',
    items: [
      {
        id: 'recovery',
        step: 5,
        label: 'Priority List',
        hint: 'Ranked accounts with remaining balance and recovery rationale.',
        howItWorks:
          'Computes Priority Score = 100 * (0.40 * Recoverability + 0.35 * Movement Risk + 0.25 * Evidence Strength), clearly separating OBSERVED balances from ESTIMATED recoverable amounts.',
        vivaAnswer:
          '"We rank accounts by trapped balance, dissipation urgency, and evidence strength—and clearly label Observed vs Estimated amounts so analysts never confuse model guesses with actual balances."',
        nextTab: 'simulator',
        nextLabel: 'Simulator',
        icon: Target,
      },
      {
        id: 'simulator',
        step: 6,
        label: 'Simulator',
        hint: 'Simulated funds preserved under timely vs delayed intervention.',
        howItWorks:
          'Runs a reproducible (fixed random seed) synthetic multi-mule dissipation model comparing Freeze Hub First, Hybrid Priority, and Exit Node strategies at different delay hours.',
        vivaAnswer:
          '"The Recovery Simulator proves with reproducible synthetic experiments how much more money is preserved when intervention happens in 1.5 hours vs 8 hours."',
        nextTab: 'rag',
        nextLabel: 'Policy Check',
        icon: FlaskConical,
      },
    ],
  },
  {
    phase: '4 • Report',
    items: [
      {
        id: 'rag',
        step: 7,
        label: 'Policy Check',
        hint: 'Compliance guidelines retrieved with verified citations.',
        howItWorks:
          'Chunks uploaded financial guidelines (FinCEN, FATF, case playbooks), indexes them locally with FAISS / TF-IDF, and returns only grounded excerpts with exact document & chunk citations.',
        vivaAnswer:
          '"Our RAG assistant retrieves exact compliance excerpts from local FAISS/vector storage with source citations and refuses to invent policy if no match is found."',
        nextTab: 'agents',
        nextLabel: 'AI Review',
        icon: BookOpen,
      },
      {
        id: 'agents',
        step: 8,
        label: 'AI Review',
        hint: 'Automated evidence check with human approval gate.',
        howItWorks:
          'Runs 6 specialist agents (Fund Flow, Behaviour, Prediction, Recovery, Evidence Verification, Report). Evidence Verification checks every TX ID against the dataset, then pauses for your manual approval.',
        vivaAnswer:
          '"Six specialist agents call real backend tools, verify every transaction ID against the dataset to prevent hallucinations, and pause at a human-in-the-loop gate before finalizing."',
        nextTab: 'reports',
        nextLabel: 'Reports',
        icon: Bot,
      },
      {
        id: 'reports',
        step: 9,
        label: 'Reports',
        hint: 'Final evidence-backed investigation summary for sign-off.',
        howItWorks:
          'Uses Google Gemini API (or offline Demo Mode) to compile verified transactions, graph paths, SHAP drivers, and recovery priorities into a structured JSON report saved in data/reports/.',
        vivaAnswer:
          '"Every statement in the final report is traceable to [OBS] observed transactions, [MODEL] predictions, or [SIM] simulations—and Demo Mode works completely offline without a paid API key."',
        icon: FileText,
      },
    ],
  },
];

const ALL_ITEMS = PHASES.flatMap((p) => p.items);

export const Layout: React.FC<LayoutProps> = ({ activeTab, onTabChange, status, children }) => {
  const current = ALL_ITEMS.find((n) => n.id === activeTab) || ALL_ITEMS[0];
  const [guideOpen, setGuideOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [logoClicks, setLogoClicks] = useState(0);

  const handleLogoClick = () => {
    const next = logoClicks + 1;
    if (next >= 5) {
      setShowAdvanced((v) => !v);
      setLogoClicks(0);
    } else {
      setLogoClicks(next);
    }
  };

  const coreIds = new Set<TabId>([
    'overview',
    'live_investigation',
    'money_flow',
    'processing_centre',
    'reports',
  ]);

  const visiblePhases = showAdvanced
    ? PHASES
    : [
        {
          phase: 'Workspace',
          items: ALL_ITEMS.filter((it) => coreIds.has(it.id)),
        },
      ];

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Transparent Frosted Glassmorphism Sidebar */}
      <aside className="w-72 shrink-0 border-r border-white/45 bg-white/25 backdrop-blur-2xl shadow-[0_8px_32px_rgba(15,23,42,0.06)] flex flex-col">
        <div
          onClick={handleLogoClick}
          title="RecoverAI (click 5 times to toggle advanced modules)"
          className="px-6 py-6 flex items-center gap-3 cursor-pointer select-none"
        >
          <div className="w-9 h-9 rounded-full bg-slate-950/90 flex items-center justify-center shadow-sm">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight text-slate-950">RecoverAI</h1>
            <p className="text-[11px] text-slate-600 font-medium">
              {showAdvanced ? 'All Modules Unlocked' : 'Recovery Intelligence'}
            </p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-4 py-1 space-y-5">
          {visiblePhases.map((group) => (
            <div key={group.phase}>
              <div className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-widest text-slate-500">
                {group.phase}
              </div>
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => onTabChange(item.id)}
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-[13px] font-semibold transition-all duration-200 cursor-pointer backdrop-blur-md ${
                        active
                          ? 'bg-slate-950/85 text-white shadow-lg shadow-slate-950/20 border border-white/15'
                          : 'bg-white/25 hover:bg-white/55 text-slate-800 hover:text-slate-950 border border-white/45 shadow-[0_2px_10px_rgba(15,23,42,0.03)]'
                      }`}
                    >
                      {showAdvanced && item.step ? (
                        <span
                          className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            active ? 'bg-emerald-400 text-slate-950' : 'bg-white/70 text-slate-700'
                          }`}
                        >
                          {item.step}
                        </span>
                      ) : (
                        <Icon className="w-[18px] h-[18px] shrink-0" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="px-5 py-4 border-t border-white/40 space-y-2 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">Dataset</span>
            <span className="font-mono text-slate-800 font-semibold truncate max-w-[140px]">
              {status?.active_dataset || 'None'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 font-medium">AI Engine</span>
            {status?.live_gemini ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-800 font-semibold">
                <Sparkles className="w-3 h-3" /> Live Gemini
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 font-semibold">
                Demo Mode
              </span>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-14 shrink-0 border-b border-slate-900/5 bg-white/55 backdrop-blur-md px-8 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {current.step && (
                <span className="px-2 py-0.5 rounded-full bg-slate-950 text-white text-[10px] font-semibold">
                  Step {current.step}/9
                </span>
              )}
              <h2 className="text-sm font-bold text-slate-900 truncate">{current.label}</h2>
              <span className="hidden md:inline text-xs text-slate-400">•</span>
              <p className="hidden md:block text-xs text-slate-500 truncate">{current.hint}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setGuideOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium transition cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-indigo-600" />
              Guide
              {guideOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            {current.nextTab && (
              <button
                onClick={() => onTabChange(current.nextTab!)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold transition-all duration-200 shadow-sm cursor-pointer"
              >
                Next: {current.nextLabel} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        <div key={activeTab} className="flex-1 overflow-y-auto px-8 py-6 animate-view subview-surface">
          <div className="max-w-6xl mx-auto space-y-5">
            {/* Collapsible Page-by-Page Explanation & Viva Guide */}
            {guideOpen && (
              <div className="bento-card rounded-2xl px-5 py-4 border-l-4 border-l-indigo-500 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                    How This Step Works
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">{current.howItWorks}</p>
                  <p className="text-xs text-emerald-700 font-medium pt-0.5">
                    <span className="font-bold">If asked in Viva:</span> {current.vivaAnswer}
                  </p>
                </div>
              </div>
            )}

            {children}
          </div>
        </div>
      </main>
    </div>
  );
};
