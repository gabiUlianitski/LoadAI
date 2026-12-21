import React, { useEffect, useState } from 'react';
import CheckCircle2 from '@mui/icons-material/CheckCircleOutline';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNew from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import BoltIcon from '@mui/icons-material/Bolt';
import HelpOutline from '@mui/icons-material/HelpOutline';
import { apiFetch } from '../lib/apiClient';
import { PROVIDER_CATALOG, ProviderKey } from '../lib/modelCatalog';

export interface EditableModel {
  id: string;
  name: string;
  model_id: string;
  provider: string;
  dimensions: number;
  base_url?: string | null;
  has_api_key?: boolean;
  api_key_masked?: string | null;
  is_verified?: boolean;
}

interface Props {
  open: boolean;
  initialProvider?: ProviderKey;
  editingModel: EditableModel | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export default function EmbeddingModelModal({ open, initialProvider = 'huggingface', editingModel, onClose, onSaved }: Props) {
  const [provider, setProvider] = useState<ProviderKey>(initialProvider);
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [customMode, setCustomMode] = useState(false);
  const [name, setName] = useState('');
  const [modelId, setModelId] = useState('');
  const [dimensions, setDimensions] = useState('384');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState('');
  const [discovered, setDiscovered] = useState<string[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [discoverMsg, setDiscoverMsg] = useState<string | null>(null);
  const [scaleMode, setScaleMode] = useState<'mb' | 'chunks' | 'path'>('mb');
  const [dataMb, setDataMb] = useState('100');
  const [chunkCount, setChunkCount] = useState('40000');
  const [sourcePath, setSourcePath] = useState('');
  const [checkingEnv, setCheckingEnv] = useState(false);
  const [envResult, setEnvResult] = useState<{ ok: boolean; status: 'ok' | 'warn' | 'error'; summary: string; checks: { label: string; detail: string; ok: boolean }[] } | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; dimensions?: number; latency_ms?: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setEnvResult(null);
    setDiscoverMsg(null);
    setDiscovered([]);
    setShowKey(false);
    setApiKey('');
    if (editingModel) {
      const pKey = (['huggingface', 'openai', 'cohere', 'custom'].includes(editingModel.provider)
        ? editingModel.provider
        : 'custom') as ProviderKey;
      const guide = PROVIDER_CATALOG[pKey];
      const match = guide.models.find((m) => m.model_id === editingModel.model_id);
      setProvider(pKey);
      setName(editingModel.name);
      setModelId(editingModel.model_id);
      setDimensions(String(editingModel.dimensions || 384));
      setBaseUrl(editingModel.base_url || guide.defaultBaseUrl);
      setSelectedPreset(match ? match.model_id : '__custom__');
      setCustomMode(!match);
    } else {
      const guide = PROVIDER_CATALOG[initialProvider];
      const first = guide.models[0];
      setProvider(initialProvider);
      setSelectedPreset(first ? first.model_id : '__custom__');
      setCustomMode(!first);
      setName(first ? first.name : '');
      setModelId(first ? first.model_id : '');
      setDimensions(String(first ? first.dimensions : 384));
      setBaseUrl(first?.base_url ?? guide.defaultBaseUrl);
    }
  }, [open, editingModel, initialProvider]);
  if (!open) return null;
  const guide = PROVIDER_CATALOG[provider];

  const handleProviderChange = (next: ProviderKey) => {
    const g = PROVIDER_CATALOG[next];
    const first = g.models[0];
    setProvider(next);
    setDiscovered([]);
    setDiscoverMsg(null);
    setTestResult(null);
    setSelectedPreset(first ? first.model_id : '__custom__');
    setCustomMode(!first);
    setName(first ? first.name : '');
    setModelId(first ? first.model_id : '');
    setDimensions(String(first ? first.dimensions : 384));
    setBaseUrl(first?.base_url ?? g.defaultBaseUrl);
  };

  const handlePresetSelect = (val: string) => {
    setSelectedPreset(val);
    setTestResult(null);
    if (val === '__custom__') {
      setCustomMode(true);
      setModelId('');
      setName('');
      return;
    }
    setCustomMode(false);
    const catalogItem = guide.models.find((m) => m.model_id === val);
    if (catalogItem) {
      setName(catalogItem.name);
      setModelId(catalogItem.model_id);
      setDimensions(String(catalogItem.dimensions));
      if (catalogItem.base_url !== undefined) setBaseUrl(catalogItem.base_url);
    } else {
      setModelId(val);
      if (!name.trim()) setName(val);
    }
  };

