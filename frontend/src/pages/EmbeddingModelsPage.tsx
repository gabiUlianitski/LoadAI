import { FormEvent, useEffect, useState } from 'react';
import CheckCircle2 from '@mui/icons-material/CheckCircleOutline';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Cloud from '@mui/icons-material/CloudOutlined';
import Cpu from '@mui/icons-material/Memory';
import Key from '@mui/icons-material/VpnKeyOutlined';
import Loader2 from '@mui/icons-material/Autorenew';
import Plus from '@mui/icons-material/Add';
import RefreshCw from '@mui/icons-material/Refresh';
import Server from '@mui/icons-material/DnsOutlined';
import ShieldCheck from '@mui/icons-material/VerifiedUserOutlined';
import Trash2 from '@mui/icons-material/DeleteOutline';
import Wand2 from '@mui/icons-material/Tune';
import X from '@mui/icons-material/Close';
import XCircle from '@mui/icons-material/HighlightOff';
import Zap from '@mui/icons-material/Bolt';
import { apiFetch } from '../lib/apiClient';
import EmbeddingModelModal from '../components/EmbeddingModelModal';
import { EmbeddingModelRecord } from '../components/ModelSelect';

interface TestResult {
  ok: boolean;
  message: string;
  dimensions?: number;
  latency_ms?: number;
}

type TabKey = 'all' | 'local' | 'cloud' | 'custom';
type WizardCategory = 'local' | 'cloud' | 'custom';

const CATEGORY_PRESETS: Record<WizardCategory, {
  label: string;
  description: string;
  defaultProvider: string;
  examples: { name: string; model_id: string; provider: string; dimensions: number; base_url?: string }[];
}> = {
  local: {
    label: 'Built-in (Local FastEmbed)',
    description: 'Runs offline on your machine. No API key or external network required.',
    defaultProvider: 'huggingface',
    examples: [
      { name: 'all-MiniLM-L6-v2', model_id: 'sentence-transformers/all-MiniLM-L6-v2', provider: 'huggingface', dimensions: 384 },
      { name: 'bge-small-en-v1.5', model_id: 'BAAI/bge-small-en-v1.5', provider: 'huggingface', dimensions: 384 },
      { name: 'bge-base-en-v1.5', model_id: 'BAAI/bge-base-en-v1.5', provider: 'huggingface', dimensions: 768 },
    ],
  },
  cloud: {
    label: 'Cloud API (BYOK)',
    description: 'Bring your own OpenAI, Cohere, or Hugging Face API key. Verified before activating in workflows.',
    defaultProvider: 'openai',
    examples: [
      { name: 'OpenAI text-embedding-3-small', model_id: 'text-embedding-3-small', provider: 'openai', dimensions: 1536 },
      { name: 'OpenAI text-embedding-3-large', model_id: 'text-embedding-3-large', provider: 'openai', dimensions: 3072 },
      { name: 'Cohere embed-english-v3.0', model_id: 'embed-english-v3.0', provider: 'cohere', dimensions: 1024 },
    ],
  },
  custom: {
    label: 'Custom / Self-Hosted Erpoint',
    description: 'Connect to Ollama, vLM, TEI, or any OpenAI-compatible /v1/embeddings server.',
    defaultProvider: 'custom',
    examples: [
      { name: 'Ollama nomic-embed-text', model_id: 'nomic-embed-text', provider: 'custom', dimensions: 768, base_url: 'http://localhost:11434/v1' },
      { name: 'Local vLLM / TEI Embedder', model_id: 'BAAI/bge-large-en-v1.5', provider: 'custom', dimensions: 1024, base_url: 'http://localhost:8080/v1' },
    ],
  },
};
function categoryOfModel(m: EmbeddingModelRecord): WizardCategory {
  if (m.base_url || m.provider === 'custom') return 'custom';
  if (m.provider === 'openai' || m.provider === 'cohere' || m.has_api_key) return 'cloud';
  return 'local';
}

