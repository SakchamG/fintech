const API_BASE = '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  getStatus: () => request<import('../types').SystemStatus>('/system/status'),
  listDatasets: () => request<{ datasets: import('../types').DatasetSummary[]; active_dataset: string | null }>('/datasets'),
  generateSampleDataset: (schema_type: 'paysim' | 'amlsim', num_rows = 800) =>
    request<import('../types').DatasetSummary>('/datasets/sample', {
      method: 'POST',
      body: JSON.stringify({ schema_type, num_rows }),
    }),
  activateDataset: (dataset_id: string) =>
    request<{ active_dataset: string }>(`/datasets/${dataset_id}/activate`, { method: 'POST' }),
  deleteDataset: (dataset_id: string) =>
    request<{ deleted: string; active_dataset: string | null }>(`/datasets/${dataset_id}`, { method: 'DELETE' }),
  uploadDataset: async (file: File, schemaHint?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (schemaHint) form.append('schema_hint', schemaHint);
    const res = await fetch(`${API_BASE}/datasets/upload`, {
      method: 'POST',
      body: form,
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json() as Promise<import('../types').DatasetSummary>;
  },

  // ML Intelligence
  trainML: (dataset_id?: string) =>
    request<Record<string, unknown>>('/ml/train', {
      method: 'POST',
      body: JSON.stringify({ dataset_id }),
    }),
  getMLSummary: () => request<Record<string, unknown>>('/ml/summary'),

  // Graph Intelligence
  analyzeGraph: (dataset_id?: string, focus_account?: string, max_hops = 3) =>
    request<Record<string, unknown>>('/graph/analyze', {
      method: 'POST',
      body: JSON.stringify({ dataset_id, focus_account, max_hops }),
    }),

  // Predictive AI
  trainPredictive: (dataset_id?: string) =>
    request<Record<string, unknown>>('/predictive/analyze', {
      method: 'POST',
      body: JSON.stringify({ dataset_id }),
    }),

  // Recovery Optimisation
  prioritizeRecovery: (dataset_id?: string) =>
    request<Record<string, unknown>>('/recovery/prioritize', {
      method: 'POST',
      body: JSON.stringify({ dataset_id }),
    }),

  // Recovery Simulator
  runSimulation: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/simulator/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // RAG
  listRagDocs: () => request<Record<string, unknown>>('/rag/documents'),
  seedRagDocs: () => request<Record<string, unknown>>('/rag/seed', { method: 'POST' }),
  uploadRagDoc: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`${API_BASE}/rag/upload`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },
  queryRag: (query: string, top_k = 4) =>
    request<Record<string, unknown>>('/rag/query', {
      method: 'POST',
      body: JSON.stringify({ query, top_k }),
    }),

  // Agentic AI
  runInvestigation: (target_account?: string, human_approved = false, thread_id?: string) =>
    request<Record<string, unknown>>('/agents/investigate', {
      method: 'POST',
      body: JSON.stringify({ target_account, human_approved, thread_id }),
    }),

  // Reports
  listReports: () => request<{ reports: Record<string, unknown>[] }>('/reports'),
  generateReport: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/reports/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Real-Time Money Flow Simulation & 12-Stage AI Processing Centre
  getMoneyFlowSimulation: (mode: 'demo_inr' | 'dataset' = 'demo_inr', account?: string) =>
    request<Record<string, unknown>>(
      `/simulation/money-flow?mode=${mode}${account ? `&account=${encodeURIComponent(account)}` : ''}`
    ),
  tracePipeline: (tx_id?: string, mode: 'demo_inr' | 'dataset' = 'demo_inr') =>
    request<Record<string, unknown>>('/pipeline/trace-transaction', {
      method: 'POST',
      body: JSON.stringify({ tx_id, mode }),
    }),
  investigateFundFlow: (payload: { dataset_id?: string; tx_id?: string; account?: string }) =>
    request<Record<string, unknown>>('/graph/investigate-flow', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Unified Live Investigation & Risky Account Discovery
  getRiskyAccounts: (dataset_id?: string) =>
    request<Record<string, unknown>>(
      dataset_id ? `/investigation/risky-accounts?dataset_id=${encodeURIComponent(dataset_id)}` : '/investigation/risky-accounts'
    ),
  getLiveWorkspace: (payload: { account?: string; dataset_id?: string; max_hops?: number }) =>
    request<Record<string, unknown>>('/investigation/workspace', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  explainStep: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/investigation/explain-step', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  askRecoverAI: (question: string, context: Record<string, unknown>) =>
    request<Record<string, unknown>>('/investigation/ask', {
      method: 'POST',
      body: JSON.stringify({ question, context }),
    }),
};