  const handleDiscover = async () => {
    setDiscovering(true);
    setDiscoverMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; models: string[]; message?: string; endpoint?: string }>('/models/discover', {
        method: 'POST',
        body: JSON.stringify({ provider, api_key: apiKey.trim() || undefined, base_url: baseUrl.trim() || undefined }),
      });
      if (res.ok && res.models.length > 0) {
        setDiscovered(res.models);
        setDiscoverMsg(`Found ${res.models.length} model(s) from ${res.endpoint}`);
      } else {
        setDiscoverMsg(res.message || `No models returned from ${res.endpoint}`);
      }
    } catch (e) {
      setDiscoverMsg(e instanceof Error ? e.message : 'Discovery failed');
    } finally {
      setDiscovering(false);
    }
  };

  const handleCheckEnv = async () => {
    setCheckingEnv(true);
    setEnvResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; status: 'ok' | 'warn' | 'error'; summary: string; checks: { label: string; detail: string; ok: boolean }[] }>('/models/check-env', {
        method: 'POST',
        body: JSON.stringify({ model_id: modelId.trim(), provider, dimensions: Number(dimensions) || undefined, base_url: baseUrl.trim() || undefined, scale_mode: scaleMode, data_mb: Number(dataMb) || 50, chunk_count: Number(chunkCount) || 25000, source_path: sourcePath.trim() || undefined }),
      });
      setEnvResult(res);
    } catch (e) {
      setEnvResult({ ok: false, status: 'error', summary: e instanceof Error ? e.message : 'Env check failed', checks: [] });
    } finally {
      setCheckingEnv(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; dimensions?: number; latency_ms?: number }>('/models/validate', {
        method: 'POST',
        body: JSON.stringify({
          model_id: modelId.trim(),
          provider,
          dimensions: Number(dimensions) || undefined,
          api_key: apiKey.trim() || undefined,
          base_url: baseUrl.trim() || undefined,
          existing_id: editingModel?.id,
        }),
      });
      setTestResult(res);
      if (res.ok && res.dimensions) setDimensions(String(res.dimensions));
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Validation failed' });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        name: name.trim() || modelId.trim(),
        model_id: modelId.trim(),
        provider,
        dimensions: Number(dimensions) || 384,
        base_url: baseUrl.trim() || null,
        is_verified: Boolean(testResult?.ok),
      };
      if (apiKey.trim()) payload.api_key = apiKey.trim();
      if (editingModel) {
        await apiFetch(`/models/${encodeURIComponent(editingModel.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch('/models', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved(`Saved "${payload.name}"`);
    } catch (e) {
      setTestResult({ ok: false, message: e instanceof Error ? e.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between bg-slate-50">
          <div>
            <h3 className="text-lg font-semibold text-gray-900">
              {editingModel ? `Configure ${editingModel.name}` : 'Add Embedding Model'}
            </h3>
            <p className="text-xs text-gray-500">Pick a provider and model preset, follow the setup guide, and verify your connection.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200/60">
            <CloseIcon fontSize="small" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">1. Choose Provider</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['huggingface', 'openai', 'cohere', 'custom'] as ProviderKey[]).map((key) => {
                const item = PROVIDER_CATALOG[key];
                const active = provider === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleProviderChange(key)}
                    className={`p-3 rounded-xl border text-left transition ${
                      active ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600' : 'border-gray-200 hover:border-gray-300 bg-white'
                    }`}
                  >
                    <p className={`text-xs font-semibold ${active ? 'text-indigo-900' : 'text-gray-900'}`}>{item.label}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">{item.badge}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-900">
                <HelpOutline sx={{ fontSize: 16 }} /> Quick Setup Guide ({guide.label})
              </span>
              <a
                href={guide.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 underline"
              >
                {guide.docsLabel} <OpenInNew sx={{ fontSize: 13 }} />
              </a>
            </div>
            <ul className="list-disc list-inside text-xs text-slate-700 space-y-1">
              {guide.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          </div>
          {(guide.requiresKey || guide.hasBaseUrl) && (
            <div className="space-y-3 pt-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500">2. Connection & Credentials</label>
              {guide.hasBaseUrl && (
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Base URL (OpenAI-Compatible Endpoint)</label>
                  <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={guide.defaultBaseUrl} className="w-full px-3 py-2 text-sm font-mono border border-gray-300 rounded-lg" />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-gray-700">
                    API Key {guide.requiresKey && !editingModel?.has_api_key ? '(Required)' : '(Optional)'}
                  </label>
                  {editingModel?.has_api_key && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Saved: {editingModel.api_key_masked} (leave blank to keep)
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={guide.keyPlaceholder}
                    className="w-full pl-3 pr-10 py-2 text-sm font-mono border border-gray-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                    title={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <VisibilityOff sx={{ fontSize: 18 }} /> : <Visibility sx={{ fontSize: 18 }} />}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wider text-gray-500">3. Select Model (or Fetch Live)</label>
              {(provider === 'custom' || provider === 'openai') && (
                <button
                  type="button"
                  disabled={discovering || (guide.requiresKey && !apiKey.trim() && !editingModel?.has_api_key)}
                  title={guide.requiresKey && !apiKey.trim() ? 'Enter your API key above to enable live discovery' : 'Fetch models from endpoint'}
                  onClick={handleDiscover}
                  className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 disabled:opacity-50"
                >
                  <RefreshIcon sx={{ fontSize: 14 }} className={discovering ? 'animate-spin' : ''} />
                  {discovering ? 'Fetching...' : 'Fetch Models from Endpoint'}
                </button>
              )}
            </div>
            {discoverMsg && <p className="text-xs text-slate-600 bg-slate-100 rounded-lg px-3 py-1.5">{discoverMsg}</p>}
            <select
              value={selectedPreset}
              onChange={(e) => handlePresetSelect(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-gray-300 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500"
            >
              <optgroup label={`${guide.label} Recommended Models`}>
                {guide.models.map((m) => (
                  <option key={m.model_id} value={m.model_id}>
                    {m.name} ({m.model_id}) ? {m.dimensions}D ? {m.note}
                  </option>
                ))}
              </optgroup>
              {discovered.length > 0 && (
                <optgroup label="Discovered from Endpoint">
                  {discovered.map((id) => (
                    <option key={id} value={id}>{id}</option>
                  ))}
                </optgroup>
              )}
              <option value="__custom__">+ Enter Custom Model ID manually...</option>
            </select>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Display Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Embedder" className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Model ID</label>
                <input
                  value={modelId}
                  onChange={(e) => { setModelId(e.target.value); setCustomMode(true); setSelectedPreset('__custom__'); }}
                  placeholder="BAAI/bge-small-en-v1.5"
                  className="w-full px-3 py-2 text-sm font-mono border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Vector Dimensions</label>
                <input type="number" value={dimensions} onChange={(e) => setDimensions(e.target.value)} className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg" />
              </div>
            </div>
          </div>
          {/* Workload Capacity Estimator Controls */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-semibold text-slate-700">Workload Scale (for Check Env)</span>
              <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px]">
                <button type="button" onClick={() => setScaleMode('mb')} className={`px-2 py-1 rounded-md font-medium ${scaleMode === 'mb' ? 'bg-slate-800 text-white' : 'text-slate-600'}`}>Data Size (MB)</button>
                <button type="button" onClick={() => setScaleMode('chunks')} className={`px-2 py-1 rounded-md font-medium ${scaleMode === 'chunks' ? 'bg-slate-800 text-white' : 'text-slate-600'}`}>Chunks / JSON Records</button>
                <button type="button" onClick={() => setScaleMode('path')} className={`px-2 py-1 rounded-md font-medium ${scaleMode === 'path' ? 'bg-slate-800 text-white' : 'text-slate-600'}`}>Scan Folder Path</button>
              </div>
            </div>
            {scaleMode === 'mb' && (
              <div className="flex items-center gap-2">
                <input type="number" min={0.1} step="any" value={dataMb} onChange={(e) => setDataMb(e.target.value)} className="w-32 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white" placeholder="e.g. 100" />
                <span className="text-xs text-slate-500">MB total across any files (PDF, JSON, CSV, TXT, Markdown)</span>
              </div>
            )}
            {scaleMode === 'chunks' && (
              <div className="flex items-center gap-2">
                <input type="number" min={1} step={1000} value={chunkCount} onChange={(e) => setChunkCount(e.target.value)} className="w-36 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white" placeholder="e.g. 40000" />
                <span className="text-xs text-slate-500">Total text chunks or JSON records to embed</span>
              </div>
            )}
            {scaleMode === 'path' && (
              <input type="text" value={sourcePath} onChange={(e) => setSourcePath(e.target.value)} className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white" placeholder="e.g. C:\data\my_documents (scans actual PDF, JSON, CSV, TXT sizes)" />
            )}
          </div>

          {envResult && (
            <div className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
              envResult.status === 'ok' ? 'bg-sky-50 border-sky-200 text-sky-900' :
              envResult.status === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-900' :
              'bg-red-50 border-red-200 text-red-900'
            }`}>
              <p className="font-semibold">{envResult.summary}</p>
              <ul className="space-y-1 pt-0.5">
                {envResult.checks.map((c, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span>{c.ok ? '[OK]' : '[!]'}</span>
                    <span><strong>{c.label}:</strong> {c.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {testResult && (
            <div className={`p-3.5 rounded-xl border text-xs space-y-1 ${testResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}`}>
              <p className="font-semibold flex items-center gap-1.5">
                {testResult.ok && <CheckCircle2 sx={{ fontSize: 16 }} />}
                {testResult.ok ? 'Connection Verified' : 'Verification Failed'}
              </p>
              <p>{testResult.message}</p>
              {testResult.dimensions && <p>Detected Vector Dimensions: {testResult.dimensions}D ({testResult.latency_ms} ms)</p>}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-gray-200 bg-slate-50 flex items-center justify-between gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs font-medium text-gray-600 hover:bg-gray-200/70">
            Cancel
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checkingEnv}
              onClick={handleCheckEnv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 disabled:opacity-50"
            >
              {checkingEnv ? 'Checking Env...' : 'Check Env'}
            </button>
            <button
              type="button"
              disabled={testing || !modelId.trim()}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-semibold hover:bg-indigo-100 disabled:opacity-50"
            >
              <BoltIcon sx={{ fontSize: 16 }} />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              type="button"
              disabled={saving || !modelId.trim()}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 shadow-xs"
            >
              {saving ? 'Saving...' : 'Save Model'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
