export type TabId =
  | 'overview'
  | 'live_investigation'
  | 'money_flow'
  | 'processing_centre'
  | 'datasets'
  | 'ml'
  | 'graph'
  | 'predictive'
  | 'recovery'
  | 'simulator'
  | 'rag'
  | 'agents'
  | 'reports';

export interface SystemStatus {
  app: string;
  version: string;
  demo_mode: boolean;
  live_gemini: boolean;
  capabilities: Record<string, boolean>;
  active_dataset: string | null;
}

export interface DatasetSummary {
  dataset_id: string;
  filename: string;
  schema_type: string;
  row_count: number;
  fraud_count: number;
  fraud_rate: number;
  total_volume: number;
  fraud_volume: number;
  unique_accounts: number;
  created_at: string;
  quality_report: {
    missing_values: Record<string, number>;
    duplicate_rows: number;
    negative_amounts: number;
    self_transfers: number;
    invalid_timestamps: number;
    warnings: string[];
  };
  sample_rows: Record<string, unknown>[];
}
