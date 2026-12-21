import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/apiClient';

export interface CalibrationLink {
  direction: 'to' | 'from';
  model: string;
  file: string;
  shape: number[];
  trained_from_file?: string | null;
  sample_count?: number | null;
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

interface ModelSelectProps {
  value: string;
  onChange: (value: string, model?: EmbeddingModelRecord) => void;
  dimensions?: number;
  placeholder?: string;
  className?: string;
  includeUnverified?: boolean;
}

export default function ModelSelect({
  value,
  onChange,
  dimensions,
  placeholder = '-- Select a verified embedding model --',
  className = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white text-gray-900 focus:ring-2 focus:ring-indigo-500 outline-none',
  includeUnverified = false,
}: ModelSelectProps) {
  const [models, setModels] = useState<EmbeddingModelRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const qs = dimensions ? `?dimensions=${dimensions}` : '';
    apiFetch<{ models: EmbeddingModelRecord[] }>(`/models${qs}`)
      .then((res) => {
        if (!active) return;
        const all = res.models || [];
        const filtered = includeUnverified ? all : all.filter((m) => m.is_verified !== false || m.id === value);
        setModels(filtered);
      })
      .catch(() => {
        if (active) setModels([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dimensions, includeUnverified, value]);

  return (
    <select
      value={value}
      onChange={(e) => {
        const picked = models.find((m) => m.id === e.target.value);
        onChange(e.target.value, picked);
      }}
      className={className}
      disabled={loading}
    >
      <option value="">{loading ? 'Loading models...' : placeholder}</option>
      {models.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name} ({m.dimensions}D ? {m.provider_label}){m.is_verified === false ? ' [Unverified]' : ''}
        </option>
      ))}
    </select>
  );
}
