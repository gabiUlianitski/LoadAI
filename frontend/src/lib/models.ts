/**
 * Embedding model registry: types and API helpers (backend: /api/models, see backend/routes/models.py).
 */
import { API_BASE_URL } from '../config';

export type ModelProvider = 'huggingface' | 'openai' | 'cohere' | 'custom';
export type MatrixStatus = 'none' | 'calibrated';

export interface ModelCalibration {
  /** `to`: this model is the matrix source; `from`: this model is the matrix target */
  direction: 'to' | 'from';
  model: string;
  file: string;
  shape: number[] | null;
}

export interface EmbeddingModel {
  is_verified?: boolean;
  id: string;
  name: string;
  model_id: string;
  provider: ModelProvider;
  provider_label: string;
  dimensions: number;
  matrix_status: MatrixStatus;
  calibrations: ModelCalibration[];
  notes: string | null;
  created_at: string | null;
}

export interface EmbeddingModelPayload {
  name: string;
  model_id: string;
  provider: ModelProvider;
  dimensions: number;
  notes?: string | null;
}

export const MODEL_PROVIDERS: Array<{ id: ModelProvider; label: string; color: string }> = [
  { id: 'huggingface', label: 'Hugging Face', color: '#e8a400' },
  { id: 'openai', label: 'OpenAI', color: '#10a37f' },
  { id: 'cohere', label: 'Cohere', color: '#39594d' },
  { id: 'custom', label: 'Custom', color: '#64748b' },
];

/** Model IDs suggested in the Add Model form (picking one fills in the vector size). */
export const SUGGESTED_MODELS: Record<ModelProvider, Array<{ id: string; dimensions: number }>> = {
  huggingface: [
    { id: 'sentence-transformers/all-MiniLM-L6-v2', dimensions: 384 },
    { id: 'sentence-transformers/all-mpnet-base-v2', dimensions: 768 },
    { id: 'sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2', dimensions: 384 },
    { id: 'BAAI/bge-small-en-v1.5', dimensions: 384 },
    { id: 'BAAI/bge-base-en-v1.5', dimensions: 768 },
    { id: 'BAAI/bge-large-en-v1.5', dimensions: 1024 },
    { id: 'intfloat/e5-large-v2', dimensions: 1024 },
  ],
  openai: [
    { id: 'text-embedding-3-small', dimensions: 1536 },
    { id: 'text-embedding-3-large', dimensions: 3072 },
    { id: 'text-embedding-ada-002', dimensions: 1536 },
  ],
  cohere: [
    { id: 'embed-english-v3.0', dimensions: 1024 },
    { id: 'embed-multilingual-v3.0', dimensions: 1024 },
    { id: 'embed-english-light-v3.0', dimensions: 384 },
  ],
  custom: [],
};

export function modelProviderInfo(provider: string) {
  return MODEL_PROVIDERS.find((p) => p.id === provider) || { id: provider, label: provider, color: '#64748b' };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api/models${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return response.json();
}

export const modelsApi = {
  list: (dimensions?: number) => request<EmbeddingModel[]>(dimensions ? `?dimensions=${dimensions}` : ''),
  create: (payload: EmbeddingModelPayload) => request<EmbeddingModel>('', { method: 'POST', body: JSON.stringify(payload) }),
  update: (id: string, payload: Partial<EmbeddingModelPayload>) =>
    request<EmbeddingModel>(`/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  remove: (id: string) => request<{ message: string }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};

export interface CalibrationLink {
  id?: string;
  target_model_id: string;
  target_model_name?: string;
  projection_path?: string;
  score?: number;
  created_at?: string;
}

export interface EmbeddingModelRecord {
  id: string;
  name: string;
  model_id: string;
  provider: string;
  provider_label: string;
  dimensions: number;
  matrix_status: string;
  calibrations: CalibrationLink[];
  notes: string | null;
  base_url?: string | null;
  has_api_key?: boolean;
  api_key_masked?: string | null;
  is_verified?: boolean;
  validation_error?: string | null;
  created_at: string | null;
}
