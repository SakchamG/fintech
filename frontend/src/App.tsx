import { useEffect, useState } from 'react';
import { Layout } from './components/Layout';
import { OverviewView } from './components/views/OverviewView';
import { LiveInvestigationView } from './components/views/LiveInvestigationView';
import { MoneyFlowSimView } from './components/views/MoneyFlowSimView';
import { ProcessingCentreView } from './components/views/ProcessingCentreView';
import { DatasetView } from './components/views/DatasetView';
import { MLView } from './components/views/MLView';
import { GraphView } from './components/views/GraphView';
import { PredictiveView } from './components/views/PredictiveView';
import { RecoveryView } from './components/views/RecoveryView';
import { SimulatorView } from './components/views/SimulatorView';
import { RagView } from './components/views/RagView';
import { AgentsView } from './components/views/AgentsView';
import { ReportsView } from './components/views/ReportsView';
import { api } from './services/api';
import type { SystemStatus, TabId } from './types';

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [traceTxId, setTraceTxId] = useState<string | undefined>(undefined);
  const [traceMode, setTraceMode] = useState<'demo_inr' | 'dataset'>('demo_inr');
  const [simAccount, setSimAccount] = useState<string | undefined>(undefined);

  const refreshStatus = async () => {
    try {
      const res = await api.getStatus();
      setStatus(res);
    } catch {
      // Backend starting up
    }
  };

  useEffect(() => {
    refreshStatus();
  }, []);

  const handleOpenProcessingCentre = (txId: string, mode: 'demo_inr' | 'dataset') => {
    setTraceTxId(txId);
    setTraceMode(mode);
    setActiveTab('processing_centre');
  };

  const handleOpenGraphInvestigation = () => {
    setActiveTab('graph');
  };

  const handleInspectInMoneyFlow = (account: string) => {
    setSimAccount(account);
    setActiveTab('money_flow');
  };

  return (
    <Layout activeTab={activeTab} onTabChange={setActiveTab} status={status}>
      {activeTab === 'overview' && (
        <OverviewView
          status={status}
          onNavigate={setActiveTab}
          onRefreshStatus={refreshStatus}
          onInspectAccount={handleInspectInMoneyFlow}
        />
      )}
      {activeTab === 'live_investigation' && (
        <LiveInvestigationView onInspectInMoneyFlow={handleInspectInMoneyFlow} />
      )}
      {activeTab === 'money_flow' && (
        <MoneyFlowSimView
          initialAccount={simAccount}
          onOpenProcessingCentre={handleOpenProcessingCentre}
          onOpenGraphInvestigation={handleOpenGraphInvestigation}
        />
      )}
      {activeTab === 'processing_centre' && (
        <ProcessingCentreView initialTxId={traceTxId} initialMode={traceMode} />
      )}
      {activeTab === 'datasets' && <DatasetView onDatasetChanged={refreshStatus} />}
      {activeTab === 'ml' && <MLView />}
      {activeTab === 'graph' && <GraphView />}
      {activeTab === 'predictive' && <PredictiveView />}
      {activeTab === 'recovery' && <RecoveryView />}
      {activeTab === 'simulator' && <SimulatorView />}
      {activeTab === 'rag' && <RagView />}
      {activeTab === 'agents' && <AgentsView />}
      {activeTab === 'reports' && <ReportsView />}
    </Layout>
  );
}

export default App;