export default function EmbeddingModelsPage() {
  const [models, setModels] = useState<EmbeddingModelRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [wizardCat, setWizardCat] = useState<WizardCategory>('local');
  const [editingModel, setEditingModel] = useState<EmbeddingModelRecord | null>(null);

  const [name, setName] = useState('');
  const [modelId, setModelId] = useState('');
  const [provider, setProvider] = useState('huggingface');
  const [dimensions, setDimensions] = useState('384');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ models: EmbeddingModelRecord[] }>('/models');
      setModels(res.models || []);
    } catch (e) {
      setToast({ type: 'err', text: e instanceof Error ? e.message : 'Failed to load models' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openAddWizard = (cat: WizardCategory = 'local') => {
    setEditingModel(null);
    setWizardCat(cat);
    setWizardStep(1);
    setName('');
    setModelId('');
    setProvider(CATEGORY_PRESETS[cat].defaultProvider);
    setDimensions(cat === 'cloud' ? '1536' : cat === 'custom' ? '768' : '384');
    setApiKey('');
    setBaseUrl(cat === 'custom' ? 'http://localhost:11434/v1' : '');
    setNotes('');
    setTestResult(null);
    setWizardOpen(true);
  };

  const openEditWizard = (m: EmbeddingModelRecord) => {
    const cat = categoryOfModel(m);
    setEditingModel(m);
    setWizardCat(cat);
    setWizardStep(2);
    setName(m.name);
    setModelId (m.model_id);
    setProvider(m.provider);
    setDimensions(String(m.dimensions));
    setApiKey('');
    setBaseUrl(m.base_url || '');
    setNotes(m.notes || '');
    setTestResult(m.is_verified ? { ok: true, message: 'Previously verified' } : null);
    setWizardOpen(true);
  };

  const runWizardTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<TestResult>('/models/validate', {
        method: 'POST',
        body: JSON.stringify({
          model_id: modelId.trim(),
          provider,
          dimensions: Number(dimensions) || undefined,
          api_key: apiKey.trim() || undefined,
          base_url: baseUrl.trim() || undefined,
          existing_model_record_id: editingModel?.id,
        }),
      });
      setTestResult(res);
      setWizardStep(3);
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Connection test failed' });
    } finally {
      setTesting(false);
    }
  };

  const saveWizardModel = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: name.trim(),
        model_id: modelId.trim(),
        provider,
        dimensions: Number(dimensions),
        notes: notes.trim() || null,
        base_url: baseUrl.trim() || null,
        is_verified: Boolean(testResult?.ok),
      };
      if (apiKey.trim()) payload.api_key = apiKey.trim();
      if (editingModel) {
        await apiFetch(`/models/${editingModel.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setToast({ type: 'ok', text: `Updated ${name.trim()}`});
      } else {
        await apiFetch('/models', { method: 'POST', body: JSON.stringify(payload) });
        setToast({ type: 'ok', text: `Added ${name.trim()}` });
      }
      setWizardOpen(false);
      await load();
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const verifyCard = async (m: EmbeddingModelRecord) => {
    setVerifyingId(m.id);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(`/models/${m.id}/validate`, { method: 'POST' });
      setToast({ type: res.ok ? 'ok' : 'err', text: `${m.name}: ${res.message}` });
      await load();
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Verification failed' });
    } finally {
      setVerifyingId(null);
    }
  };

  const deleteModel = async (m: EmbeddingModelRecord) => {
    if (!window.confirm(`Delete "${m.name}"?`)) return;
    await apiFetch(`/models/${m.id}`, { method: 'DELETE' });
    await load();
  };

  const filtered = activeTab === 'all' ? models : models.filter((m) => categoryOfModel(m) === activeTab);
  return (
    <div className="space-y-6 max-6xx">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Embedding Models</h1>
          <p className="text-sm text-gray-600 mt-1">
            Configure local FastEmbed models, bring your own cloud API keys (BYOK), or test custom endpoints before using them in workflows.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openAddWizard('local')}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Add Model
        </button>
      </div>

      {toast && (
        <div className={`text-sm px-4 py-3 rounded-lg border flex items-center justify-between ${toast.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="text-xs underline ml-4">Dismiss</button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
        {([
          { key: 'all', label: 'All Models', icon: ShieldCheck },
          { key: 'local', label: 'Built-in (Local)', icon: Cpu },
          { key: 'cloud', label: 'Cloud API (BYOK)', icon: Cloud },
          { key: 'custom', label: 'Custom / Self-Hosted', icon: Server },
        ] as const).map((t) => {
          const Icon = t.icon;
          const count = t.key === 'all' ? models.length : models.filter((m) => categoryOfModel(m) === t.key).length;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                active ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
              <span className={`text-xs px-1.5 py-0.5 rounded-full ${active ? 'bg-indigo-500 text-white' : 'bg-gray-100 text-gray-600'}`}>{count}</span>
            </button>
          );
        })}
      </div>
      {loading ? (
        <div className="text-sm text-gray-500 py-12 text-center">Loading embedding models...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-dashed border-gray-300 rounded-xl p-10 text-center space-y-3">
          <p id="empty-models" className="text-gray-700 font-medium">No models in this category yet.</p>
          <button
            type="button"
            onClick={() => openAddWizard(activeTab === 'all' ? 'local' : activeTab)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            <Plus className="w-4 h-4" /> Configure Model
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((m) => {
            const cat = categoryOfModel(m);
            const verified = m.is_verified !== false;
            return (
              <div key={m.id} className="bg-white border border-gray-200 rounded-xl p-5 shadow-2xs flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-gray-900">{m.name}</h3>
                      <p className="text-xs font-mono text-gray-500 break-all">{m.model_id}</p>
                    </div>
                    {verified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                        <XCircle className="w-3.5 h-3.5" /> Unverified
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-indigo-50 text-indigo-700">{m.dimensions}D</span>
                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-700">
                      {cat === 'local' ? 'Built-in Local' : cat === 'cloud' ? 'Cloud BYOK' : 'Custom Endpoint'}
                    </span>
                    {m.has_api_key && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-slate-100 text-slate-700 font-mono">
                        <Key className="w-3 h-3" /> {m.api_key_masked}
                      </span>
                    )}
                  </div>
                  {m.base_url && <p className="text-xs text-gray-500 font-mono truncate">Endpoint: {m.base_url}</p>}
                  {!verified && m.validation_error && (
                    <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                      {m.validation_error} (Hidden from workflows until verified)
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-gray-100 gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={verifyingId === m.id}
                      onClick={() => verifyCard(m)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      {verifyingId === m.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-indigo-600" />}
                      Test Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditWizard(m)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                    >
                      <Wand2 className="w-3.5 h-3.5" /> Configure
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteModel(m)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                    title="Delete model"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <EmbeddingModelModal
        open={wizardOpen}
        initialProvider={wizardCat === 'cloud' ? 'openai' : wizardCat === 'custom' ? 'custom' : 'huggingface'}
        editingModel={editingModel}
        onClose={() => setWizardOpen(false)}
        onSaved={async (msg) => {
          setWizardOpen(false);
          setToast({ type: 'ok', text: msg });
          await load();
        }}
      />
    </div>
  );
}
