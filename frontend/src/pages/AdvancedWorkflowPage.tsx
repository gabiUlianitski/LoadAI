import { DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { StartScheduleTab } from '../components/workflow/StartScheduleTab';
import { VariablesManagerDialog, ManagedVariable } from '../components/workflow/VariablesManagerDialog';
import { FieldMapperEditor } from '../components/workflow/FieldMapperEditor';
import { DocumentEmbedderFieldsTab } from '../components/workflow/DocumentEmbedderFieldsTab';
import { DocumentEmbedderMappingTab } from '../components/workflow/DocumentEmbedderMappingTab';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Box, Typography, TextField, Button, Paper, IconButton, Dialog, Tabs, Tab, Select, MenuItem, FormControl, Chip, CircularProgress, Switch, Divider, Tooltip, InputLabel, Radio, RadioGroup, FormControlLabel } from '@mui/material';
import { Delete, Edit, Save, Download, AccountTree, Tune, ExpandMore, ExpandLess, PlayArrow, Search, Settings, Close, Refresh, Add, DataObject, FolderOpen, Send, Code, ViewModule, Storage, Message, InsertDriveFile, ChevronLeft, ChevronRight, Functions, Input, Output, KeyboardArrowUp,
  KeyboardArrowDown,
} from '@mui/icons-material';
import { Home as HomeIcon, Language as LanguageIcon } from '@mui/icons-material';
import { componentRegistry, categories, getComponent } from '../components/workflow';
import TransformDataDialog from '../components/workflow/TransformDataDialog';
import { getComponentValidation, isComponentValid } from '../components/workflow/componentValidation';
import SourceNodeDialog from '../components/workflow/SourceNodeDialog';
import ConnectorSelect from '../components/workflow/ConnectorSelect';
import ConnectorsSidebarTab from '../components/workflow/ConnectorsSidebarTab';
import { API_BASE_URL } from '../config';
import { useLabels } from '../contexts/LabelsContext';
import { Connector, connectorsApi, providerInfo } from '../lib/connectors';
import { EmbeddingModel, modelsApi } from '../lib/models';
import ModelSelect from '../components/workflow/ModelSelect';
import FolderPickerDialog from '../components/workflow/FolderPickerDialog';
import type { LinkedNodeSide } from '../components/workflow/types';

interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  config: Record<string, any>;
}

// TransformDataDialog is now imported from ../components/workflow/TransformDataDialog


// Inline API Request Dialog Component with Full Features
function ApiRequestDialog({ 
  node, 
  component, 
  flowVariables = [],
  inputNode = null,
  outputNode = null,
  upstreamNode = null,
  upstreamNodes = [],
  onSave, 
  onClose, connectorFieldsCache = {}}: { 
  node: WorkflowNode; 
  component: any; 
  flowVariables?: FlowVariable[];
  /** Vector Source wired upstream of this node (if any) */
  inputNode?: WorkflowNode | null;
  /** Vector Target wired downstream of this node (if any) */
  outputNode?: WorkflowNode | null;
  upstreamNode?: WorkflowNode | null;
  upstreamNodes?: WorkflowNode[];
  onSave: (config: Record<string, any>) => void; 
  onClose: () => void;
  connectorFieldsCache?: Record<string, string[]>;}) {
  const { t } = useLabels();
const [config, setConfig] = useState<Record<string, any>>(() => {
    const initial = { ...node.config };
    if (node.type === 'merge' && upstreamNodes.length > 0) {
      upstreamNodes.forEach((uNode, idx) => {
        const key = `source${idx + 1}`;
        if (!initial[key]) initial[key] = `{{${uNode.id}.output}}`;
      });
      }
    return initial;
  });
  const fields: any[] = React.useMemo(() => {
    const activeStrategy = config.strategy || 'Shallow Merge';
    const base = (component.fields || []).filter((f: any) =>
      f.name !== 'conflict_resolution' || ['Shallow Merge', 'Deep Merge', 'Object Assign'].includes(activeStrategy)
    );
    if (node.type === 'merge') {
      const extraCount = Math.max(
        upstreamNodes.length,
        Object.keys(node.config || {}).filter(k => /^source\d+$/.test(k) && node.config[k]).length
      );
      const s2Idx = base.findIndex(f => f.name === 'source2');
      const extraFields = [];
      for (let i = 3; i <= extraCount; i++) {
        extraFields.push({ name: `source${i}`, label: `Source ${i}`, type: 'upstream-source', placeholder: `{{step${i}.output}}` });
      }
      if (s2Idx !== -1 && extraFields.length > 0) base.splice(s2Idx + 1, 0, ...extraFields);
      const out: any[] = [];
      const srcCount = base.filter(f => /^source([0-9]+)$/.test(f.name)).length;
      for (const f of base) {
        out.push(f);
        const m = /^source([0-9]+)$/.exec(f.name);
        if (m) {
          const i = Number(m[1]);
          out.push({ name: `merge_fields_${i}`, label: `Source ${i} Output Fields`, type: 'merge-output-fields', sourceIdx: i, showWhen: { field: 'strategy', value: 'Custom Key' } });
          if (i === srcCount) {
            out.push({ name: 'merge_join_correlate', label: 'Join Key Correlation (Match Fields Across Sources)', type: 'merge-join-correlate', srcCount, required: true, showWhen: { field: 'strategy', value: 'Custom Key' } });
          }
        }
      }
      return out.filter((f: any) => !f.showWhen || f.showWhen.value === activeStrategy || f.showWhen.values?.includes(activeStrategy));
    }
    return base;
  }, [component.fields, node.type, node.config, config.strategy, upstreamNodes.length]);
  const usesVectorLinks = fields.some((f) => f.type === 'model' || f.type === 'linked-connector');
  const usesModels = fields.some((f) => f.type === 'model');

  // Data connectors (to read vector sizes) and the model registry, loaded once per dialog
  const [vectorConnectors, setVectorConnectors] = useState<Connector[] | null>(null);
  useEffect(() => {
    if (!usesVectorLinks) return;
    connectorsApi.list(['db', 'file']).then(setVectorConnectors).catch(() => setVectorConnectors([]));
  }, [usesVectorLinks]);
  const [models, setModels] = useState<EmbeddingModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [folderPickerField, setFolderPickerField] = useState<string | null>(null);
  const loadModels = useCallback(async () => {
    setModelsLoading(true);
    setModelsError(null);
    try {
      setModels(await modelsApi.list());
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setModelsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (usesModels) loadModels();
  }, [usesModels, loadModels]);

  const linkedNodes: Record<LinkedNodeSide, WorkflowNode | null> = { input: inputNode, output: outputNode };
  const connectorById = (id: unknown): Connector | null => (id && vectorConnectors?.find((c) => c.id === id)) || null;
  const [mode, setMode] = useState<'internal' | 'external'>(
    node.config.api_mode === 'External API' || node.config.api_mode === 'external' ? 'external' : 'internal'
  );
  const [externalTab, setExternalTab] = useState(0);

  const [schemaPreview, setSchemaPreview] = useState<{
    connectorId: string;
    fileName: string;
    columns: { name: string; sample: string }[];
    rows: Record<string, any>[];
  } | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [upstreamFieldMap, setUpstreamFieldMap] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (node.type !== 'merge' || upstreamNodes.length === 0) return;
    upstreamNodes.forEach((u) => {
      const saved = Array.isArray(u.config?.parsed_fields)
        ? u.config.parsed_fields.map((f: any) => (typeof f === 'string' ? f : f?.name)).filter(Boolean)
        : [];
      if (saved.length > 0) {
        setUpstreamFieldMap((prev) => ({ ...prev, [u.id]: saved }));
      } else if (u.config?.connector_id) {
        fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(u.config.connector_id)}?limit=1`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            const cols = Array.isArray(d?.columns) ? d.columns.map((c: any) => c.name).filter(Boolean) : [];
            if (cols.length > 0) setUpstreamFieldMap((prev) => ({ ...prev, [u.id]: cols }));
          })
          .catch(() => {});
      }
    });
  }, [node.type, upstreamNodes]);

  const [schemaError, setSchemaError] = useState<string | null>(null);
  const [showSampleRows, setShowSampleRows] = useState(true);

  const columnSourceField = fields.find((f: any) => f.type === 'column')?.sourceConnectorField;
  const activeSourceConnectorId = columnSourceField ? config[columnSourceField] : (node.type === 'file-target' ? upstreamNode?.config?.connector_id : null);

  useEffect(() => {
    if (!activeSourceConnectorId) {
      setSchemaPreview(null);
      setSchemaError(null);
      return;
    }
    let cancelled = false;
    setSchemaLoading(true);
    setSchemaError(null);
    fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(activeSourceConnectorId)}?limit=5`)
      .then(async (res) => {
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.detail || 'Could not inspect sample rows');
        }
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const fname = data.file_name || '';
        setSchemaPreview({
          connectorId: activeSourceConnectorId,
          fileName: fname,
          columns: data.columns || [],
          rows: data.rows || [],
        });
        if (fname.toLowerCase().endsWith('.pdf')) {
          setConfig((prev: any) => ({ ...prev, text_column: 'text', positive_column: '' }));
        }
      })
      .catch((err) => {
        if (!cancelled) setSchemaError(err.message || 'Could not inspect sample rows');
      })
      .finally(() => {
        if (!cancelled) setSchemaLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeSourceConnectorId]);
  const [availableApis, setAvailableApis] = useState<any[]>([]);
  const [apiFields, setApiFields] = useState<string[]>([]);
  const [externalApiFields, setExternalApiFields] = useState<string[]>(node.config.external_api_fields || []);
  const [externalApiRawData, setExternalApiRawData] = useState<any>(node.config?.external_api_sample ?? null);
  const [loadingApis, setLoadingApis] = useState(false);
  const [loadingFields, setLoadingFields] = useState(false);
  const [loadingExternalFields, setLoadingExternalFields] = useState(false);
  const [externalApiError, setExternalApiError] = useState<string | null>(null);
  const [outputMappings, setOutputMappings] = useState<{field: string; variable: string}[]>(
    node.config.output_mappings || [{ field: '', variable: '' }]
  );
  const [externalOutputMappings, setExternalOutputMappings] = useState<{field: string; variable: string}[]>(
    node.config.external_output_mappings || [{ field: '', variable: '' }]
  );

  useEffect(() => {
    if (node.type === 'api-request') {
      fetchApis();
    }
  }, [node.type]);

  useEffect(() => {
    if (config.internal_api_key && mode === 'internal') {
      fetchApiFields(config.internal_api_key);
    }
  }, [config.internal_api_key, mode]);

  const fetchApis = async () => {
    setLoadingApis(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis`);
      if (response.ok) {
        const data = await response.json();
        // API returns { apis: [...] } or array directly
        const apis = data.apis || data;
        setAvailableApis(Array.isArray(apis) ? apis : []);
      }
    } catch (err) {
      console.error('Failed to fetch APIs:', err);
      setAvailableApis([]);
    } finally {
      setLoadingApis(false);
    }
  };

  const fetchApiFields = async (apiKey: string) => {
    setLoadingFields(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/fields`);
      if (response.ok) {
        const data = await response.json();
        setApiFields(Array.isArray(data.fields) ? data.fields : []);
      }
    } catch (err) {
      console.error('Failed to fetch API fields:', err);
      setApiFields(['data', 'result', 'id', 'name', 'status', 'message']);
    } finally {
      setLoadingFields(false);
    }
  };

  const handleAddMapping = () => {
    setOutputMappings([...outputMappings, { field: '', variable: '' }]);
  };

  const handleRemoveMapping = (index: number) => {
    setOutputMappings(outputMappings.filter((_, i) => i !== index));
  };

  const handleMappingChange = (index: number, key: 'field' | 'variable', value: string) => {
    const updated = [...outputMappings];
    updated[index][key] = value;
    setOutputMappings(updated);
  };

  // External API output mapping handlers
  const handleAddExternalMapping = () => {
    setExternalOutputMappings([...externalOutputMappings, { field: '', variable: '' }]);
  };

  const handleRemoveExternalMapping = (index: number) => {
    setExternalOutputMappings(externalOutputMappings.filter((_, i) => i !== index));
  };

  const handleExternalMappingChange = (index: number, key: 'field' | 'variable', value: string) => {
    const updated = [...externalOutputMappings];
    updated[index][key] = value;
    setExternalOutputMappings(updated);
  };

  const [creatingWebhookApi, setCreatingWebhookApi] = useState(false);
  const [webhookApiMsg, setWebhookApiMsg] = useState<string | null>(null);
  const [pollingEvent, setPollingEvent] = useState(false);
  const [eventPollMsg, setEventPollMsg] = useState<string | null>(null);
  const [eventTables, setEventTables] = useState<any[]>([]);
  const [loadingEventTables, setLoadingEventTables] = useState(false);

  const [vectorTables, setVectorTables] = useState<any[]>([]);
  const [loadingVectorTables, setLoadingVectorTables] = useState(false);

  useEffect(() => {
    if (component.type !== 'vector-source' && component.type !== 'vector-target') return;
    if (!config.connector_id) { setVectorTables([]); return; }
    let cancelled = false;
    setLoadingVectorTables(true);
    connectorsApi.list(['db', 'rdb']).then(async (list) => {
      const connObj = list.find((c) => c.id === config.connector_id);
      if (!connObj) { if (!cancelled) setVectorTables([]); return; }
      const res = await connectorsApi.discover({ provider: connObj.provider, connector_id: connObj.id, config: connObj.config || {} });
      if (!cancelled) setVectorTables(res.tables || []);
    }).catch(() => { if (!cancelled) setVectorTables([]); }).finally(() => { if (!cancelled) setLoadingVectorTables(false); });
    return () => { cancelled = true; };
  }, [component.type, config.connector_id]);

  useEffect(() => {
    if (component.type !== 'trigger-event') return;
    if (!(config.platform || '').startsWith('Database Table') || !config.connector_id) {
      setEventTables([]);
      return;
    }
    let cancelled = false;
    setLoadingEventTables(true);
    connectorsApi.list(['db', 'rdb']).then(async (list) => {
      const connObj = list.find((c) => c.id === config.connector_id);
      if (!connObj) return;
      const res = await connectorsApi.discover({
        provider: connObj.provider,
        connector_id: connObj.id,
        config: connObj.config || {},
      });
      if (!cancelled) {
        setEventTables(res.tables || []);
      }
    }).catch(() => {
      if (!cancelled) setEventTables([]);
    }).finally(() => {
      if (!cancelled) setLoadingEventTables(false);
    });
    return () => { cancelled = true; };
  }, [component.type, config.platform, config.connector_id]);

  const handleTestPollEvent = async () => {
    if (!config.watch_target) {
      setEventPollMsg('Error: Please enter a target path, table, or channel first.');
      return;
    }
    setPollingEvent(true);
    setEventPollMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/custom-apis/poll-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flow_id: config.flow_id || null,
          platform: config.platform || 'Local Folder (New File)',
          connector_id: config.connector_id || '',
          watch_target: config.watch_target,
          cursor_field: config.cursor_field || 'mtime',
          event_filter: config.event_filter || '',
          run_workflow: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setEventPollMsg(`Found ${data.new_events_count} new event(s)${data.new_cursor ? ` (cursor: ${data.new_cursor})` : ''}`);
      } else {
        setEventPollMsg(`Error: ${data.detail || 'Poll failed'}`);
      }
    } catch (err: any) {
      setEventPollMsg(`Error: ${err?.message || 'Network error'}`);
    } finally {
      setPollingEvent(false);
    }
  };

  const handleCreateWebhookApi = async () => {
    setCreatingWebhookApi(true);
    setWebhookApiMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/custom-apis/register-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flow_id: config.flow_id || null,
          flow_name: config.flow_name || null,
          api_slug: config.api_slug || '',
          payload_schema: config.payload_schema || '',
          auth_type: config.auth_type || 'None',
          auth_header: config.auth_header || '',
          auth_secret: config.auth_secret || '',
          allowed_methods: config.allowed_methods || 'POST only',
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setConfig((prev: Record<string, any>) => ({
          ...prev,
          api_slug: data.api_slug,
          webhook_url: data.webhook_url,
          auth_header: data.auth_header || prev.auth_header,
          auth_secret: data.auth_secret || prev.auth_secret,
          flow_id: data.flow_id || prev.flow_id,
        }));
        setWebhookApiMsg(`Registered in API Registry: ${data.webhook_url}`);
      } else {
        setWebhookApiMsg(`Error: ${data.detail || 'Failed to register API'}`);
      }
    } catch (err: any) {
      setWebhookApiMsg(`Error: ${err?.message || 'Network error'}`);
    } finally {
      setCreatingWebhookApi(false);
    }
  };

  // Test external API and extract response fields
  const testExternalApi = async () => {
    if (!config.url) {
      setExternalApiError('URL is required');
      return;
    }
    
    setLoadingExternalFields(true);
    setExternalApiError(null);
    
    try {
      // Build headers
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        if (config.headers) {
          headers = { ...headers, ...JSON.parse(config.headers) };
        }
      } catch (e) {
        // Invalid JSON headers, use defaults
      }
      
      // Add auth if configured
      if (config.auth_type === 'Bearer Token' && config.auth_token) {
        headers[config.auth_header || 'Authorization'] = `Bearer ${config.auth_token}`;
      } else if (config.auth_type === 'API Key' && config.auth_token) {
        headers[config.auth_header || 'X-API-Key'] = config.auth_token;
      }
      
      const response = await fetch(config.url, {
        method: config.method || 'GET',
        headers,
        body: config.method !== 'GET' && config.body ? config.body : undefined,
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const data = await response.json();
      
      // Extract field names from response
      const extractFields = (obj: any, prefix = ''): string[] => {
        const fields: string[] = [];
        if (Array.isArray(obj)) {
          if (obj.length > 0) {
            fields.push(...extractFields(obj[0], prefix ? `${prefix}[]` : '[]'));
          }
        } else if (obj && typeof obj === 'object') {
          for (const key of Object.keys(obj)) {
            const path = prefix ? `${prefix}.${key}` : key;
            fields.push(path);
            if (typeof obj[key] === 'object' && obj[key] !== null) {
              fields.push(...extractFields(obj[key], path));
            }
          }
        }
        return fields;
      };
      
      const fields = extractFields(data);
      const sampleSlice = Array.isArray(data) ? data.slice(0, 50) : data;
      setExternalApiFields(fields);
      setExternalApiRawData(sampleSlice);
      setConfig({ ...config, external_api_fields: fields, external_api_sample: sampleSlice });
      
    } catch (err: any) {
      console.error('Failed to test external API:', err);
      setExternalApiError(err.message || 'API check error');
      setExternalApiFields([]);
    } finally {
      setLoadingExternalFields(false);
    }
  };

  const handleSave = () => {
    const finalConfig: Record<string, any> = { 
      ...config, 
      api_mode: mode === 'internal' ? 'Internal API' : 'External API',
      output_mappings: outputMappings.filter(m => m.field && m.variable),
      external_output_mappings: externalOutputMappings.filter(m => m.field && m.variable),
      external_api_fields: externalApiFields,
    };
    // Only set output_variable to ApiResult for api-request nodes, not for templates
    if (node.type === 'api-request' && mode === 'internal') {
      finalConfig.output_variable = 'ApiResult';
    }
    onSave(finalConfig);
  };

  const inputSx = {
    '& .MuiOutlinedInput-root': {
      bgcolor: '#2a2a42',
      color: '#ffffff',
      '& fieldset': { borderColor: '#4a4a6a' },
      '&:hover fieldset': { borderColor: '#6366f1' },
      '&.Mui-focused fieldset': { borderColor: '#8b5cf6' },
    },
    '& .MuiOutlinedInput-input': {
      color: '#ffffff',
      '&::placeholder': { color: '#8080a0', opacity: 1 },
    },
    '& .MuiSelect-icon': { color: '#a0a0c0' },
  };

  const selectedApi = (availableApis || []).find(a => a.api_key === config.internal_api_key);
  const isApiRequest = node.type === 'api-request';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '80vh', maxHeight: 700 }}>
      {/* Header */}
      <Box sx={{ 
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        p: 2.5, borderBottom: '1px solid #3a3a5a', 
        background: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)',
        flexShrink: 0,
      }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box sx={{
            width: 44, height: 44, borderRadius: 2,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
          }}>
            {component.icon}
          </Box>
          <Box>
            <Typography sx={{ fontSize: 18, fontWeight: 600 }}>
              Configure {component.name}
            </Typography>
            <Typography sx={{ fontSize: 13, color: '#9090b0' }}>
              {!isApiRequest ? component.description : mode === 'internal' ? 'System API' : 'External HTTP Request'}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Button
            size="small"
            onClick={() => setConfig({ ...config, log_level: (config.log_level || 'normal') === 'verbose' ? 'normal' : 'verbose' })}
            sx={{
              fontSize: 11,
              textTransform: 'none',
              py: 0.4,
              px: 1.25,
              borderRadius: 1.5,
              bgcolor: (config.log_level || 'normal') === 'verbose' ? 'rgba(34, 197, 94, 0.2)' : '#1e1e32',
              color: (config.log_level || 'normal') === 'verbose' ? '#4ade80' : '#cbd5e1',
              border: '1px solid',
              borderColor: (config.log_level || 'normal') === 'verbose' ? '#22c55e' : '#4a4a6a',
            }}
          >
            Log: {(config.log_level || 'normal') === 'verbose' ? 'Verbose' : 'Normal'}
          </Button>
          <IconButton onClick={onClose} sx={{ color: '#9090b0', '&:hover': { color: '#ef4444' } }}>
            <Close />
          </IconButton>
        </Box>
      </Box>

      {/* API Mode Selection (only for api-request) */}
      {isApiRequest && (
        <Box sx={{ display: 'flex', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a' }}>
          <Box
            onClick={() => setMode('internal')}
            sx={{
              flex: 1, py: 1.5, px: 3, textAlign: 'center', cursor: 'pointer',
              bgcolor: mode === 'internal' ? '#3a3a5a' : 'transparent',
              borderBottom: mode === 'internal' ? '3px solid #8b5cf6' : '3px solid transparent',
              transition: 'all 0.2s',
              '&:hover': { bgcolor: '#3a3a5a' },
            }}
          >
            <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'internal' ? '#fff' : '#8080a0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.75 }}><HomeIcon sx={{ fontSize: 17 }} /> Internal API</Typography>
            <Typography sx={{ fontSize: 11, color: '#7070a0' }}>System registered APIs</Typography>
          </Box>
          <Box
            onClick={() => setMode('external')}
            sx={{
              flex: 1, py: 1.5, px: 3, textAlign: 'center', cursor: 'pointer',
              bgcolor: mode === 'external' ? '#3a3a5a' : 'transparent',
              borderBottom: mode === 'external' ? '3px solid #8b5cf6' : '3px solid transparent',
              transition: 'all 0.2s',
              '&:hover': { bgcolor: '#3a3a5a' },
            }}
          >
            <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'external' ? '#fff' : '#8080a0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.75 }}><LanguageIcon sx={{ fontSize: 17 }} /> External API</Typography>
            <Typography sx={{ fontSize: 11, color: '#7070a0' }}>Custom HTTP requests</Typography>
          </Box>
        </Box>
      )}

      {/* Content - Scrollable */}
      <Box sx={{ p: 3, flex: 1, overflowY: 'auto' }}>
        {isApiRequest && mode === 'internal' ? (
          /* Internal API Mode - Full Features */
          <Box sx={{ height: '100%' }}>
            {/* API Selection with inline status */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
              <FormControl size="small" sx={{ flex: 1 }}>
                <Select
                  value={config.internal_api_key || ''}
                  onChange={(e) => {
                    const selectedApiKey = e.target.value;
                    const selectedApi = (availableApis || []).find(a => a.api_key === selectedApiKey);
                    setConfig({ 
                      ...config, 
                      internal_api_key: selectedApiKey,
                      internal_api_endpoint: selectedApi?.endpoint || '',
                      internal_api_method: selectedApi?.method || 'GET',
                    });
                  }}
                  displayEmpty
                  sx={{
                    bgcolor: '#2a2a42',
                    color: '#ffffff',
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                    '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                    '& .MuiSelect-icon': { color: '#a0a0c0' },
                  }}
                  MenuProps={{
                    PaperProps: {
                      sx: {
                        bgcolor: '#2a2a42',
                        border: '1px solid #4a4a6a',
                        maxHeight: 350,
                        '& .MuiMenuItem-root': {
                          color: '#e0e0e0',
                          py: 1.5,
                          '&:hover': { bgcolor: '#3a3a5a' },
                          '&.Mui-selected': { bgcolor: '#4a4a6a', '&:hover': { bgcolor: '#5a5a7a' } },
                        },
                      },
                    },
                  }}
                >
                  <MenuItem value="" disabled>
                    <em style={{ color: '#8080a0' }}>{loadingApis ? 'Loading APIs...' : 'Select API...'}</em>
                  </MenuItem>
                  {(availableApis || []).map((api) => (
                    <MenuItem key={api.api_key} value={api.api_key}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
                        <Chip
                          label={api.method}
                          size="small"
                          sx={{
                            fontSize: 10, height: 20, minWidth: 45,
                            bgcolor: api.method === 'GET' ? '#22c55e' :
                                    api.method === 'POST' ? '#3b82f6' :
                                    api.method === 'PUT' ? '#f59e0b' :
                                    api.method === 'DELETE' ? '#ef4444' : '#6b7280',
                            color: '#fff',
                          }}
                        />
                        <Typography sx={{ fontSize: 13, color: '#e0e0e0' }}>{api.display_name || api.name}</Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              
              {/* Status indicators - only show when API selected */}
              {selectedApi && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {loadingFields ? (
                    <CircularProgress size={16} sx={{ color: '#8b5cf6' }} />
                  ) : apiFields.length > 0 && (
                    <Chip 
                      label={`${apiFields.length} fields`} 
                      size="small" 
                      color="success"
                      sx={{ fontSize: 10, height: 22 }}
                    />
                  )}
                  <Chip 
                    label="ApiResult â†" 
                    size="small" 
                    sx={{ fontSize: 10, height: 22, bgcolor: '#f59e0b', color: '#000' }}
                  />
                </Box>
              )}
            </Box>

            {selectedApi && (
              <>

                {/* Output Mappings */}
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1.5, fontWeight: 500 }}>
                  Map Results to Variables
                </Typography>
                
                {outputMappings.map((mapping, index) => (
                  <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'center' }}>
                    <FormControl size="small" sx={{ flex: 1 }}>
                      <Select
                        value={mapping.field}
                        onChange={(e) => handleMappingChange(index, 'field', e.target.value)}
                        displayEmpty
                        sx={{
                          bgcolor: '#2a2a42',
                          color: '#ffffff',
                          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                          '& .MuiSelect-icon': { color: '#a0a0c0' },
                        }}
                        MenuProps={{
                          PaperProps: {
                            sx: { 
                              bgcolor: '#2a2a42', 
                              border: '1px solid #4a4a6a', 
                              '& .MuiMenuItem-root': { 
                                color: '#e0e0e0',
                                '&:hover': { bgcolor: '#3a3a5a' },
                              } 
                            },
                          },
                        }}
                      >
                        <MenuItem value="" disabled>
                          <em style={{ color: '#8080a0' }}>Field from API</em>
                        </MenuItem>
                        {apiFields.map((field) => (
                          <MenuItem key={field} value={field}>{field}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>

                    <Typography sx={{ color: '#6070a0', fontSize: 18 }}>→</Typography>

                    <FormControl size="small" sx={{ flex: 1 }}>
                      <Select
                        value={mapping.variable}
                        onChange={(e) => handleMappingChange(index, 'variable', e.target.value)}
                        displayEmpty
                        sx={{
                          bgcolor: '#2a2a42',
                          color: '#ffffff',
                          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                          '& .MuiSelect-icon': { color: '#a0a0c0' },
                        }}
                        MenuProps={{
                          PaperProps: {
                            sx: {
                              bgcolor: '#2a2a42',
                              border: '1px solid #4a4a6a',
                              '& .MuiMenuItem-root': {
                                color: '#e0e0e0',
                                '&:hover': { bgcolor: '#3a3a5a' },
                                '&.Mui-selected': { bgcolor: '#4a4a6a' },
                              },
                            },
                          },
                        }}
                      >
                        <MenuItem value="" disabled>
                          <em style={{ color: '#8080a0' }}>Select variable...</em>
                        </MenuItem>
                        {flowVariables.map((v) => (
                          <MenuItem key={v.name} value={v.name}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Chip 
                                label={v.type} 
                                size="small" 
                                sx={{ 
                                  fontSize: 9, 
                                  height: 18,
                                  bgcolor: v.type === 'string' ? '#3b82f6' :
                                          v.type === 'int' ? '#22c55e' :
                                          v.type === 'json' ? '#f59e0b' :
                                          v.type === 'array' ? '#8b5cf6' : '#6b7280',
                                  color: '#fff',
                                }} 
                              />
                              <span>{v.name}</span>
                            </Box>
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>

                    <IconButton
                      size="small"
                      onClick={() => handleRemoveMapping(index)}
                      sx={{ color: '#ef4444' }}
                    >
                      <Delete fontSize="small" />
                    </IconButton>
                  </Box>
                ))}

                <Button
                  size="small"
                  startIcon={<span>+</span>}
                  onClick={handleAddMapping}
                  sx={{ color: '#8b5cf6', mt: 1 }}
                >
                  Add Mapping
                </Button>
              </>
            )}
          </Box>
        ) : isApiRequest && mode === 'external' ? (
          /* External API Mode - Full Features */
          <Box sx={{ height: '100%' }}>
            <Tabs value={externalTab} onChange={(_, v) => setExternalTab(v)} sx={{
              mb: 2,
              '& .MuiTab-root': { 
                color: '#8080a0', fontWeight: 500, fontSize: 13, textTransform: 'none',
                '&.Mui-selected': { color: '#fff' } 
              },
              '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 2 },
            }}>
              <Tab label="Basic" />
              <Tab label="Auth" />
              <Tab label="Advanced" />
              <Tab label="Results" />
            </Tabs>

            {/* Basic Tab */}
            {externalTab === 0 && (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                  URL <span style={{ color: '#ef4444' }}>*</span>
                </Typography>
                <TextField
                  fullWidth size="small"
                  value={config.url || ''}
                  onChange={(e) => setConfig({ ...config, url: e.target.value })}
                  placeholder="https://api.example.com/data"
                  sx={{ ...inputSx, mb: 2 }}
                />

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.5, fontWeight: 500 }}>Method</Typography>
                <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                  <Select 
                    value={config.method || 'GET'} 
                    onChange={(e) => setConfig({ ...config, method: e.target.value })} 
                    sx={inputSx}
                    MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                  >
                    {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => <MenuItem key={m} value={m}>{m}</MenuItem>)}
                  </Select>
                </FormControl>

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Headers (JSON)</Typography>
                <TextField
                  fullWidth size="small" multiline rows={2}
                  value={config.headers || '{\n  "Content-Type": "application/json"\n}'}
                  onChange={(e) => setConfig({ ...config, headers: e.target.value })}
                  sx={{ ...inputSx, mb: 2, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12 } }}
                />

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Body (JSON)</Typography>
                <TextField
                  fullWidth size="small" multiline rows={3}
                  value={config.body || ''}
                  onChange={(e) => setConfig({ ...config, body: e.target.value })}
                  placeholder='{\n  "key": "{{input.value}}"\n}'
                  sx={{ ...inputSx, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12 } }}
                />
                <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                  Request body for POST/PUT/PATCH
                </Typography>
              </Box>
            )}

            {/* Auth Tab */}
            {externalTab === 1 && (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Auth Type</Typography>
                <FormControl fullWidth size="small" sx={{ mb: 2.5 }}>
                  <Select 
                    value={config.auth_type || 'None'} 
                    onChange={(e) => setConfig({ ...config, auth_type: e.target.value })} 
                    sx={inputSx}
                    MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                  >
                    {['None', 'Bearer Token', 'API Key', 'Basic Auth'].map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                  </Select>
                </FormControl>

                {config.auth_type && config.auth_type !== 'None' && (
                  <>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Token/Key</Typography>
                    <TextField
                      fullWidth size="small" type="password"
                      value={config.auth_token || ''}
                      onChange={(e) => setConfig({ ...config, auth_token: e.target.value })}
                      placeholder="Your API key or token"
                      sx={{ ...inputSx, mb: 2.5 }}
                    />

                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Auth Header Name</Typography>
                    <TextField
                      fullWidth size="small"
                      value={config.auth_header || 'Authorization'}
                      onChange={(e) => setConfig({ ...config, auth_header: e.target.value })}
                      placeholder="X-API-Key"
                      sx={inputSx}
                    />
                  </>
                )}
              </Box>
            )}

            {/* Advanced Tab */}
            {externalTab === 2 && (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Timeout (seconds)</Typography>
                <TextField
                  fullWidth size="small" type="number"
                  value={config.timeout || 30}
                  onChange={(e) => setConfig({ ...config, timeout: parseInt(e.target.value) || 30 })}
                  sx={{ ...inputSx, mb: 2.5 }}
                />

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Retries</Typography>
                <TextField
                  fullWidth size="small" type="number"
                  value={config.retries || 3}
                  onChange={(e) => setConfig({ ...config, retries: parseInt(e.target.value) || 0 })}
                  sx={{ ...inputSx, mb: 2.5 }}
                />

                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                  <Box>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>Follow Redirects</Typography>
                  </Box>
                  <Switch
                    checked={config.follow_redirects !== false}
                    onChange={(e) => setConfig({ ...config, follow_redirects: e.target.checked })}
                    sx={{
                      '& .MuiSwitch-switchBase.Mui-checked': { color: '#8b5cf6' },
                      '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#6366f1' },
                    }}
                  />
                </Box>

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Output Variable</Typography>
                <TextField
                  fullWidth size="small"
                  value={config.external_output_variable || ''}
                  onChange={(e) => setConfig({ ...config, external_output_variable: e.target.value })}
                  placeholder="api_response"
                  sx={inputSx}
                />
                <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                  Variable name to store the response
                </Typography>
              </Box>
            )}

            {/* Results Tab */}
            {externalTab === 3 && (
              <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {/* Test API Button */}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
                  <Button
                    variant="contained"
                    startIcon={loadingExternalFields ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
                    onClick={testExternalApi}
                    disabled={loadingExternalFields || !config.url}
                    sx={{
                      background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
                      '&:disabled': { bgcolor: '#4a4a6a' },
                    }}
                  >
                    {loadingExternalFields ? 'Checking...' : 'Load fields from API'}
                  </Button>
                  
                  {externalApiFields.length > 0 && (
                    <Chip 
                      label={`${externalApiFields.length} fields found`} 
                      size="small" 
                      color="success"
                      sx={{ fontSize: 11 }}
                    />
                  )}
                </Box>
                
                {externalApiError && (
                  <Box sx={{ p: 1.5, bgcolor: 'rgba(239, 68, 68, 0.1)', borderRadius: 1, border: '1px solid #ef4444', mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#ef4444' }}>
                      ⚠️ {externalApiError}
                    </Typography>
                  </Box>
                )}
                
                {!config.url && (
                  <Box sx={{ p: 1.5, bgcolor: '#252540', borderRadius: 1, border: '1px solid #3a3a5a', mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#f59e0b' }}>
                      💡 Set the URL in the Basic tab before loading the fields
                    </Typography>
                  </Box>
                )}

                {(externalApiRawData !== null || externalApiFields.length > 0) && (() => {
                  const topLimit = Math.max(1, Number(config.preview_limit ?? 5) || 5);
                  const recordsList = Array.isArray(externalApiRawData)
                    ? externalApiRawData
                    : (externalApiRawData && typeof externalApiRawData === 'object'
                        ? (externalApiRawData.records || externalApiRawData.items || externalApiRawData.data || externalApiRawData.results || null)
                        : null);
                  const slicedPreview = Array.isArray(recordsList)
                    ? recordsList.slice(0, topLimit)
                    : externalApiRawData;
                  const totalCount = Array.isArray(recordsList) ? recordsList.length : (externalApiRawData ? 1 : 0);

                  return (
                    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1.5, bgcolor: '#252540', borderRadius: 1, border: '1px solid #3a3a5a', mb: 1.5, gap: 2 }}>
                        <Typography sx={{ fontSize: 12, color: '#22c55e', fontWeight: 500 }}>
                          {Array.isArray(recordsList)
                            ? `Showing top ${Math.min(topLimit, totalCount)} of ${totalCount} JSON records`
                            : 'JSON Response Preview'}
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Typography sx={{ fontSize: 12, color: '#b0b0d0' }}>Top</Typography>
                          <TextField
                            type="number"
                            size="small"
                            inputProps={{ min: 1, max: 100 }}
                            value={config.preview_limit ?? 5}
                            onChange={(e) => setConfig({ ...config, preview_limit: Math.max(1, parseInt(e.target.value || '5', 10) || 5) })}
                            sx={{
                              width: 72,
                              '& .MuiOutlinedInput-root': {
                                bgcolor: '#1e1e32',
                                color: '#fff',
                                fontSize: 12,
                                '& fieldset': { borderColor: '#4a4a6a' },
                              },
                              '& input': { py: 0.6, px: 1, textAlign: 'center' },
                            }}
                          />
                          <Typography sx={{ fontSize: 12, color: '#b0b0d0' }}>results</Typography>
                        </Box>
                      </Box>

                      <Box
                        component="pre"
                        sx={{
                          m: 0,
                          p: 1.5,
                          flex: 1,
                          minHeight: 220,
                          maxHeight: 340,
                          overflow: 'auto',
                          bgcolor: '#161628',
                          color: '#e2e8f0',
                          border: '1px solid #3a3a5a',
                          borderRadius: 1.5,
                          fontFamily: 'monospace',
                          fontSize: 12,
                          lineHeight: 1.5,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {slicedPreview !== null && slicedPreview !== undefined
                          ? JSON.stringify(slicedPreview, null, 2)
                          : 'Click "Load fields from API" to preview JSON results.'}
                      </Box>
                    </Box>
                  );
                })()}
              </Box>
            )}
          </Box>
        ) : (
          /* Generic component fields */
          <Box>
            {node.type === 'vector-field-mapper' ? <FieldMapperEditor config={config} setConfig={setConfig} inputNode={inputNode} outputNode={outputNode} apiBaseUrl={API_BASE_URL} /> : (<>
            {/* Template node - show output variable selector for value_based */}
            {node.type === 'template' && node.config?.template_type === 'value_based' && (
              <Box sx={{ mb: 3, p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3d3d54' }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                  📋 Template settings
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1, fontWeight: 500 }}>
                  Variable to store the response
                </Typography>
                <FormControl fullWidth size="small">
                  <Select
                    value={config.output_variable || ''}
                    onChange={(e) => setConfig({ ...config, output_variable: e.target.value })}
                    sx={inputSx}
                    displayEmpty
                    MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                  >
                    <MenuItem value="" sx={{ color: '#7070a0' }}>-- Select variable --</MenuItem>
                    {(flowVariables || []).map((v) => (
                      <MenuItem key={v.name} value={v.name}>
                        {v.name} ({v.type})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                  The user's selection will be stored in this variable
                </Typography>
              </Box>
            )}
            
            {component.tabs && component.tabs.length > 1 && (
              <Tabs 
                value={externalTab} 
                onChange={(_, v) => setExternalTab(v)} 
                sx={{
                  mb: 3,
                  '& .MuiTab-root': { color: '#8080a0', '&.Mui-selected': { color: '#fff' } },
                  '& .MuiTabs-indicator': { bgcolor: '#8b5cf6' },
                }}
              >
                {component.tabs.map((tab: any) => (
                  <Tab key={tab.id} label={tab.label} />
                ))}
              </Tabs>
            )}
            {node.type === 'document-embedder' && component.tabs?.[externalTab]?.id === 'fields' && (() => {
              const up = inputNode || upstreamNodes?.[0];
              const uCfg = up?.config || {};
              const cid = uCfg.connectorId || uCfg.connector_id;
              const cached = cid && Array.isArray(connectorFieldsCache?.[cid]) ? connectorFieldsCache[cid] : [];
              const rawSample = uCfg.input_sample || uCfg.sample_message || uCfg.sample_data;
              let sampleRows: Record<string, any>[] = [];
              if (typeof rawSample === 'string' && rawSample.trim()) {
                try {
                  const parsed = JSON.parse(rawSample);
                  sampleRows = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
                } catch {}
              } else if (Array.isArray(rawSample)) {
                sampleRows = rawSample;
              }
              const sampleKeys = sampleRows[0] && typeof sampleRows[0] === 'object' ? Object.keys(sampleRows[0]) : [];
              const explicit = [
                ...(Array.isArray(uCfg.output_fields) ? uCfg.output_fields : []),
                ...(Array.isArray(uCfg.selected_fields) ? uCfg.selected_fields : []),
                ...(Array.isArray(uCfg.output_mappings) ? uCfg.output_mappings.map((m: any) => m?.output || m?.target || m?.to || m?.field) : []),
                ...(Array.isArray(config.in_fields) ? config.in_fields : []),
              ]
                .map((f: any) => (typeof f === 'string' ? f : f?.name || f?.field))
                .filter((f: any): f is string => typeof f === 'string' && f.trim().length > 0);
              const upstreamFields = Array.from(new Set(sampleKeys.length > 0 ? sampleKeys : (explicit.length > 0 ? explicit : cached)));
              return (
                <DocumentEmbedderFieldsTab
                  config={config}
                  setConfig={setConfig}
                  upstreamFields={upstreamFields}
                  onFieldsResolved={(resolved: string[]) => {
                    const prev: string[] = Array.isArray(config._upstream_fields) ? config._upstream_fields : [];
                    if (resolved.length > 0 && prev.join('\0') !== resolved.join('\0')) {
                      setConfig((c: Record<string, any>) => ({ ...c, _upstream_fields: resolved }));
                    }
                  }}
                  sampleRows={sampleRows}
                  inputSx={inputSx}
                />
              );
            })()}
            {node.type === 'document-embedder' && component.tabs?.[externalTab]?.id === 'mapping' && (
              <DocumentEmbedderMappingTab
                config={config}
                setConfig={setConfig}
                outputNode={outputNode}
                inputSx={inputSx}
              />
            )}
            {node.type === 'document-embedder' && component.tabs?.[externalTab]?.id === 'model' && (
              <Typography sx={{ fontSize: 11.5, color: '#94a3b8', mb: 2 }}>
                Chunking only splits long text. Short DB and JSON rows pass through intact.
              </Typography>
            )}
            
            {component.type === 'trigger-manual' && externalTab === 1 ? (
              <StartScheduleTab
                config={config}
                setConfig={setConfig}
                selectMenuProps={{
                  PaperProps: {
                    sx: {
                      bgcolor: '#2a2a42',
                      border: '1px solid #4a4a6a',
                      '& .MuiMenuItem-root': {
                        color: '#e0e0e0',
                        '&:hover': { bgcolor: '#3a3a5a' },
                        '&.Mui-selected': { bgcolor: '#4a4a6a', '&:hover': { bgcolor: '#5a5a7a' } },
                      },
                    },
                  },
                }}
              />
            ) : fields
              .filter((f: any) => {
                if (node.type === 'document-embedder') {
                  const activeTabId = component.tabs?.[externalTab]?.id;
                  if (activeTabId === 'fields' || activeTabId === 'mapping') return false;
                  return !f.tab || f.tab === activeTabId;
                }
                if (component.type !== 'trigger-event') return true;
                const src = config.platform || 'Local Folder (New File)';
                if (f.name === 'connector_id') return src !== 'Local Folder (New File)';
                return true;
              })
              .map((rawField: any) => {
                let field = rawField;
                if (component.type === 'trigger-event') {
                  const src = config.platform || 'Local Folder (New File)';
                  if (src === 'Local Folder (New File)') {
                    if (rawField.name === 'watch_target') field = { ...rawField, label: 'Folder Path', placeholder: 'e.g. C:\\python\\LoadAI\\uploads', helpText: 'Local or shared directory path to watch for incoming files' };
                    if (rawField.name === 'cursor_field') field = { ...rawField, label: 'File Timestamp Field', placeholder: 'mtime', helpText: 'Uses file modified time (mtime) to process each new file once' };
                    if (rawField.name === 'event_filter') field = { ...rawField, label: 'File Pattern Filter', placeholder: 'e.g. *.pdf or *.csv', helpText: 'Glob pattern to match specific file extensions' };
                  } else if (src === 'Database Table (New / Updated Row)') {
                    if (rawField.name === 'connector_id') field = { ...rawField, label: 'Database Connector', placeholder: 'Enter PostgreSQL / Oracle Connector ID', helpText: 'Registered database connection to query' };
                    if (rawField.name === 'watch_target') field = { ...rawField, label: 'Table Name (schema.table)', placeholder: 'e.g. public.orders', helpText: 'Database table to poll for new or updated rows' };
                    if (rawField.name === 'cursor_field') field = { ...rawField, label: 'Watermark / Cursor Column', placeholder: 'e.g. id or updated_at', helpText: 'Monotonically increasing ID or timestamp column' };
                    if (rawField.name === 'event_filter') field = { ...rawField, label: 'SQL WHERE Filter', placeholder: "e.g. status = 'NEW'", helpText: 'Optional SQL condition to filter rows' };
                  } else {
                    if (rawField.name === 'connector_id') field = { ...rawField, label: 'Registered Connector', placeholder: 'Enter Connector ID', helpText: 'Select the connector configured in Connectors' };
                    if (rawField.name === 'watch_target') field = { ...rawField, label: 'Mailbox / Channel / Topic', placeholder: 'e.g. INBOX or #orders', helpText: 'Specific folder, channel, or stream to monitor' };
                    if (rawField.name === 'cursor_field') field = { ...rawField, label: 'Event Cursor / ID Field', placeholder: 'e.g. message_id or timestamp', helpText: 'Field used to deduplicate processed events' };
                    if (rawField.name === 'event_filter') field = { ...rawField, label: 'Event Filter Expression', placeholder: "e.g. subject contains 'urgent'", helpText: 'Optional filter expression to match specific events' };
                  }
                }
                return (
              <Box key={field.name} sx={{ mb: 2.5 }}>
                {component.type === 'trigger-event' && field.name === 'platform' && (
                  <Box sx={{ mb: 2.5, p: 1.75, bgcolor: '#262642', borderRadius: 1.5, border: '1px solid #4c4c7a' }}>
                    <Button fullWidth variant="contained" onClick={handleTestPollEvent} disabled={pollingEvent}
                      sx={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontWeight: 600, textTransform: 'none' }}>
                      {pollingEvent ? 'Polling Event Source...' : 'Test / Poll Now'}
                    </Button>
                    {eventPollMsg && (
                      <Typography sx={{ mt: 1, fontSize: 11.5, color: eventPollMsg.startsWith('Error') ? '#f87171' : '#34d399', wordBreak: 'break-all' }}>
                        {eventPollMsg}
                      </Typography>
                    )}
                  </Box>
                )}
                {component.type === 'trigger-webhook' && field.name === 'api_slug' && (
                  <Box sx={{ mb: 2.5, p: 1.75, bgcolor: '#262642', borderRadius: 1.5, border: '1px solid #4c4c7a' }}>
                    <Button fullWidth variant="contained" onClick={handleCreateWebhookApi} disabled={creatingWebhookApi}
                      sx={{ background: 'linear-gradient(135deg, #10b981, #059669)', fontWeight: 600, textTransform: 'none' }}>
                      {creatingWebhookApi ? 'Creating API...' : 'Create / Update API in Registry'}
                    </Button>
                    {webhookApiMsg && (
                      <Typography sx={{ mt: 1, fontSize: 11.5, color: webhookApiMsg.startsWith('Error') ? '#f87171' : '#34d399', wordBreak: 'break-all' }}>
                        {webhookApiMsg}
                      </Typography>
                    )}
                  </Box>
                )}
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.5, fontWeight: 500 }}>
                  {field.label} {field.required && <span style={{ color: '#ef4444' }}>*</span>}
                </Typography>
                {component.type === 'trigger-event' && field.name === 'connector_id' ? (
                  <ConnectorSelect
                    value={config.connector_id || ''}
                    categories={(config.platform || '').startsWith('Database Table') ? ['db', 'rdb'] : ['db', 'rdb', 'file', 'storage']}
                    onChange={(val) => setConfig({ ...config, connector_id: val, watch_target: '', cursor_field: 'id' })}
                    sx={inputSx}
                  />
                ) : component.type === 'trigger-event' && field.name === 'watch_target' && (config.platform || '').startsWith('Database Table') ? (
                  <FormControl fullWidth size="small" sx={inputSx}>
                    <Select
                      value={config.watch_target || ''}
                      displayEmpty
                      onChange={(e) => {
                        const tblName = e.target.value;
                        const tblObj = eventTables.find((t: any) => t.name === tblName);
                        const defaultCursor = tblObj?.primary_key?.[0] || tblObj?.columns?.[0]?.name || 'id';
                        setConfig({ ...config, watch_target: tblName, cursor_field: defaultCursor });
                      }}
                      MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0', maxHeight: 300 } } }}
                    >
                      <MenuItem value="" disabled>
                        <em>{!config.connector_id ? 'Select a Database Connector first...' : loadingEventTables ? 'Loading tables...' : eventTables.length === 0 ? 'No tables found' : 'Select a table...'}</em>
                      </MenuItem>
                      {eventTables.map((t: any) => (
                        <MenuItem key={t.name} value={t.name}>
                          {t.name} ({t.kind})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                ) : component.type === 'trigger-event' && field.name === 'cursor_field' && (config.platform || '').startsWith('Database Table') && eventTables.some((t: any) => t.name === config.watch_target) ? (
                  <FormControl fullWidth size="small" sx={inputSx}>
                    <Select
                      value={config.cursor_field || ''}
                      displayEmpty
                      onChange={(e) => setConfig({ ...config, cursor_field: e.target.value })}
                      MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0', maxHeight: 300 } } }}
                    >
                      {(eventTables.find((t: any) => t.name === config.watch_target)?.columns || []).map((col: any) => (
                        <MenuItem key={col.name} value={col.name}>
                          {col.name} ({col.type})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                ) : component.type === 'trigger-manual' && field.name === 'initial_variables' ? (
                  (() => {
                    const rows: Array<{ name: string; value: any }> = Array.isArray(config.initial_variables) ? config.initial_variables : [];
                    const updateRows = (next: Array<{ name: string; value: any }>) => setConfig({ ...config, initial_variables: next });
                    const usedNames = new Set(rows.map((r) => r.name).filter(Boolean));
                    return (
                      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {rows.map((row, idx) => {
                          const varDef = (flowVariables || []).find((v) => v.name === row.name);
                          return (
                            <Box key={idx} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                              <FormControl size="small" sx={{ ...inputSx, minWidth: 190, flex: 1 }}>
                                <Select
                                  value={row.name || ''}
                                  displayEmpty
                                  onChange={(e) => {
                                    const picked = String(e.target.value);
                                    const pickedDef = (flowVariables || []).find((v) => v.name === picked);
                                    const next = [...rows];
                                    next[idx] = { name: picked, value: pickedDef?.defaultValue ?? '' };
                                    updateRows(next);
                                  }}
                                  MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0', maxHeight: 280 } } }}
                                >
                                  <MenuItem value="" disabled><em>Select variable...</em></MenuItem>
                                  {(flowVariables || []).map((v) => (
                                    <MenuItem key={v.name} value={v.name} disabled={usedNames.has(v.name) && v.name !== row.name}>
                                      {v.name} ({v.type})
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                              {varDef?.type === 'boolean' ? (
                                <FormControl size="small" sx={{ ...inputSx, flex: 1 }}>
                                  <Select
                                    value={String(row.value ?? 'false')}
                                    onChange={(e) => {
                                      const next = [...rows];
                                      next[idx] = { ...row, value: e.target.value === 'true' };
                                      updateRows(next);
                                    }}
                                    MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0' } } }}
                                  >
                                    <MenuItem value="true">true</MenuItem>
                                    <MenuItem value="false">false</MenuItem>
                                  </Select>
                                </FormControl>
                              ) : (
                                <TextField
                                  size="small"
                                  type={varDef?.type === 'int' || varDef?.type === 'float' ? 'number' : 'text'}
                                  placeholder={varDef ? `Initial ${varDef.type} value...` : 'Initial value...'}
                                  value={row.value ?? ''}
                                  onChange={(e) => {
                                    const rawVal = e.target.value;
                                    const parsedVal = (varDef?.type === 'int' || varDef?.type === 'float') && rawVal !== '' ? Number(rawVal) : rawVal;
                                    const next = [...rows];
                                    next[idx] = { ...row, value: parsedVal };
                                    updateRows(next);
                                  }}
                                  sx={{ ...inputSx, flex: 1 }}
                                />
                              )}
                              <IconButton size="small" onClick={() => updateRows(rows.filter((_, i) => i !== idx))} sx={{ color: '#f87171' }}>
                                <Delete fontSize="small" />
                              </IconButton>
                            </Box>
                          );
                        })}
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 0.25 }}>
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<Add />}
                            disabled={(flowVariables || []).length === 0 || rows.length >= (flowVariables || []).length}
                            onClick={() => updateRows([...rows, { name: '', value: '' }])}
                            sx={{ textTransform: 'none', borderColor: '#4a4a6a', color: '#c4b5fd', '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.1)' } }}
                          >
                            Add Variable
                          </Button>
                          {(flowVariables || []).length === 0 && (
                            <Typography sx={{ fontSize: 11, color: '#94a3b8' }}>
                              Define variables in the Variables tab first
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    );
                  })()
                ) : (component.type === 'vector-source' || component.type === 'vector-target') && field.name === 'collection' && vectorTables.length > 0 ? (
                  <FormControl fullWidth size="small" sx={inputSx}>
                    <Select value={config.collection || ''} displayEmpty onChange={(e) => {
                      const tblName = e.target.value;
                      const tblObj = vectorTables.find((t: any) => t.name === tblName);
                      const vecColObj = (tblObj?.columns || []).find((c: any) => c.is_vector) || (tblObj?.columns || []).find((c: any) => c.name === 'embedding');
                      const vecColName = vecColObj?.name || tblObj?.vector_columns?.[0] || config.vector_column || 'embedding';
                      const detectedDims = vecColObj?.dimensions || '';
                      const idColName = tblObj?.primary_key?.[0] || config.id_column || 'id';
                      const discoveredCols = (tblObj?.columns || []).map((c: any) => c.dimensions ? `${c.name} (${c.dimensions}D)` : c.name);
                      setConfig({ ...config, collection: tblName, vector_column: vecColName, id_column: idColName, dimensions: detectedDims || config.dimensions || '', parsed_fields: discoveredCols.length > 0 ? discoveredCols : [idColName, detectedDims ? `${vecColName} (${detectedDims}D)` : vecColName] });
                    }} MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0', maxHeight: 300 } } }}>
                      <MenuItem value="" disabled><em>{loadingVectorTables ? 'Loading tables...' : 'Select a table...'}</em></MenuItem>
                      {vectorTables.map((t: any) => {
                        const vCol = (t.columns || []).find((c: any) => c.is_vector);
                        const dimLabel = vCol?.dimensions ? ` - ${vCol.dimensions}D` : vCol ? ` - ${vCol.name}` : '';
                        return <MenuItem key={t.name} value={t.name}>{t.name} ({t.kind}{dimLabel})</MenuItem>;
                      })}
                    </Select>
                  </FormControl>
                ) : (component.type === 'vector-source' || component.type === 'vector-target') && field.name === 'vector_column' && vectorTables.some((t: any) => t.name === config.collection) ? (
                  <FormControl fullWidth size="small" sx={inputSx}>
                    <Select value={config.vector_column || ''} displayEmpty onChange={(e) => {
                      const colName = e.target.value;
                      const tblObj = vectorTables.find((t: any) => t.name === config.collection);
                      const colObj = (tblObj?.columns || []).find((c: any) => c.name === colName);
                      const nextDims = colObj?.dimensions || config.dimensions || '';
                      const discoveredCols = (tblObj?.columns || []).map((c: any) => c.name === colName && nextDims ? `${c.name} (${nextDims}D)` : c.dimensions ? `${c.name} (${c.dimensions}D)` : c.name);
                      setConfig({ ...config, vector_column: colName, dimensions: nextDims, parsed_fields: discoveredCols.length > 0 ? discoveredCols : [config.id_column || 'id', nextDims ? `${colName} (${nextDims}D)` : colName] });
                    }} MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a4a', color: '#e2e8f0', maxHeight: 300 } } }}>
                      {(vectorTables.find((t: any) => t.name === config.collection)?.columns || []).map((col: any) => (
                        <MenuItem key={col.name} value={col.name}>{col.name} ({col.type}{col.dimensions ? ` - ${col.dimensions}D` : ''})</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                ) : field.type === 'linked-connector' ? (
                  (() => {
                    const side: LinkedNodeSide = field.linkedNode || 'input';
                    const linked = linkedNodes[side];
                    const connectorId = linked?.config.connector_id;
                    const connector = connectorById(connectorId);
                    const pending = Boolean(connectorId) && vectorConnectors === null;
                    return (
                      <Box
                        sx={{
                          display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1, borderRadius: 1,
                          bgcolor: 'rgba(139, 92, 246, 0.08)', border: '1px solid rgba(139, 92, 246, 0.35)',
                        }}
                      >
                        {connector ? (
                          <>
                            <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: connector.status === 'connected' ? '#22c55e' : connector.status === 'error' ? '#ef4444' : '#8080a0' }} />
                            <Typography sx={{ fontSize: 13, color: '#fff', fontWeight: 600, flex: 1 }} noWrap>{connector.name}</Typography>
                            <Typography sx={{ fontSize: 11, color: '#a0a0c0' }}>
                              {providerInfo(connector.provider).label}
                              {connector.dimensions ? ` · ${connector.dimensions}D` : ''}
                            </Typography>
                          </>
                        ) : (
                          <Typography sx={{ fontSize: 12, color: pending ? '#a0a0c0' : '#f59e0b' }}>
                            {pending
                              ? '…'
                              : !linked
                                ? t(`workflow.linked.${side}.none`)
                                : !connectorId
                                  ? t(`workflow.linked.${side}.no_connector`)
                                  : t('workflow.linked.missing')}
                          </Typography>
                        )}
                      </Box>
                    );
                  })()
                ) : field.type === 'model' ? (
                  (() => {
                    // Models must fit the vector size of the data they describe (e.g. Vector Source test_old = 384D)
                    const sizeFrom = field.modelDimensionsFrom as 'self' | LinkedNodeSide | undefined;
                    const rawDims = sizeFrom === 'self' ? config.dimensions : sizeFrom ? linkedNodes[sizeFrom]?.config?.dimensions : null;
                    const dimensions = rawDims ? Number(rawDims) || null : null;
                    const inheritSide = field.inheritModelFrom as LinkedNodeSide | undefined;
                    const inheritedId = inheritSide ? linkedNodes[inheritSide]?.config.embedding_model_id : '';
                    const inherited = inheritedId ? models.find((m) => m.id === inheritedId) : undefined;
                    const emptyLabel = inherited
                      ? t(`workflow.model_match.inherit_${inheritSide}`).replace('{model}', inherited.name).replace('{dims}', String(inherited.dimensions))
                      : field.autoDetectModel
                        ? dimensions
                          ? t('workflow.model_match.auto_dims').replace('{dims}', String(dimensions))
                          : t('workflow.model_match.auto')
                        : t('workflow.model_match.not_set');
                    return (
                      <>
                        <ModelSelect
                          value={config[field.name] || ''}
                          models={models}
                          loading={modelsLoading}
                          error={modelsError}
                          onChange={(id) => setConfig({ ...config, [field.name]: id })}
                          onRefresh={loadModels}
                          sx={inputSx}
                          dimensions={dimensions}
                          excludeId={field.excludeModelOfField ? config[field.excludeModelOfField] : undefined}
                          emptyLabel={emptyLabel}
                        />
                        {dimensions && (<Typography sx={{ fontSize: 11, color: '#94a3b8', mt: 0.5 }}>{t('workflow.model_match.info').replace('{name}', (sizeFrom === 'self' ? config.collection : sizeFrom ? linkedNodes[sizeFrom]?.config?.collection : '') || 'table').replace(/\{dims\}/g, String(dimensions))}</Typography>)}
                      </>
                    );
                  })()
                ) : field.type === 'merge-join-correlate' ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    {Array.from({ length: field.srcCount || 2 }, (_, idx) => {
                      const sNum = idx + 1;
                      const m = /^\{\{([^.}]+)\.output\}\}$/.exec(String(config[`source${sNum}`] || ''));
                      const uNode = m ? upstreamNodes.find((u) => u.id === m[1]) : upstreamNodes[idx];
                      const cols = uNode ? (upstreamFieldMap[uNode.id] || []) : [];
                      const keyName = `merge_key_${sNum}`;
                      const curVal = config[keyName] || '';
                      return (
                        <React.Fragment key={keyName}>
                          {idx > 0 && <Typography sx={{ fontWeight: 700, color: '#94a3b8' }}>=</Typography>}
                          <FormControl size="small" sx={{ flex: 1, minWidth: 160 }}>
                            <Select
                              displayEmpty
                              value={curVal}
                              onChange={(e) => setConfig({ ...config, [keyName]: e.target.value })}
                              sx={inputSx}
                              MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                            >
                              <MenuItem value=""><em style={{ color: '#94a3b8' }}>Source {sNum} field...</em></MenuItem>
                              {cols.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                              {curVal && !cols.includes(curVal) && <MenuItem value={curVal}>{curVal}</MenuItem>}
                            </Select>
                          </FormControl>
                        </React.Fragment>
                      );
                    })}
                  </Box>
                ) : field.type === 'merge-output-fields' ? (
                  (() => {
                    const sNum = field.sourceIdx || 1;
                    const m = /^\{\{([^.}]+)\.output\}\}$/.exec(String(config[`source${sNum}`] || ''));
                    const uNode = m ? upstreamNodes.find((u) => u.id === m[1]) : upstreamNodes[sNum - 1];
                    const cols = uNode ? (upstreamFieldMap[uNode.id] || []) : [];
                    const selected = String(config[field.name] || '').split(',').map((s) => s.trim()).filter(Boolean);
                    return (
                      <FormControl fullWidth size="small">
                        <Select
                          multiple
                          displayEmpty
                          value={selected}
                          onChange={(e) => {
                            const arr = typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value;
                            setConfig({ ...config, [field.name]: arr.join(', ') });
                          }}
                          renderValue={(vals: any) => (vals as string[]).length === 0 ? <em style={{ color: '#94a3b8' }}>All fields</em> : (vals as string[]).join(', ')}
                          sx={inputSx}
                          MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                        >
                          {cols.length === 0 && <MenuItem disabled value=""><em>No parsed fields found</em></MenuItem>}
                          {cols.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                        </Select>
                      </FormControl>
                    );
                  })()
                ) : field.type === 'upstream-source' ? (
                  <FormControl fullWidth size="small">
                    <Select
                      displayEmpty
                      value={config[field.name] || ''}
                      onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                      sx={inputSx}
                      MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                    >
                      <MenuItem value="">
                        <em style={{ color: '#94a3b8' }}>
                          {upstreamNodes.length === 0 ? 'No upstream node connected' : 'Select connected source...'}
                        </em>
                      </MenuItem>
                      {upstreamNodes.map((uNode, idx) => {
                        const uComp = getComponent(uNode.type);
                        const label = uNode.config?.node_name?.trim() || uComp?.name || uNode.type;
                        const val = `{{${uNode.id}.output}}`;
                        return (
                          <MenuItem key={uNode.id} value={val}>
                            #{idx + 1} ? {label} ({val})
                          </MenuItem>
                        );
                      })}
                      {config[field.name] && !upstreamNodes.some(u => `{{${u.id}.output}}` === config[field.name]) && (
                        <MenuItem value={config[field.name]}>{config[field.name]}</MenuItem>
                      )}
                    </Select>
                  </FormControl>
                ) : field.type === 'connector' ? (
                  <ConnectorSelect
                    value={config[field.name] || ''}
                    categories={field.connectorCategories || []}
                    onChange={(id) => setConfig({ ...config, [field.name]: id })}
                    sx={inputSx}
                  />
                ) : field.type === 'select' ? (
                  <FormControl fullWidth size="small">
                    <Select
                      value={config[field.name] || field.default || ''}
                      onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                      sx={inputSx}
                      MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                    >
                      {(field.options || []).map((opt: any) => {
                        const val = typeof opt === 'object' && opt !== null ? opt.value : opt;
                        const lbl = typeof opt === 'object' && opt !== null ? (opt.label ?? opt.value) : opt;
                        return <MenuItem key={String(val)} value={val}>{lbl}</MenuItem>;
                      })}
                    </Select>
                  </FormControl>
                ) : field.type === 'boolean' ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: 11, color: '#7070a0' }}>{field.helpText}</Typography>
                    <Switch
                      checked={Boolean(config[field.name] ?? field.default)}
                      onChange={(e) => setConfig({ ...config, [field.name]: e.target.checked })}
                    />
                  </Box>
                ) : field.type === 'column' ? (
                  <Box>
                    {schemaPreview?.fileName?.toLowerCase().endsWith('.pdf') ? (
                      <Box sx={{ px: 1.5, py: 1, borderRadius: 1, bgcolor: '#1c1c32', border: '1px solid #35355a' }}>
                        <Typography sx={{ fontSize: 12.5, color: '#c4b5fd', fontWeight: 600 }}>
                          {field.name === 'text_column'
                            ? 'PDF Document ? all extracted text chunks are parsed automatically'
                            : 'Not applicable for PDF documents (unsupervised single-column mode)'}
                        </Typography>
                      </Box>
                    ) : (
                    <FormControl fullWidth size="small">
                      <Select
                        displayEmpty
                        value={config[field.name] ?? field.default ?? ''}
                        onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                        sx={inputSx}
                        MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', maxWidth: 520, '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                      >
                        {field.allowEmpty && (
                          <MenuItem value="">
                            <em style={{ color: '#9090b8' }}>None (unsupervised / single-column mode)</em>
                          </MenuItem>
                        )}
                        {(schemaPreview?.columns || []).map((col) => (
                          <MenuItem key={col.name} value={col.name}>
                            <Box sx={{ display: 'flex', flexDirection: 'column', py: 0.25, overflow: 'hidden' }}>
                              <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#ffffff' }}>{col.name}</Typography>
                              {col.sample && (
                                <Typography sx={{ fontSize: 11, color: '#9a9ec4', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  Sample: "{col.sample}"
                                </Typography>
                              )}
                            </Box>
                          </MenuItem>
                        ))}
                        {config[field.name] && !(schemaPreview?.columns || []).some((c) => c.name === config[field.name]) && (
                          <MenuItem value={config[field.name]}>{config[field.name]}</MenuItem>
                        )}
                      </Select>
                    </FormControl>
                    )}

                    {field.name === 'text_column' && (
                      <Box sx={{ mt: 1 }}>
                        {schemaLoading ? (
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <CircularProgress size={14} />
                            <Typography sx={{ fontSize: 11, color: '#9a9ec4' }}>Inspecting sample rows...</Typography>
                          </Box>
                        ) : schemaError ? (
                          <Typography sx={{ fontSize: 11, color: '#ff8a80' }}>{schemaError}</Typography>
                        ) : schemaPreview && schemaPreview.rows.length > 0 ? (
                          <Box sx={{ bgcolor: '#171728', border: '1px solid #2e2e4a', borderRadius: 1, p: 1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <Typography sx={{ fontSize: 11, color: '#a5b4fc', fontWeight: 600 }}>
                                Detected {schemaPreview.columns.length} field(s) from {schemaPreview.fileName}
                              </Typography>
                              <Button
                                size="small"
                                onClick={() => setShowSampleRows((v) => !v)}
                                sx={{ fontSize: 11, py: 0, px: 1, minWidth: 0, color: '#c4b5fd', textTransform: 'none' }}
                              >
                                {showSampleRows ? 'Hide Sample Rows' : `Preview Sample (${schemaPreview.rows.length} rows)`}
                              </Button>
                            </Box>
                            {showSampleRows && (
                              <Box sx={{ mt: 1 }}>
                                <Typography sx={{ fontSize: 10.5, color: '#9a9ec4', mb: 0.75 }}>
                                  Click any column below to select it as <strong>Text Column</strong> (or click <strong>+ Pair</strong> for Positive Pair):
                                </Typography>
                                <Box sx={{ maxHeight: 190, overflow: 'auto', bgcolor: '#10101c', borderRadius: 1, border: '1px solid #252540' }}>
                                  <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                                    <Box component="thead" sx={{ position: 'sticky', top: 0, bgcolor: '#1c1c30', zIndex: 1 }}>
                                      <Box component="tr">
                                        {schemaPreview.columns.map((col) => {
                                          const activeText = (config.text_column ?? 'text') === col.name;
                                          const activePair = config.positive_column === col.name;
                                          return (
                                            <Box
                                              component="th"
                                              key={col.name}
                                              onClick={() => setConfig({ ...config, text_column: col.name })}
                                              sx={{
                                                textAlign: 'left',
                                                px: 1.25,
                                                py: 0.75,
                                                borderBottom: '1px solid #2e2e4a',
                                                borderRight: '1px solid #222238',
                                                cursor: 'pointer',
                                                bgcolor: activeText ? 'rgba(124, 77, 255, 0.25)' : activePair ? 'rgba(20, 184, 166, 0.2)' : 'transparent',
                                                '&:hover': { bgcolor: activeText ? 'rgba(124, 77, 255, 0.35)' : 'rgba(255,255,255,0.06)' },
                                                whiteSpace: 'nowrap',
                                              }}
                                            >
                                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                                                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: activeText ? '#c4b5fd' : activePair ? '#5eead4' : '#e5e7eb' }}>
                                                  {col.name}
                                                </Typography>
                                                {activeText ? (
                                                  <Chip label="Text" size="small" sx={{ height: 17, fontSize: 10, bgcolor: '#7c4dff', color: '#fff' }} />
                                                ) : activePair ? (
                                                  <Chip label="Pair" size="small" sx={{ height: 17, fontSize: 10, bgcolor: '#0d9488', color: '#fff' }} />
                                                ) : (
                                                  <Chip
                                                    label="+ Pair"
                                                    size="small"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setConfig({ ...config, positive_column: col.name });
                                                    }}
                                                    sx={{ height: 17, fontSize: 10, bgcolor: '#262640', color: '#a5b4fc', '&:hover': { bgcolor: '#0d9488', color: '#fff' } }}
                                                  />
                                                )}
                                              </Box>
                                            </Box>
                                          );
                                        })}
                                      </Box>
                                    </Box>
                                    <Box component="tbody">
                                      {schemaPreview.rows.map((r, rIdx) => (
                                        <Box component="tr" key={rIdx} sx={{ '&:hover': { bgcolor: 'rgba(255,255,255,0.02)' } }}>
                                          {schemaPreview.columns.map((col) => {
                                            const activeText = (config.text_column ?? 'text') === col.name;
                                            const activePair = config.positive_column === col.name;
                                            const rawVal = r?.[col.name];
                                            const displayVal = rawVal === null || rawVal === undefined
                                              ? ''
                                              : typeof rawVal === 'object'
                                                ? JSON.stringify(rawVal)
                                                : String(rawVal);
                                            return (
                                              <Box
                                                component="td"
                                                key={col.name}
                                                onClick={() => setConfig({ ...config, text_column: col.name })}
                                                title={displayVal}
                                                sx={{
                                                  px: 1.25,
                                                  py: 0.65,
                                                  borderBottom: '1px solid #1e1e32',
                                                  borderRight: '1px solid #1e1e32',
                                                  color: activeText ? '#ede9fe' : '#cbd5e1',
                                                  bgcolor: activeText ? 'rgba(124, 77, 255, 0.10)' : activePair ? 'rgba(20, 184, 166, 0.08)' : 'transparent',
                                                  cursor: 'pointer',
                                                  maxWidth: 260,
                                                  overflow: 'hidden',
                                                  textOverflow: 'ellipsis',
                                                  whiteSpace: 'nowrap',
                                                }}
                                              >
                                                {displayVal}
                                              </Box>
                                            );
                                          })}
                                        </Box>
                                      ))}
                                    </Box>
                                  </Box>
                                </Box>
                              </Box>
                            )}
                          </Box>
                        ) : null}
                      </Box>
                    )}
                  </Box>
                ) : field.type === 'folder' ? (
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <TextField
                      fullWidth size="small"
                      autoComplete="off"
                      value={config[field.name] ?? field.default ?? ''}
                      onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                      placeholder={field.placeholder || 'Click Browse to choose a folder...'}
                      sx={inputSx}
                    />
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<FolderOpen />}
                      onClick={() => setFolderPickerField(field.name)}
                      sx={{ color: '#c0c0e0', borderColor: '#3f3f60', whiteSpace: 'nowrap', '&:hover': { borderColor: '#7c4dff', bgcolor: '#252540' } }}
                    >
                      Browse
                    </Button>
                  </Box>
                ) : node.type === 'file-target' && field.name === 'filename' ? (() => {
                  const isSplitMode = Boolean(config.split_by);
                  const fSet = new Set<string>();
                  const addKeys = (s: any) => { const first = Array.isArray(s) ? s.at(0) : s?.records?.at?.(0) ?? s; if (first && typeof first === 'object') Object.keys(first).forEach(k => fSet.add(k)); };
                  [upstreamNode, inputNode].filter(Boolean).forEach((srcNode: any) => {
                    const ic = srcNode.config || {};
                    (ic.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) fSet.add(String(n)); });
                    (ic.output_mappings || []).forEach((m: any) => { const c = m?.output || m?.target || m?.to || m?.field; if (c) fSet.add(String(c)); });
                    (ic.mappings || []).forEach((m: any) => { const c = m?.target || m?.output || m?.to || m?.field; if (c) fSet.add(String(c)); });
                    (ic.selected_fields || []).forEach((f: any) => f && fSet.add(String(f)));
                    (ic.parsed_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name; if (n) fSet.add(String(n)); });
                    (ic.transform_blocks || []).forEach((b: any) => { if (b?.config?.target_field) fSet.add(String(b.config.target_field)); if (b?.config?.field) fSet.add(String(b.config.field)); });
                    (ic.external_api_fields || []).forEach((f: any) => f && fSet.add(String(f)));
                    if (ic.external_api_sample) addKeys(ic.external_api_sample);
                    (ic.external_output_mappings || []).forEach((m: any) => m?.field && fSet.add(String(m.field)));
                    if (srcNode.type === 'loop') { if (ic.loop_variable) fSet.add(String(ic.loop_variable)); if (ic.index_variable) fSet.add(String(ic.index_variable)); }
                  });
                  (schemaPreview?.columns || []).forEach(c => c?.name && fSet.add(c.name));
                  const fList = Array.from(fSet);
                  const srcLabel = upstreamNode?.config?.template_name || upstreamNode?.type || inputNode?.type || 'upstream';
                  return (
                    <Box sx={{ p: 1.5, bgcolor: '#171728', border: '1px solid #2e2e4a', borderRadius: 1.5 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, mb: 1 }}>File Output Mode (Choose One):</Typography>
                      <Box sx={{ display: 'flex', bgcolor: '#10101e', borderRadius: 1.5, p: 0.4, mb: 1.5, border: '1px solid #2e2e4a' }}>
                        <Box
                          onClick={() => setConfig({ ...config, split_by: '', filename: config.filename || 'output.jsonl' })}
                          sx={{
                            flex: 1, textAlign: 'center', py: 0.65, px: 1, borderRadius: 1, cursor: 'pointer',
                            background: !isSplitMode ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                          }}
                        >
                          <Typography sx={{ fontSize: 11.5, fontWeight: !isSplitMode ? 600 : 400, color: !isSplitMode ? '#fff' : '#8080a0' }}>
                            Single File (Output Filename)
                          </Typography>
                        </Box>
                        <Box
                          onClick={() => setConfig({ ...config, filename: '', split_by: config.split_by || fList[0] || '__split__' })}
                          sx={{
                            flex: 1, textAlign: 'center', py: 0.65, px: 1, borderRadius: 1, cursor: 'pointer',
                            background: isSplitMode ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                          }}
                        >
                          <Typography sx={{ fontSize: 11.5, fontWeight: isSplitMode ? 600 : 400, color: isSplitMode ? '#fff' : '#8080a0' }}>
                            Split Into Separate Files By Field
                          </Typography>
                        </Box>
                      </Box>

                      {!isSplitMode ? (
                        <Box>
                          <TextField fullWidth size="small" autoComplete="off" value={config.filename ?? 'output.jsonl'} onChange={(e) => setConfig({ ...config, filename: e.target.value, split_by: '' })} placeholder="output.jsonl" sx={inputSx} />
                          <Box sx={{ mt: 1, p: 1, bgcolor: '#121222', border: '1px solid #282842', borderRadius: 1 }}>
                            <Typography sx={{ fontSize: 10.5, color: '#a5b4fc', fontWeight: 600, mb: 0.6 }}>Insert Defined Flow Variable into Filename:</Typography>
                            {(flowVariables || []).length > 0 ? (
                              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                                {(flowVariables || []).map((v) => (
                                  <Chip key={v.name} label={`{{${v.name}}}`} size="small" onClick={() => { const cur = String(config.filename ?? 'output.jsonl'); const dot = cur.lastIndexOf('.'); setConfig({ ...config, split_by: '', filename: dot > 0 ? `${cur.slice(0, dot)}_{{${v.name}}}${cur.slice(dot)}` : `${cur}_{{${v.name}}}` }); }} sx={{ bgcolor: '#252545', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', fontFamily: 'monospace', fontSize: 11, cursor: 'pointer', '&:hover': { bgcolor: '#7c4dff', color: '#fff' } }} />
                                ))}
                              </Box>
                            ) : <Typography sx={{ fontSize: 11, color: '#8080a0' }}>No Flow Variables defined yet. Add variables in the Variables tab first.</Typography>}
                          </Box>
                        </Box>
                      ) : (
                        <Box>
                          <FormControl fullWidth size="small">
                            <Select value={config.split_by === '__split__' ? '' : (config.split_by ?? '')} displayEmpty onChange={(e) => setConfig({ ...config, split_by: e.target.value, filename: '' })} sx={inputSx} MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                              <MenuItem value=""><em style={{ color: '#9090b0' }}>-- Select input field to name each file --</em></MenuItem>
                              {fList.map(fn => <MenuItem key={fn} value={fn}>{fn}</MenuItem>)}
                              {config.split_by && config.split_by !== '__split__' && !fList.includes(config.split_by) && <MenuItem value={config.split_by}>{config.split_by}</MenuItem>}
                            </Select>
                          </FormControl>
                          <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>{fList.length ? `Detected ${fList.length} field(s) from connected ${srcLabel} node` : `Connected node (${srcLabel}) has no detected schema fields yet.`}</Typography>
                        </Box>
                      )}
                    </Box>
                  );
                })() : (
                  <Box>
                    <TextField fullWidth size="small" autoComplete="off" type={field.type === 'number' ? 'number' : field.type === 'password' ? 'password' : 'text'} value={config[field.name] ?? field.default ?? ''} onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })} placeholder={field.placeholder} multiline={field.type === 'textarea' || field.type === 'json' || field.type === 'code'} rows={field.type === 'textarea' || field.type === 'json' ? 3 : field.type === 'code' ? 6 : 1} sx={{ ...inputSx, '& .MuiInputBase-input': field.type === 'code' || field.type === 'json' ? { fontFamily: 'monospace', fontSize: 12 } : {} }} />

                  </Box>
                )}
                {field.helpText && field.type !== 'boolean' && (
                  <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                    {field.helpText}
                  </Typography>
                )}
              </Box>
                );
              })}
            </>)}
          </Box>
        )}
      </Box>

      {/* Footer */}
      <Box sx={{ 
        display: 'flex', gap: 1.5, p: 2.5, 
        borderTop: '1px solid #3a3a5a', bgcolor: '#252540',
        flexShrink: 0,
      }}>
        <Button
          variant="contained"
          startIcon={<Save />}
          onClick={handleSave}
          sx={{ 
            px: 3, py: 1,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            fontWeight: 600,
            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
            '&:hover': { background: 'linear-gradient(135deg, #5558e8, #7c4fe0)' },
          }}
        >
          💾 Save
        </Button>
        <Button 
          variant="outlined" 
          onClick={onClose} 
          sx={{ 
            px: 3, py: 1,
            color: '#a0a0c0', borderColor: '#4a4a6a',
            '&:hover': { borderColor: '#6a6a8a', bgcolor: 'rgba(100, 100, 140, 0.1)' },
          }}
        >
          Cancel
        </Button>
      </Box>
      <FolderPickerDialog
        open={Boolean(folderPickerField)}
        initialPath={folderPickerField ? (config[folderPickerField] || '') : ''}
        onSelect={(selectedPath) => {
          if (folderPickerField) {
            setConfig({ ...config, [folderPickerField]: selectedPath });
          }
        }}
        onClose={() => setFolderPickerField(null)}
      />
    </Box>
  );
}

interface FlowVariable {
  name: string;
  type: 'string' | 'int' | 'float' | 'boolean' | 'date' | 'json' | 'array';
  defaultValue: string;
  currentValue?: string;
}

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user' | 'system';
  text: string;
  timestamp: Date;
  // Interactive elements
  interactiveType?: 'buttons' | 'dropdown' | 'date';
  options?: { label: string; value: string }[];
  outputVariable?: string;
}

interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  condition?: string;
  conditionType?: 'always' | 'if_true' | 'if_false' | 'equals' | 'not_equals' | 'greater' | 'less' | 'contains';
  conditionVariable?: string;
  conditionValue?: string;
}

const VECTOR_NODE_TYPES = new Set(['file-source', 'file-target', 'rdb-source', 'rdb-target', 'data-transform', 'vector-source', 'document-embedder', 'vectorvault-projector', 'vector-target', 'vectorvault-trainer', 'vectorvault-model-target']);

/**
 * The Vector Source feeding `nodeId` (side `input`, follows edges backwards) or the Vector Target it feeds
 * (side `output`, follows edges forwards). Stops at another projector, which changes the model space.
 */
function findLinkedVectorNode(nodeId: string, nodes: WorkflowNode[], edges: WorkflowEdge[], side: LinkedNodeSide): WorkflowNode | null {
  const isMatch = (n: WorkflowNode) => side === 'input' ? (n.type === 'vector-source' || n.type === 'document-embedder') : n.type === 'vector-target';
  const seen = new Set<string>([nodeId]);
  const queue = [nodeId];
  while (queue.length) {
    const current = queue.shift() as string;
    for (const edge of edges) {
      const [from, to] = side === 'input' ? [edge.target, edge.source] : [edge.source, edge.target];
      if (from !== current || seen.has(to)) continue;
      seen.add(to);
      const linked = nodes.find((n) => n.id === to);
      if (!linked || linked.type === 'vectorvault-projector') continue;
      if (isMatch(linked)) return linked;
      queue.push(linked.id);
    }
  }
  return null;
}

const VARIABLE_TYPES = [
  { value: 'string', label: 'String (Text)' },
  { value: 'int', label: 'Int (Integer)' },
  { value: 'float', label: 'Float (Decimal)' },
  { value: 'boolean', label: 'Boolean (Yes/No)' },
  { value: 'date', label: 'Date (Date)' },
  { value: 'json', label: 'JSON (Object)' },
  { value: 'array', label: 'Array (Array)' },
];

interface Template {
  id: number;
  state_type: string;
  template_type: string;
  name?: string;
  name_he?: string;
  display_name?: string;
  description?: string;
  config: any;
}

interface FlowData {
  id: number;
  flow_name: string;
  description?: string;
  is_main: boolean;
  states: any;
  edges: any;
  variables?: any;
}

export default function AdvancedWorkflowPage() {
  const [nodes, setNodes] = useState<WorkflowNode[]>([]);
  const [edges, setEdges] = useState<WorkflowEdge[]>([]);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [nodeHeights, setNodeHeights] = useState<Record<string, number>>({});
  const nodeCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const justDraggedConnectionRef = useRef(false);


  useEffect(() => {
    const measureAll = () => {
      setNodeHeights((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, el] of Object.entries(nodeCardRefs.current)) {
          if (el) {
            const h = el.offsetHeight;
            if (h > 0 && next[id] !== h) {
              next[id] = h;
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
    };
    measureAll();
    const raf = requestAnimationFrame(measureAll);
    return () => cancelAnimationFrame(raf);
  }, [nodes, expandedCardIds]);
  const [connectorFieldsCache, setConnectorFieldsCache] = useState<Record<string, string[]>>({});
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [connectingFrom, setConnectingFrom] = useState<string | null>(null);
  const [isDraggingConnection, setIsDraggingConnection] = useState(false);
  const [dragConnectionEnd, setDragConnectionEnd] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isDraggingConnection) return;
    const handleWindowMouseUp = () => {
      justDraggedConnectionRef.current = true;
      setTimeout(() => { justDraggedConnectionRef.current = false; }, 120);
      setConnectingFrom(null);
      setIsDraggingConnection(false);
      setDragConnectionEnd(null);
    };
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, [isDraggingConnection]);
  const [edgeConfigDialogOpen, setEdgeConfigDialogOpen] = useState(false);
  const [editingEdge, setEditingEdge] = useState<WorkflowEdge | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draggedType, setDraggedType] = useState<string | null>(null);
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [configNodeId, setConfigNodeId] = useState<string | null>(null);
  const [isDialogMaximized, setIsDialogMaximized] = useState(false);
  const [sidebarTab, setSidebarTab] = useState(0); // 0: Flows, 1: Components, 2: Templates, 3: Connectors, 4: Variables
  const [templates, setTemplates] = useState<Template[]>([]);
  const [flowVariables, setFlowVariables] = useState<FlowVariable[]>(() => {
    try { const s = localStorage.getItem('loadai_flow_vars_draft'); return s ? JSON.parse(s) : []; } catch { return []; }
  });
  const [newVariableName, setNewVariableName] = useState('');
  const [newVariableType, setNewVariableType] = useState<FlowVariable['type']>('string');
  const [newVariableDefault, setNewVariableDefault] = useState('');
  const [showAddVariableForm, setShowAddVariableForm] = useState(false);
  const [editingVarIndex, setEditingVarIndex] = useState<number | null>(null);
  const [editVarName, setEditVarName] = useState('');
  const [editVarType, setEditVarType] = useState<FlowVariable['type']>('string');
  const [editVarDefault, setEditVarDefault] = useState('');
  const [simChatMinimized, setSimChatMinimized] = useState(true);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [showAddVar, setShowAddVar] = useState(false);
  const [addVarName, setAddVarName] = useState('');
  const [addVarType, setAddVarType] = useState<FlowVariable['type']>('string');
  const [addVarDefault, setAddVarDefault] = useState('');
  const [variableScope, setVariableScope] = useState<'workflow' | 'global'>('workflow');
  const [varManagerOpen, setVarManagerOpen] = useState(false);
  const [globalVariables, setGlobalVariables] = useState<FlowVariable[]>([]);
  const [variableUsage, setVariableUsage] = useState<Record<string, Array<{ flow_id: number; flow_name: string; nodes: string[] }>>>({});
  const loadVariableUsage = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/variables/usage`);
      if (res.ok) {
        const data = await res.json();
        setVariableUsage(data.usage && typeof data.usage === 'object' ? data.usage : {});
      }
    } catch (e) { console.error('Failed to load variable usage:', e); }
  };
  const loadGlobalVariables = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/variables`);
      if (res.ok) {
        const data = await res.json();
        setGlobalVariables(Array.isArray(data.variables) ? data.variables : []);
      }
    } catch (e) { console.error('Failed to load global variables:', e); }
    loadVariableUsage();
  };
  useEffect(() => { loadGlobalVariables(); }, []);
  
  // Chat states
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const chatMessagesEndRef = useRef<HTMLDivElement>(null);
  
  // Flow execution states
  const [isRunning, setIsRunning] = useState(false);
  const [runningNodeId, setRunningNodeId] = useState<string | null>(null);
  const isRunningRef = useRef(false);
  const runTraceRef = useRef<any[]>([]);
  const chatMessagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => { chatMessagesRef.current = chatMessages; }, [chatMessages]);
  const lastNodeOutputRef = useRef<Record<string, any> | null>(null);
  const nodeOutputsRef = useRef<Record<string, any>>({});
  const [flows, setFlows] = useState<FlowData[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<FlowData | null>(null);
  const [newFlowName, setNewFlowName] = useState('');
  const [wfPropsOpen, setWfPropsOpen] = useState(false);
  const [wfPropsTab, setWfPropsTab] = useState<'logging' | 'general'>('logging');
  const [wfProperties, setWfProperties] = useState<{ logging: { storage_target: 'database' | 'file' | 'both' | 'none'; file_path: string; retention_days: number; override_mode: 'component' | 'override'; level: 'off' | 'error' | 'normal' | 'verbose' } }>({ logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } });
  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeIdCounter = useRef(0);

  // Fetch templates and flows on mount
  useEffect(() => {
    fetchTemplates();
    fetchFlows();
  }, []);

  // Handle ESC key to cancel connection
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && connectingFrom) {
        setConnectingFrom(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [connectingFrom]);

  const fetchTemplates = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/state-templates`);
      if (response.ok) {
        const data = await response.json();
        const templatesArray = Array.isArray(data) ? data : data.templates || [];
        setTemplates(templatesArray);
      }
    } catch (err) {
      console.error('Failed to fetch templates:', err);
    }
  };

  const fetchFlows = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows`);
      if (response.ok) {
        const data = await response.json();
        // API returns { flows: [...] }
        const flowsList = data.flows || data;
        setFlows(Array.isArray(flowsList) ? flowsList : []);
      }
    } catch (err) {
      console.error('Failed to fetch flows:', err);
    }
  };

  const loadFlow = (flow: FlowData) => {
    try {
      // Parse states/nodes
      const states = typeof flow.states === 'string' ? JSON.parse(flow.states) : flow.states || [];
      const edges = typeof flow.edges === 'string' ? JSON.parse(flow.edges) : flow.edges || [];
      const variables = typeof flow.variables === 'string' ? JSON.parse(flow.variables) : flow.variables || [];
      
      // Convert to WorkflowNode format
      const loadedNodes: WorkflowNode[] = states.map((state: any, index: number) => ({
        id: state.id || `node-${index}`,
        type: state.type || state.data?.nodeType || 'unknown',
        x: state.position?.x || 100 + index * 50,
        y: state.position?.y || 100 + index * 50,
        config: state.data?.config || state.data || {},
      }));
      
      setNodes(loadedNodes);
      // Load edges
      const loadedEdges: WorkflowEdge[] = edges.map((edge: any, index: number) => ({
        id: edge.id || `edge-${index}`,
        source: edge.source || edge.sourceHandle || '',
        target: edge.target || edge.targetHandle || '',
        label: edge.label || '',
      }));
      setEdges(loadedEdges);
      setConnectingFrom(null);
      // Ensure variables have the correct structure with type field
      const normalizedVariables = variables.map((v: any) => ({
        name: v.name || '',
        type: v.type || 'string',
        defaultValue: v.defaultValue || '',
        currentValue: v.currentValue || v.defaultValue || '',
      }));
      let finalVars = normalizedVariables;
      if (finalVars.length === 0) {
        try { const c = localStorage.getItem(`loadai_flow_vars_${flow.id}`); if (c) finalVars = JSON.parse(c); } catch {}
      }
      setFlowVariables(finalVars);
      setSelectedFlow(flow);
    const p = (flow as any).properties || {};
    setWfProperties({ logging: { storage_target: p.logging?.storage_target || 'database', file_path: p.logging?.file_path || 'logs/workflow_executions.jsonl', retention_days: p.logging?.retention_days ?? 30, override_mode: p.logging?.override_mode || 'component', level: p.logging?.level || 'normal' } });
      
      // Update node counter
      const maxId = loadedNodes.reduce((max, node) => {
        const num = parseInt(node.id.replace('node-', '')) || 0;
        return Math.max(max, num);
      }, 0);
      nodeIdCounter.current = maxId + 1;
    } catch (err) {
      console.error('Failed to load flow:', err);
    }
  };

  const arrangeFlow = () => {
    if (nodes.length === 0) return;

    const outgoing = new Map<string, string[]>();
    const incoming = new Map<string, string[]>();
    nodes.forEach((n) => {
      outgoing.set(n.id, []);
      incoming.set(n.id, []);
    });
    edges.forEach((e) => {
      if (outgoing.has(e.source) && incoming.has(e.target)) {
        outgoing.get(e.source)!.push(e.target);
        incoming.get(e.target)!.push(e.source);
      }
    });

    // Compute longest-path column depth (left-to-right stage)
    const depth = new Map<string, number>();
    const roots = nodes.filter((n) => (incoming.get(n.id) || []).length === 0);
    const queue: string[] = (roots.length > 0 ? roots : [nodes[0]]).map((n) => n.id);
    queue.forEach((id) => depth.set(id, 0));

    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const curDepth = depth.get(cur) ?? 0;
      for (const nxt of outgoing.get(cur) || []) {
        const nextDepth = curDepth + 1;
        if (!depth.has(nxt) || (depth.get(nxt)! < nextDepth && nextDepth <= nodes.length)) {
          depth.set(nxt, nextDepth);
          queue.push(nxt);
        }
      }
    }

    // Any disconnected nodes get placed cleanly in column 0 below connected graph
    const maxAssignedCol = Array.from(depth.values()).reduce((m, v) => Math.max(m, v), 0);
    nodes.forEach((n) => {
      if (!depth.has(n.id)) depth.set(n.id, 0);
    });

    // Group nodes by column and sort by parent Y (or existing Y) so parallel branches stack cleanly one under the other
    const columns = new Map<number, WorkflowNode[]>();
    nodes.forEach((n) => {
      const col = depth.get(n.id) ?? 0;
      if (!columns.has(col)) columns.set(col, []);
      columns.get(col)!.push(n);
    });

    const newY = new Map<string, number>();
    const START_X = 80;
    const COL_GAP = 340;
    const BASE_Y = 140;
    const ROW_GAP = 155;

    const sortedCols = Array.from(columns.keys()).sort((a, b) => a - b);
    for (const col of sortedCols) {
      const colNodes = columns.get(col)!;
      colNodes.sort((a, b) => {
        const aParents = (incoming.get(a.id) || []).map((pid) => newY.get(pid)).filter((v): v is number => v !== undefined);
        const bParents = (incoming.get(b.id) || []).map((pid) => newY.get(pid)).filter((v): v is number => v !== undefined);
        const aKey = aParents.length > 0 ? aParents.reduce((s, v) => s + v, 0) / aParents.length : a.y;
        const bKey = bParents.length > 0 ? bParents.reduce((s, v) => s + v, 0) / bParents.length : b.y;
        return aKey - bKey;
      });

      colNodes.forEach((n, rowIdx) => {
        newY.set(n.id, BASE_Y + rowIdx * ROW_GAP);
      });
    }

    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        x: START_X + (depth.get(n.id) ?? 0) * COL_GAP,
        y: newY.get(n.id) ?? n.y,
      }))
    );
  };

  const saveCurrentFlow = async () => {
    if (!selectedFlow && !newFlowName.trim()) {
      showToast('Please enter a flow name');
      return;
    }
    
    const flowData = {
      flow_name: selectedFlow?.flow_name || newFlowName.trim(),
      description: selectedFlow?.description || '',
      is_main: selectedFlow?.is_main || false,
      states: JSON.stringify(nodes.map(node => ({
        id: node.id,
        type: node.type,
        position: { x: node.x, y: node.y },
        data: { nodeType: node.type, config: node.config },
      }))),
      edges: JSON.stringify(edges),
      variables: JSON.stringify(flowVariables),
      properties: wfProperties,
    };
    
    try {
      const url = selectedFlow 
        ? `${API_BASE_URL}/state-flows/${selectedFlow.id}`
        : `${API_BASE_URL}/state-flows`;
      const method = selectedFlow ? 'PUT' : 'POST';
      
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(flowData),
      });
      
      if (response.ok) {
        showToast('Flow saved successfully!');
        fetchFlows();
        setNewFlowName('');
      } else {
        showToast('Error saving the flow');
      }
    } catch (err) {
      console.error('Failed to save flow:', err);
      showToast('Error saving the flow');
    }
  };

  const deleteFlow = async (flow: FlowData, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!await confirmDialog(`Delete flow "${flow.flow_name}"?`)) return;
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows/${flow.id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        if (selectedFlow?.id === flow.id) {
          setSelectedFlow(null);
          setNodes([]);
          setEdges([]);
          setFlowVariables([]);
          setNewFlowName('');
        }
        fetchFlows();
      } else {
        showToast('Failed to delete flow');
      }
    } catch (err) {
      console.error('Failed to delete flow:', err);
      showToast('Failed to delete flow');
    }
  };

  const createNewFlow = () => {
    setNodes([]);
    setEdges([]);
    setFlowVariables([]);
    setSelectedFlow(null);
    setNewFlowName('');
    setConnectingFrom(null);
  };

  const startConnection = (nodeId: string, e?: React.MouseEvent) => {
    if (connectingFrom === null) {
      setConnectingFrom(nodeId);
      if (e) {
        setIsDraggingConnection(true);
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
          setDragConnectionEnd({
            x: e.clientX - rect.left + (canvasRef.current?.scrollLeft || 0),
            y: e.clientY - rect.top + (canvasRef.current?.scrollTop || 0),
          });
        }
      }
    } else if (connectingFrom !== nodeId) {
      // Create edge from connectingFrom to nodeId
      const newEdge: WorkflowEdge = {
        id: `edge-${Date.now()}`,
        source: connectingFrom,
        target: nodeId,
        conditionType: 'always',
      };
      setEdges(prev => [...prev, newEdge]);
      setConnectingFrom(null);
      setIsDraggingConnection(false);
      setDragConnectionEnd(null);
    } else {
      // Clicked same node, cancel connection
      setConnectingFrom(null);
      setIsDraggingConnection(false);
      setDragConnectionEnd(null);
    }
  };

  const handleConnectionDrag = (e: React.MouseEvent) => {
    if (isDraggingConnection && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      setDragConnectionEnd({
        x: e.clientX - rect.left + canvasRef.current.scrollLeft,
        y: e.clientY - rect.top + canvasRef.current.scrollTop,
      });
    }
  };

  const endConnectionDrag = (targetNodeId?: string) => {
    justDraggedConnectionRef.current = true;
    setTimeout(() => { justDraggedConnectionRef.current = false; }, 120);
    if (connectingFrom && targetNodeId && connectingFrom !== targetNodeId) {
      setEdges(prev => {
        if (prev.some(e => e.source === connectingFrom && e.target === targetNodeId)) return prev;
        return [...prev, {
          id: `edge-${Date.now()}`,
          source: connectingFrom,
          target: targetNodeId,
          conditionType: 'always',
        }];
      });
    }
    setConnectingFrom(null);
    setIsDraggingConnection(false);
    setDragConnectionEnd(null);
  };

  const selectEdge = (edgeId: string) => {
    setSelectedEdge(edgeId);
    setSelectedNode(null);
  };

  const openEdgeConfig = (edgeId: string) => {
    const edge = edges.find(e => e.id === edgeId);
    if (edge) {
      setEditingEdge({ ...edge });
      setEdgeConfigDialogOpen(true);
    }
  };

  const saveEdgeConfig = () => {
    if (editingEdge) {
      setEdges(prev => prev.map(e => e.id === editingEdge.id ? editingEdge : e));
      setEdgeConfigDialogOpen(false);
      setEditingEdge(null);
    }
  };

  const deleteEdge = (edgeId: string) => {
    setEdges(prev => prev.filter(e => e.id !== edgeId));
    if (selectedEdge === edgeId) setSelectedEdge(null);
  };

  const persistVariables = async (updated: FlowVariable[]) => {
    setFlowVariables(updated);
    const storageKey = selectedFlow ? `loadai_flow_vars_${selectedFlow.id}` : 'loadai_flow_vars_draft';
    try { localStorage.setItem(storageKey, JSON.stringify(updated)); } catch {}
    if (selectedFlow?.id) {
      try {
        await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ variables: JSON.stringify(updated) }),
        });
      } catch (err) {
        console.error('Failed to auto-save flow variables:', err);
      }
    }
  };

  const addVariable = () => {
    if (newVariableName.trim()) {
      const updated = [...flowVariables, {
        name: newVariableName.trim(),
        type: newVariableType,
        defaultValue: newVariableDefault,
        currentValue: newVariableDefault
      }];
      persistVariables(updated);
      setNewVariableName('');
      setNewVariableType('string');
      setNewVariableDefault('');
    }
  };

  const startEditVariable = (index: number) => {
    const v = flowVariables[index];
    if (!v) return;
    setEditingVarIndex(index);
    setEditVarName(v.name);
    setEditVarType(v.type || 'string');
    setEditVarDefault(v.defaultValue ?? v.currentValue ?? '');
  };

  const saveEditVariable = () => {
    if (editingVarIndex === null || !editVarName.trim()) return;
    const updated = flowVariables.map((v, i) =>
      i === editingVarIndex
        ? { ...v, name: editVarName.trim(), type: editVarType, defaultValue: editVarDefault, currentValue: editVarDefault }
        : v
    );
    persistVariables(updated);
    setEditingVarIndex(null);
  };

  const deleteVariable = (index: number) => {
    if (editingVarIndex === index) setEditingVarIndex(null);
    persistVariables(flowVariables.filter((_, i) => i !== index));
  };

  // Auto scroll chat to bottom
  useEffect(() => {
    chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleChatSubmit = () => {
    if (!chatInput.trim()) return;
    
    const userMessage: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: 'user',
      text: chatInput,
      timestamp: new Date(),
    };
    setChatMessages(prev => [...prev, userMessage]);
    setChatInput('');
    
    // Simulate bot response
    setTimeout(() => {
      const botResponse: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'bot',
        text: `Received: "${userMessage.text}"\n\nThis is a chat simulator for testing the flow. When a flow is run, messages will pass through the components you defined.`,
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, botResponse]);
    }, 500);
  };

  const executeTemplateNode = async (node: WorkflowNode) => {
    const templateName = node.config?.template_name || 'Template';
    const templateId = node.config?.template_id;
    
    try {
      // Fetch full template data from backend
      let templateConfig = node.config?.template_config;
      
      if (!templateConfig && templateId) {
        const response = await fetch(`${API_BASE_URL}/state-templates/${templateId}`);
        if (response.ok) {
          const templateData = await response.json();
          templateConfig = templateData.config;
        }
      }
      
      // Get full template info including type
      let templateType = node.config?.template_type || 'api_based';
      
      if (!templateConfig) {
        // Try to find template by name in the templates list
        const templatesResponse = await fetch(`${API_BASE_URL}/state-templates`);
        if (templatesResponse.ok) {
          const data = await templatesResponse.json();
          const templatesList = data.templates || data;
          const foundTemplate = templatesList.find((t: any) => 
            t.name === templateName || t.display_name === templateName || t.id === templateId
          );
          if (foundTemplate) {
            templateConfig = foundTemplate.config;
            templateType = foundTemplate.template_type || foundTemplate.type || templateType;
          }
        }
      }
      
      if (!templateConfig) {
        const errorMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'system',
          text: `⚠️ ${templateName}: Template configuration not found`,
          timestamp: new Date(),
        };
        setChatMessages(prev => [...prev, errorMsg]);
        return;
      }
      
      let displayText = '';
      
      // Handle different template types
      if (templateType === 'value_based') {
        // Value-based template: show options to user
        const prompt = templateConfig.prompt || 'Please select an option:';
        const options = templateConfig.options || [];
        const displayType = templateConfig.display_type || 'buttons';
        // Use node config output_variable (set in workflow), fallback to template config
        const outputVariable = node.config.output_variable || templateConfig.output_variable || 'selected_value';
        
        displayText = `📋 ${templateName}\n\n${prompt}`;
        
        // Create interactive message with options
        const interactiveMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'bot',
          text: displayText,
          timestamp: new Date(),
          interactiveType: displayType as 'buttons' | 'dropdown' | 'date',
          options: options,
          outputVariable: outputVariable,
        };
        
        setChatMessages(prev => [...prev, interactiveMsg]);
        
        // Ensure output variable exists
        setFlowVariables(prev => {
          const existing = prev.find(v => v.name === outputVariable);
          if (!existing) {
            return [...prev, { name: outputVariable, type: 'string', defaultValue: '', currentValue: '' }];
          }
          return prev;
        });
        
        // Return early since we already added the message
        return;
        
      } else if (templateType === 'function_based') {
        // Function-based template: execute JS code
        const jsCode = templateConfig.js_code || '';
        
        if (!jsCode) {
          displayText = `⚠️ ${templateName}: No JavaScript code defined`;
        } else {
          try {
            // Create context with flow variables
            const context = {
              variables: flowVariables.reduce((acc, v) => {
                acc[v.name] = v.currentValue;
                return acc;
              }, {} as Record<string, any>),
              user_input: chatInput,
              api_results: {},
            };
            
            // Execute the function (safely)
            const fn = new Function('context', jsCode);
            const result = fn(context);
            
            displayText = `📋 ${templateName}\n\n${result || '(No result returned)'}`;
            
            // Store result in output variable if defined
            if (templateConfig.output_variable) {
              setFlowVariables(prev => {
                const existing = prev.find(v => v.name === templateConfig.output_variable);
                if (existing) {
                  return prev.map(v => 
                    v.name === templateConfig.output_variable ? { ...v, currentValue: String(result) } : v
                  );
                }
                return [...prev, { name: templateConfig.output_variable, type: 'string', defaultValue: '', currentValue: String(result) }];
              });
            }
          } catch (err: any) {
            displayText = `âŒ Error running the code: ${err.message}`;
          }
        }
        
      } else {
        // API-based template (default)
        if (!templateConfig.api_key) {
          const errorMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sender: 'system',
            text: `⚠️ ${templateName}: API not found in the Template settings (Type: api_based)`,
            timestamp: new Date(),
          };
          setChatMessages(prev => [...prev, errorMsg]);
          return;
        }
        
        // Get the API endpoint
        const apisResponse = await fetch(`${API_BASE_URL}/custom-apis`);
        const apisData = await apisResponse.json();
        const apis = apisData.apis || apisData;
        const selectedApi = apis.find((a: any) => a.api_key === templateConfig.api_key);
        
        if (!selectedApi) {
          const errorMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sender: 'system',
            text: `âŒ API not found: ${templateConfig.api_key}`,
            timestamp: new Date(),
          };
          setChatMessages(prev => [...prev, errorMsg]);
          return;
        }
        
        // Execute the API
        const apiMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'bot',
          text: `🔄 Calling API: ${selectedApi.display_name || selectedApi.endpoint}...`,
          timestamp: new Date(),
        };
        setChatMessages(prev => [...prev, apiMsg]);
        
        const apiResponse = await fetch(`${API_BASE_URL}${selectedApi.endpoint}`, {
          method: selectedApi.method || 'GET',
        });
        
        if (!apiResponse.ok) {
          throw new Error(`API Error: ${apiResponse.status}`);
        }
        
        const apiData = await apiResponse.json();
        
        // Store in ApiResult
        setFlowVariables(prev => prev.map(v => 
          v.name === 'ApiResult' ? { ...v, currentValue: JSON.stringify(apiData, null, 2) } : v
        ));
        
        // Render using display_template if available
        const displayTemplate = templateConfig.display_template;
        
        if (displayTemplate) {
          // Simple Handlebars-like template rendering
          displayText = renderTemplate(displayTemplate, apiData);
        } else {
          // Fallback: display raw data
          const items = apiData.listings || apiData.clients || (Array.isArray(apiData) ? apiData : [apiData]);
          displayText = `📋 ${templateName} - ${items.length} items:\n\n`;
          
          items.slice(0, 10).forEach((item: any, index: number) => {
            displayText += `${index + 1}. `;
            if (item.title) displayText += `${item.title}`;
            else if (item.name || item.full_name) displayText += `${item.name || item.full_name}`;
            if (item.city) displayText += ` | ${item.city}`;
            if (item.price) displayText += ` | ₪${item.price.toLocaleString()}`;
            if (item.phone) displayText += ` | ${item.phone}`;
            displayText += '\n';
          });
          
          if (items.length > 10) {
            displayText += `\n... and more ${items.length - 10} items`;
          }
        }
      }
      
      const resultMsg: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'bot',
        text: displayText,
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, resultMsg]);
      
    } catch (error) {
      const errorMsg: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: `âŒ Template run error: ${error}`,
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, errorMsg]);
    }
  };

  // Simple Handlebars-like template renderer
  const renderTemplate = (template: string, data: any): string => {
    let result = template;
    
    // Handle {{#each items}}...{{/each}}
    const eachRegex = /\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/g;
    result = result.replace(eachRegex, (match, arrayName, itemTemplate) => {
      const items = data[arrayName];
      if (!Array.isArray(items)) return '';
      
      return items.slice(0, 15).map((item: any) => {
        let itemResult = itemTemplate;
        // Replace {{field}} with item.field
        itemResult = itemResult.replace(/\{\{(\w+)\}\}/g, (m: string, field: string) => {
          const value = item[field];
          if (value === undefined || value === null) return '';
          if (typeof value === 'number') return value.toLocaleString();
          return String(value);
        });
        return itemResult;
      }).join('');
    });
    
    // Handle simple {{field}} replacements
    result = result.replace(/\{\{(\w+)\.length\}\}/g, (match, arrayName) => {
      const arr = data[arrayName];
      return Array.isArray(arr) ? String(arr.length) : '0';
    });
    
    result = result.replace(/\{\{(\w+)\}\}/g, (match, field) => {
      const value = data[field];
      if (value === undefined || value === null) return '';
      if (typeof value === 'number') return value.toLocaleString();
      return String(value);
    });
    
    return result;
  };

  const executeVectorNode = async (node: WorkflowNode, componentName: string) => {
    const addChatMessage = (sender: ChatMessage['sender'], text: string) => {
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender,
        text,
        timestamp: new Date(),
      }]);
    };
    const abortRun = (error: string) => {
      addChatMessage('system', `âŒ Error running ${componentName}: ${error}`);
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeId(null);
    };

    // The projector inherits the embedding models set on the Vector Source / Target wired to it
    const config =
      node.type === 'vectorvault-projector'
        ? {
            ...node.config,
            inherited_source_model_id: findLinkedVectorNode(node.id, nodes, edges, 'input')?.config.embedding_model_id || '',
            inherited_target_model_id: findLinkedVectorNode(node.id, nodes, edges, 'output')?.config.embedding_model_id || '',
          }
        : node.config || {};
    const controller = new AbortController();
    const timeoutMs = node.type === 'vectorvault-trainer' ? 300000 : 25000;
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${API_BASE_URL}/workflow-components/${node.type}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          component_type: node.type,
          inputs: {
            ...(lastNodeOutputRef.current || {}),
            ...(node.type === 'merge' ? Object.fromEntries(
              Object.entries(config).filter(([k, v]) => /^source[0-9]+$/.test(k) && typeof v === 'string')
                .map(([k, v]) => { const m = /^\{\{([^.}]+)\.output\}\}$/.exec(String(v)); return [k, m ? (nodeOutputsRef.current[m[1]] ?? null) : v]; })
            ) : {}),
            _flow_variables: Object.fromEntries(flowVariables.map(v => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])) },
          config,
        }),
      });
      if (!response.ok) {
        abortRun(`HTTP ${response.status}: ${response.statusText}`);
        return;
      }
      const result = await response.json();
      const isVerbose = String(node.config?.log_level || 'normal').toLowerCase() === 'verbose';
      const rawLogs: string[] = Array.isArray(result.logs) ? result.logs : [];
      const logs: string[] = isVerbose
        ? [
            `[DEBUG] Node type: ${node.type} | Log level: verbose`,
            `[DEBUG] Config: ${JSON.stringify(config)}`,
            ...rawLogs,
          ]
        : rawLogs.filter((l) => !String(l).startsWith('[DEBUG]'));
      if (!result.success) {
        if (logs.length) addChatMessage('bot', logs.join('\n'));
        abortRun(result.error || 'Unknown error');
        return;
      }

      lastNodeOutputRef.current = Array.isArray(result.data) ? { records: result.data, items: result.data } : (result.data || {});
      nodeOutputsRef.current[node.id] = result.data || {};
      const lines = [...logs];
      const metrics = result.data?.metrics;
      if (metrics && typeof metrics.cosine_fidelity === 'number') {
        const recall = typeof metrics.recall_at_10 === 'number' ? metrics.recall_at_10.toFixed(4) : '—';
        lines.push(`📊 Cosine Fidelity ${metrics.cosine_fidelity.toFixed(4)} | Recall@10 ${recall}`);
      }
      addChatMessage('bot', `✅ ${componentName}${lines.length ? `\n${lines.join('\n')}` : ''}`);
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        abortRun(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
      } else {
        abortRun(String(error));
      }
    } finally {
      window.clearTimeout(timer);
    }
  };

  const executeApiRequestNode = async (node: WorkflowNode) => {
    const config = node.config || {};
    const isInternal = config.api_mode === 'Internal API';
    
    if (isInternal && config.internal_api_key) {
      // Execute internal API
      try {
        // Get the actual endpoint from the API registry
        let endpoint = config.internal_api_endpoint;
        
        // If endpoint not stored, try to fetch it
        if (!endpoint) {
          const apisResponse = await fetch(`${API_BASE_URL}/custom-apis`);
          const apisData = await apisResponse.json();
          const apis = apisData.apis || apisData;
          const selectedApi = apis.find((a: any) => a.api_key === config.internal_api_key);
          endpoint = selectedApi?.endpoint;
        }
        
        if (!endpoint) {
          throw new Error(`Endpoint not found for API: ${config.internal_api_key}`);
        }
        
        const method = config.internal_api_method || 'GET';
        
        const response = await fetch(`${API_BASE_URL}${endpoint}`, { method });
        
        if (response.ok) {
          const data = await response.json();
          
          // Store result in ApiResult variable
          setFlowVariables(prev => prev.map(v => 
            v.name === 'ApiResult' ? { ...v, currentValue: JSON.stringify(data, null, 2) } : v
          ));
          
          // Add success message
          const successMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sender: 'bot',
            text: `✅ API returned successfully!\n📊 ${Array.isArray(data) ? data.length : Object.keys(data).length} items`,
            timestamp: new Date(),
          };
          setChatMessages(prev => [...prev, successMsg]);
          
          // Apply output mappings if configured
          if (config.output_mappings && config.output_mappings.length > 0) {
            config.output_mappings.forEach((mapping: { field: string; variable: string }) => {
              if (mapping.field && mapping.variable) {
                // Extract field value from response
                let value = data;
                const fieldParts = mapping.field.replace('[]', '[0]').split('.');
                for (const part of fieldParts) {
                  if (value && typeof value === 'object') {
                    const match = part.match(/(\w+)\[(\d+)\]/);
                    if (match) {
                      value = value[match[1]]?.[parseInt(match[2])];
                    } else {
                      value = value[part];
                    }
                  }
                }
                
                // Update variable
                setFlowVariables(prev => prev.map(v => 
                  v.name === mapping.variable ? { ...v, currentValue: String(value) } : v
                ));
              }
            });
          }
        } else {
          const errorMsg: ChatMessage = {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            sender: 'system',
            text: `âŒ API error: ${response.status} ${response.statusText}`,
            timestamp: new Date(),
          };
          setChatMessages(prev => [...prev, errorMsg]);
        }
      } catch (error) {
        const errorMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'system',
          text: `âŒ Communication error: ${error}`,
          timestamp: new Date(),
        };
        setChatMessages(prev => [...prev, errorMsg]);
      }
    } else if (!isInternal && config.url) {
      // Execute external API
      try {
        const method = config.method || 'GET';
        let headers: Record<string, string> = { 'Content-Type': 'application/json' };
        
        // Parse custom headers
        try {
          if (config.headers) {
            headers = { ...headers, ...JSON.parse(config.headers) };
          }
        } catch (e) {
          console.warn('Invalid headers JSON, using defaults');
        }
        
        // Add authentication
        if (config.auth_type === 'Bearer Token' && config.auth_token) {
          headers[config.auth_header || 'Authorization'] = `Bearer ${config.auth_token}`;
        } else if (config.auth_type === 'API Key' && config.auth_token) {
          headers[config.auth_header || 'X-API-Key'] = config.auth_token;
        } else if (config.auth_type === 'Basic Auth' && config.auth_token) {
          headers['Authorization'] = `Basic ${btoa(config.auth_token)}`;
        }
        
        const body = config.body && ['POST', 'PUT', 'PATCH'].includes(method) ? config.body : undefined;
        const response = await fetch(config.url, { method, headers, body });
        
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json();
        
        // Store in ExternalApiResult or custom variable AND pass records to downstream nodes
        const outputVarName = config.external_output_variable || 'ExternalApiResult';
        const normalizedRecords = Array.isArray(data)
          ? data.map((r: any) => (r && typeof r === 'object' ? r : { value: r }))
          : (data && typeof data === 'object'
              ? (Array.isArray(data.records) ? data.records
                : Array.isArray(data.rows) ? data.rows
                : Array.isArray(data.items) ? data.items
                : Array.isArray(data.results) ? data.results
                : Array.isArray(data.data) ? data.data
                : [data])
              : (data != null ? [{ value: data }] : []));
        lastNodeOutputRef.current = {
          records: normalizedRecords,
          records_read: normalizedRecords.length,
          data,
          [outputVarName]: data,
          sample: normalizedRecords.slice(0, 3),
        };
        setFlowVariables(prev => {
          // Add variable if doesn't exist
          const exists = prev.some(v => v.name === outputVarName);
          if (!exists) {
            return [...prev, { name: outputVarName, type: 'json', defaultValue: '', currentValue: JSON.stringify(data, null, 2) }];
          }
          return prev.map(v => 
            v.name === outputVarName ? { ...v, currentValue: JSON.stringify(data, null, 2) } : v
          );
        });
        
        // Apply external output mappings if configured
        if (config.external_output_mappings && config.external_output_mappings.length > 0) {
          config.external_output_mappings.forEach((mapping: { field: string; variable: string }) => {
            if (mapping.field && mapping.variable) {
              // Extract field value from response using path like "[].name" or "data.items[].id"
              let value: any = data;
              let fieldPath = mapping.field;
              
              // Handle array access - replace [] with [0] for first item
              fieldPath = fieldPath.replace(/\[\]/g, '[0]');
              
              // Handle leading [0] for root arrays
              if (fieldPath.startsWith('[')) {
                const indexMatch = fieldPath.match(/^\[(\d+)\]/);
                if (indexMatch && Array.isArray(value)) {
                  value = value[parseInt(indexMatch[1])];
                  fieldPath = fieldPath.replace(/^\[\d+\]\.?/, '');
                }
              }
              
              // Now parse remaining path
              if (fieldPath && value) {
                const parts = fieldPath.split('.');
                for (const part of parts) {
                  if (value == null) break;
                  
                  // Check for array notation like "items[0]"
                  const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
                  if (arrayMatch) {
                    value = value[arrayMatch[1]]?.[parseInt(arrayMatch[2])];
                  } else if (part) {
                    value = value[part];
                  }
                }
              }
              
              // Update variable
              const finalValue = value == null ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
              setFlowVariables(prev => prev.map(v => 
                v.name === mapping.variable ? { ...v, currentValue: finalValue } : v
              ));
            }
          });
        }
        
        const successMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'bot',
          text: `✅ External API succeeded!\n📊 ${Array.isArray(data) ? data.length + ' items' : Object.keys(data).length + ' fields'}`,
          timestamp: new Date(),
        };
        setChatMessages(prev => [...prev, successMsg]);
      } catch (error: any) {
        console.error('External API error:', error);
        const errorMsg: ChatMessage = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'system',
          text: `âŒ Error in External API: ${error.message || error}`,
          timestamp: new Date(),
        };
        setChatMessages(prev => [...prev, errorMsg]);
      }
    }
  };

  const clearChat = () => {
    setChatMessages([]);
  };

  // Template type icons
  const getTemplateIcon = (type: string) => {
    switch (type) {
      case 'api_based': return 'ðŸŒ';
      case 'value_based': return '📊';
      case 'function_based': return '⚡';
      default: return '📋';
    }
  };

  // Get all components from registry
  const allComponents = Object.values(componentRegistry);

  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>(() => {
    const defaults = Object.fromEntries(categories.map(c => [c.id, true]));
    try {
      const saved = localStorage.getItem('loadai_collapsed_categories');
      return saved ? { ...defaults, ...JSON.parse(saved) } : defaults;
    } catch {
      return defaults;
    }
  });
  const saveCollapsed = (next: Record<string, boolean>) => {
    try { localStorage.setItem('loadai_collapsed_categories', JSON.stringify(next)); } catch {}
    return next;
  };
  const toggleCategory = (catId: string) => {
    setCollapsedCategories(prev => saveCollapsed({ ...prev, [catId]: !prev[catId] }));
  };

  // Group components by category
  // The vector nodes live in the dedicated "Connectors" sidebar tab, not in the components list
  const componentCategories = categories.filter(cat => cat.id !== 'vector').map(cat => ({
    id: cat.id,
    title: `${cat.icon} ${cat.label}`,
    items: allComponents.filter(c => c.category === cat.id),
  })).filter(cat => cat.items.length > 0);

  const handleDragStart = (e: React.DragEvent, type: string) => {
    e.dataTransfer.effectAllowed = 'copy';
    setDraggedType(type);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!canvasRef.current) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left + canvasRef.current.scrollLeft - 130;
    const y = e.clientY - rect.top + canvasRef.current.scrollTop - 50;

    // Check if dropping a flow (reusable workflow)
    const flowData = e.dataTransfer.getData('flow');
    if (flowData) {
      try {
        const flow = JSON.parse(flowData);
        const newNode: WorkflowNode = {
          id: `node-${nodeIdCounter.current++}`,
          type: 'reusable-workflow',
          x: Math.max(20, x),
          y: Math.max(20, y),
          config: {
            flow_id: flow.id,
            flow_name: flow.flow_name,
            is_main: flow.is_main,
          },
        };
        setNodes(prev => [...prev, newNode]);
        setSelectedNode(newNode.id);
        setDraggedType(null);
        return;
      } catch (err) {
        console.error('Failed to parse flow data:', err);
      }
    }

    // Check if dropping a template
    const templateData = e.dataTransfer.getData('template');
    if (templateData) {
      try {
        const template = JSON.parse(templateData);
        const newNode: WorkflowNode = {
          id: `node-${nodeIdCounter.current++}`,
          type: 'template',
          x: Math.max(20, x),
          y: Math.max(20, y),
          config: {
            template_id: template.id,
            template_name: template.displayName || template.name || template.name_he || template.display_name || template.state_type,
            template_type: template.template_type,
            template_config: template.config, // Store full config for execution
            ...template.config,
          },
        };
        setNodes(prev => [...prev, newNode]);
        setSelectedNode(newNode.id);
        setDraggedType(null);
        return;
      } catch (err) {
        console.error('Failed to parse template data:', err);
      }
    }

    // Regular component drop
    if (!draggedType) return;

    const newNode: WorkflowNode = {
      id: `node-${nodeIdCounter.current++}`,
      type: draggedType,
      x: Math.max(20, x),
      y: Math.max(20, y),
      config: {},
    };

    setNodes(prev => [...prev, newNode]);
    setSelectedNode(newNode.id);
    setDraggedType(null);
  };

  const handleNodeDrag = useCallback((nodeId: string, e: React.MouseEvent) => {
    if (!canvasRef.current) return;
    e.preventDefault();
    
    const startX = e.clientX;
    const startY = e.clientY;
    const node = nodes.find(n => n.id === nodeId);
    if (!node) return;
    
    const startNodeX = node.x;
    const startNodeY = node.y;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;
      
      setNodes(prev => prev.map(n => 
        n.id === nodeId 
          ? { ...n, x: Math.max(0, startNodeX + deltaX), y: Math.max(0, startNodeY + deltaY) }
          : n
      ));
    };

    const onMouseUp = () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [nodes]);

  const deleteNode = (nodeId: string) => {
    setNodes(prev => prev.filter(n => n.id !== nodeId));
    setEdges(prev => prev.filter(e => e.source !== nodeId && e.target !== nodeId));
    if (selectedNode === nodeId) setSelectedNode(null);
    if (connectingFrom === nodeId) setConnectingFrom(null);
  };

  const clearCanvas = async () => {
    if (await confirmDialog('Delete all components?')) {
      setNodes([]);
      setEdges([]);
      setConnectingFrom(null);
      setSelectedNode(null);
    }
  };

  const closeCurrentFlow = async () => {
    if (nodes.length > 0 || edges.length > 0) {
      if (!await confirmDialog('Close the flow? Unsaved changes will be lost.')) {
        return;
      }
    }
    setNodes([]);
    setEdges([]);
    setFlowVariables([]);
    setSelectedFlow(null);
    setNewFlowName('');
    setConnectingFrom(null);
    setSelectedNode(null);
    setSelectedEdge(null);
    setChatMessages([]);
  };

  const runFlow = async () => {
    if (nodes.length === 0) {
      showToast('There are no components in the flow to run');
      return;
    }
    
    if (isRunning) {
      // Stop running
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeId(null);
      const stopMessage: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: '⏹️ Run stopped.',
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, stopMessage]);
      return;
    }
    
    // Switch to variables tab to see chat
    setSidebarTab(4);
    isRunningRef.current = true;
    runTraceRef.current = [];
    lastNodeOutputRef.current = null;
    nodeOutputsRef.current = {};
    setIsRunning(true);
    
    // Add system message to chat
    const systemMessage: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: 'system',
      text: `🚀 Running flow "${selectedFlow?.flow_name || newFlowName || 'Unnamed'}"...\n\nFound ${nodes.length} components and ${edges.length} connections.`,
      timestamp: new Date(),
    };
    setChatMessages(prev => [...prev, systemMessage]);
    
    // Enforce Manual Trigger as the sole execution entry point
    const manualTrigger = nodes.find(n => n.type === 'trigger-manual');
    if (!manualTrigger) {
      isRunningRef.current = false;
      setIsRunning(false);
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: '\u26a0\ufe0f Cannot execute workflow: Add a Start node and connect it to the start of your flow.',
        timestamp: new Date(),
      }]);
      return;
    }
    if (!edges.some(e => e.source === manualTrigger.id)) {
      isRunningRef.current = false;
      setIsRunning(false);
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: '\u26a0\ufe0f Cannot execute workflow: Connect the Start node to your first step.',
        timestamp: new Date(),
      }]);
      return;
    }

    // Ask every component in the flow whether it is valid before running
    const invalidComponents = nodes
      .filter((n) => !isComponentValid(n))
      .map((n) => {
        const v = getComponentValidation(n);
        const label = String(n.config?.node_name || '').trim() || n.type;
        return `? "${label}": ${v.errors.join(', ')}`;
      });
    if (invalidComponents.length > 0) {
      isRunningRef.current = false;
      setIsRunning(false);
      setChatMessages(prev => [...prev, {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: `\u26a0\ufe0f Cannot execute workflow because one or more components are invalid:\n${invalidComponents.join('\n')}`,
        timestamp: new Date(),
      }]);
      return;
    }

    // Apply initial variable values configured on Start node
    const initVars: Array<{ name: string; value: any }> = Array.isArray(manualTrigger.config?.initial_variables)
      ? manualTrigger.config.initial_variables
      : [];
    if (initVars.length > 0) {
      const initMap = new Map(initVars.filter((v) => v && v.name).map((v) => [v.name, v.value]));
      if (initMap.size > 0) {
        setFlowVariables((prev) => prev.map((fv) => (initMap.has(fv.name) ? { ...fv, defaultValue: String(initMap.get(fv.name) ?? ''), currentValue: String(initMap.get(fv.name) ?? '') } : fv)));
      }
    }

    // Execute flow starting strictly from Manual Trigger
    // Topological execution so fan-out branches (e.g. Start -> Source 1 & Source 2 -> Merge -> Target) all run in order
    const visited = new Set<string>();
    const order: string[] = [];
    const visit = (id: string) => {
      if (visited.has(id)) return;
      visited.add(id);
      edges.filter(e => e.source === id).forEach(e => visit(e.target));
      order.push(id);
    };
    visit(manualTrigger.id);
    order.reverse();
    for (const nid of order) {
      if (!isRunningRef.current) break;
      await executeFlowFromNode(nid, true);
    }
    if (isRunningRef.current) {
      setChatMessages(prev => [...prev, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: 'Workflow finished successfully!', timestamp: new Date() }]);
      if (selectedFlow?.id && wfProperties.logging.storage_target !== 'none') {
        const effLevel = wfProperties.logging.override_mode === 'override' ? wfProperties.logging.level : 'component';
        if (effLevel !== 'off') {
          const activeProjId = localStorage.getItem('loadai_active_project_id') || '';
          fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}/logs`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(activeProjId ? { 'X-Project-Id': activeProjId } : {}),
            },
            body: JSON.stringify({
              status: 'completed',
              payload: (() => {
                const rawSteps = runTraceRef.current;
                const shapedSteps = rawSteps
                  .filter(s => effLevel !== 'error' || s.status === 'error')
                  .map(s => {
                    const effectiveStepLevel = effLevel === 'component' ? s.component_log_level : effLevel;
                    if (effectiveStepLevel === 'verbose') {
                      return s;
                    }
                    return {
                      node_id: s.node_id,
                      node_type: s.node_type,
                      name: s.name,
                      status: s.status,
                      duration_ms: s.duration_ms,
                    };
                  });
                return {
                  steps_executed: order.length,
                  override_mode: wfProperties.logging.override_mode,
                  log_level: effLevel,
                  steps: shapedSteps,
                };
              })(),
            }),
          }).catch((e) => console.error('Failed to record flow log:', e));
        }
      }
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeId(null);
    }
  };

  const executeFlowFromNode = async (nodeId: string, singleStep = false): Promise<void> => {
    if (!isRunningRef.current) return;
    
    const node = nodes.find(n => n.id === nodeId);
    if (!node) {
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeId(null);
      return;
    }
    
    // Highlight current node
    setRunningNodeId(nodeId);
    
    const component = getComponent(node.type);
    const componentName = node.config?.template_name || component?.name || node.type;
    
    // Add message about running this node
    const nodeMessage: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      sender: 'bot',
      text: `▶️ Running: ${componentName}`,
      timestamp: new Date(),
    };
    setChatMessages(prev => [...prev, nodeMessage]);
    
    // Execute node based on type
    const startTime = Date.now();
    const msgStartIdx = chatMessagesRef.current.length;
    
    // Execute based on node type
    if (node.type === 'api-request') {
      await executeApiRequestNode(node);
    } else if (node.type === 'template') {
      await executeTemplateNode(node);
    } else if (VECTOR_NODE_TYPES.has(node.type)) {
      await executeVectorNode(node, componentName);
    } else {
      // Other node types - just simulate for now
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    
    // Check if stopped during execution
    if (!isRunningRef.current) {
      setRunningNodeId(null);
      return;
    }
    
    const elapsed = Date.now() - startTime;
    const stepMsgs = chatMessagesRef.current.slice(msgStartIdx).map(m => ({ sender: m.sender, text: m.text }));
    const stepFailed = !isRunningRef.current || stepMsgs.some(m => m.text.includes('Error') || m.text.toLowerCase().includes('error'));
    runTraceRef.current.push({
      node_id: node.id,
      node_type: node.type,
      name: componentName,
      status: stepFailed ? 'error' : 'completed',
      duration_ms: elapsed,
      component_log_level: node.config?.log_level || 'normal',
      config: node.config || {},
      incoming_edges: edges.filter(e => e.target === node.id).map(e => e.source),
      outgoing_edges: edges.filter(e => e.source === node.id).map(e => e.target),
      output_messages: stepMsgs,
    });
    // Ensure minimum 1 second highlight
    if (elapsed < 1000) {
      await new Promise(resolve => setTimeout(resolve, 1000 - elapsed));
    }
    
    // Check again if stopped
    if (!isRunningRef.current) {
      setRunningNodeId(null);
      return;
    }
    
    if (singleStep) return;
    // Find next node(s) via edges
    const outgoingEdges = edges.filter(e => e.source === nodeId);
    
    if (outgoingEdges.length === 0) {
      // End of flow
      const endMessage: ChatMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sender: 'system',
        text: '✅ Flow finished successfully!',
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, endMessage]);
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeId(null);
      return;
    }
    
    // Evaluate edge conditions against flow variables, falling back to first unconditioned edge
    const evalCondition = (rawCond: unknown): boolean => {
      const cond = String(rawCond ?? '').trim();
      if (!cond) return false;
      const resolveVal = (token: string): any => {
        const clean = token.trim().replace(/^\{\{\s*|\s*\}\}$/g, '');
        if ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'"))) {
          return clean.slice(1, -1);
        }
        if (clean === 'true') return true;
        if (clean === 'false') return false;
        if (!Number.isNaN(Number(clean)) && clean !== '') return Number(clean);
        const found = [...flowVariables, ...globalVariables].find(v => v.name === clean);
        return found ? ((found as any).value ?? (found as any).currentValue ?? (found as any).defaultValue) : undefined;
      };
      const m = cond.match(/^(.+?)\s*(===|!==|==|!=|>=|<=|>|<|contains)\s*(.+)$/);
      if (m) {
        const left = resolveVal(m[1]);
        const op = m[2];
        const right = resolveVal(m[3]);
        if (op === '==' || op === '===') return String(left) === String(right);
        if (op === '!=' || op === '!==') return String(left) !== String(right);
        if (op === 'contains') return String(left ?? '').includes(String(right ?? ''));
        if (op === '>') return Number(left) > Number(right);
        if (op === '<') return Number(left) < Number(right);
        if (op === '>=') return Number(left) >= Number(right);
        if (op === '<=') return Number(left) <= Number(right);
      }
      return Boolean(resolveVal(cond));
    };

    const matchedEdge = outgoingEdges.find((e: any) => {
      const cond = e?.data?.condition ?? e?.condition ?? e?.label;
      return cond ? evalCondition(cond) : false;
    });
    const fallbackEdge = outgoingEdges.find((e: any) => !(e?.data?.condition ?? e?.condition)) || outgoingEdges[0];
    const nextEdge = matchedEdge || fallbackEdge;
    
    // Continue to next node
    await executeFlowFromNode(nextEdge.target);
  };

  const exportWorkflow = () => {
    const workflow = {
      nodes,
      connections: [],
      metadata: { created: new Date().toISOString(), version: '1.0.0' },
    };
    const blob = new Blob([JSON.stringify(workflow, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workflow.json';
    a.click();
  };

  const openConfigDialog = (nodeId: string) => {
    setConfigNodeId(nodeId);
    setConfigDialogOpen(true);
  };

  const closeConfigDialog = () => {
    setConfigDialogOpen(false);
    setConfigNodeId(null);
  };

  // Filter components by search
  const filteredCategories = componentCategories.map(cat => ({
    ...cat,
    items: cat.items.filter(item => {
      return item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
             item.description.toLowerCase().includes(searchQuery.toLowerCase());
    }),
  })).filter(cat => cat.items.length > 0);

  const selectedNodeData = nodes.find(n => n.id === selectedNode);
  const isSelectedTemplate = selectedNodeData?.type === 'template';
  const selectedComponent = selectedNodeData 
    ? (isSelectedTemplate 
        ? { 
            icon: getTemplateIcon(selectedNodeData.config.template_type), 
            name: selectedNodeData.config.template_name || 'Template',
            description: selectedNodeData.config.template_type?.replace('_', ' ') || 'Template',
            category: 'template',
            fields: [],
            tabs: [],
          } 
        : getComponent(selectedNodeData.type))
    : null;
  const configNode = configNodeId ? nodes.find(n => n.id === configNodeId) : null;
  const isConfigTemplate = configNode?.type === 'template';
  const configComponent = configNode 
    ? (isConfigTemplate 
        ? { 
            icon: getTemplateIcon(configNode.config.template_type), 
            name: configNode.config.template_name || 'Template',
            description: configNode.config.template_type?.replace('_', ' ') || 'Template',
            category: 'template',
            fields: [],
            tabs: [],
          } 
        : getComponent(configNode.type))
    : null;

  return (
    <Box sx={{ display: 'flex', position: 'relative', height: 'calc(100vh - 64px)', bgcolor: '#0a0a14', color: '#e0e0e0' }}>
      {/* Toolbar */}
      <Box sx={{
        position: 'absolute', top: 0, left: leftPanelCollapsed ? 48 : 280, right: 340, height: 50, transition: 'left 0.18s ease',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16162a 100%)',
        borderBottom: '1px solid #2d2d44',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, zIndex: 10,
      }}>
        {/* Left side - Current flow info */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          {selectedFlow ? (
            <Box sx={{ 
              display: 'flex', alignItems: 'center', gap: 1.5,
              bgcolor: '#252540', px: 2, py: 0.75, borderRadius: 2,
              border: '1px solid #3d3d54',
            }}>
              <Box sx={{ 
                width: 28, height: 28, borderRadius: 1,
                background: selectedFlow.is_main 
                  ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' 
                  : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {selectedFlow.is_main ? '⭐' : '🔄'}
              </Box>
              <Box>
                <Typography sx={{ fontSize: 10, color: '#707090' }}>
                  Edit flow:
                </Typography>
                <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#e0e0e0' }}>
                  {selectedFlow.flow_name}
                </Typography>
              </Box>
              {selectedFlow.is_main && (
                <Chip label="Main" size="small" sx={{ bgcolor: '#f59e0b', color: '#000', height: 20, fontSize: 10 }} />
              )}
            </Box>
          ) : null}
          
          {/* Selected Component Info */}
          {selectedComponent && selectedNodeData && (
            <Box sx={{ 
              display: 'flex', alignItems: 'center', gap: 1,
              bgcolor: '#252540', px: 1.5, py: 0.5, borderRadius: 2,
              border: '1px solid #6366f1',
              ml: 1,
            }}>
              <Box sx={{
                width: 24, height: 24,
                background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                borderRadius: 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 14,
              }}>
                {selectedComponent.icon}
              </Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0' }}>
                {selectedComponent.name}
              </Typography>
            </Box>
          )}
          
          {!selectedFlow && (
            <Box sx={{ 
              display: 'flex', alignItems: 'center', gap: 1.5,
              bgcolor: '#1a3a1a', px: 2, py: 0.75, borderRadius: 2,
              border: '1px solid #22c55e',
            }}>
              <Box sx={{ 
                width: 28, height: 28, borderRadius: 1,
                background: 'linear-gradient(135deg, #22c55e, #4ade80)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                ✨
              </Box>
              <Box>
                <Typography sx={{ fontSize: 10, color: '#22c55e' }}>
                  New flow:
                </Typography>
                <TextField
                  size="small"
                  placeholder="Type a name..."
                  value={newFlowName}
                  onChange={(e) => setNewFlowName(e.target.value)}
                  variant="standard"
                  sx={{
                    width: 150,
                    '& .MuiInput-root': { color: '#e0e0e0', fontSize: 14, fontWeight: 600 },
                    '& .MuiInput-underline:before': { borderBottomColor: '#3d3d54' },
                    '& .MuiInput-underline:hover:before': { borderBottomColor: '#22c55e' },
                    '& .MuiInput-underline:after': { borderBottomColor: '#22c55e' },
                  }}
                />
              </Box>
            </Box>
          )}
        </Box>

        {/* Right side - Actions */}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" variant="outlined" startIcon={<Close />} onClick={closeCurrentFlow}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#ef4444', color: '#ef4444' } }}>
            Close
          </Button>
          <Button size="small" variant="outlined" startIcon={<Delete />} onClick={clearCanvas}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#ef4444', color: '#ef4444' } }}>
            Clear
          </Button>
          {selectedFlow && (
            <Button size="small" variant="outlined" startIcon={<Delete />} onClick={() => deleteFlow(selectedFlow)}
              sx={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)', '&:hover': { borderColor: '#ef4444', bgcolor: 'rgba(239,68,68,0.12)' } }}>
              Delete Flow
            </Button>
          )}
          <Button size="small" variant="outlined" startIcon={<Tune />} onClick={() => setWfPropsOpen(true)} sx={{ color: '#93c5fd', borderColor: 'rgba(59,130,246,0.5)', '&:hover': { borderColor: '#3b82f6', bgcolor: 'rgba(59,130,246,0.12)' } }}>Properties</Button>
          <Button size="small" variant="outlined" startIcon={<AccountTree />} onClick={arrangeFlow}
            disabled={nodes.length === 0}
            sx={{ color: '#c4b5fd', borderColor: 'rgba(139,92,246,0.5)', '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.12)' } }}>
            Arrange Flow
          </Button>
          <Button size="small" variant="contained" startIcon={<Save />} onClick={saveCurrentFlow}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}>
            Save
          </Button>
          <Button size="small" variant="outlined" startIcon={<Download />} onClick={exportWorkflow}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#6366f1' } }}>
            Export
          </Button>
          <Button 
            size="small" 
            variant="contained" 
            startIcon={isRunning ? <Close /> : <PlayArrow />} 
            onClick={runFlow}
            sx={{ 
              bgcolor: isRunning ? '#ef4444' : '#6366f1', 
              '&:hover': { bgcolor: isRunning ? '#dc2626' : '#5558dd' },
              animation: isRunning ? 'pulse-btn 1s infinite' : 'none',
              '@keyframes pulse-btn': {
                '0%, 100%': { opacity: 1 },
                '50%': { opacity: 0.7 },
              },
            }}
          >
            {isRunning ? 'Stop' : 'Run'}
          </Button>
        </Box>
      </Box>

      {/* Sidebar with Tabs */}
      <Box sx={{
        width: leftPanelCollapsed ? 48 : 280, transition: 'width 0.18s ease', bgcolor: '#1a1a2e', borderRight: '1px solid #2d2d44',
        display: 'flex', flexDirection: 'column', mt: '50px', overflow: 'hidden',
      }}>
        {leftPanelCollapsed ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pt: 1, gap: 1 }}>
            <Tooltip title="Expand Workflow Panel" placement="right">
              <IconButton size="small" onClick={() => setLeftPanelCollapsed(false)} sx={{ color: '#e2e8f0', bgcolor: '#252538', p: 0.5, mb: 0.5, '&:hover': { bgcolor: '#4f46e5', color: '#fff' } }}>
                <ChevronRight sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            {[
              { idx: 0, icon: <AccountTree sx={{ fontSize: 18 }} />, label: 'Flows' },
              { idx: 1, icon: <ViewModule sx={{ fontSize: 18 }} />, label: 'Components' },
              { idx: 2, icon: <InsertDriveFile sx={{ fontSize: 18 }} />, label: 'Templates' },
              { idx: 3, icon: <Storage sx={{ fontSize: 18 }} />, label: 'Connectors' },
              { idx: 4, icon: <DataObject sx={{ fontSize: 18 }} />, label: 'Variables' },
            ].map((t) => (
              <Tooltip key={t.idx} title={t.label} placement="right">
                <IconButton
                  size="small"
                  onClick={() => { setSidebarTab(t.idx); setLeftPanelCollapsed(false); }}
                  sx={{
                    width: 34, height: 34, borderRadius: 1.5, color: sidebarTab === t.idx ? '#c4b5fd' : '#94a3b8',
                    bgcolor: sidebarTab === t.idx ? 'rgba(139,92,246,0.28)' : 'transparent',
                    border: sidebarTab === t.idx ? '1px solid #8b5cf6' : '1px solid transparent',
                    '&:hover': { bgcolor: '#252538' },
                  }}
                >
                  {t.icon}
                </IconButton>
              </Tooltip>
            ))}
          </Box>
        ) : (<>
        {/* Sidebar Tabs */}
        <Box>
          <Tabs 
            value={sidebarTab} 
            onChange={(_, v) => setSidebarTab(v)}
            variant="fullWidth"
            sx={{
              minHeight: 48,
              '& .MuiTab-root': { 
                color: '#707090', 
                minHeight: 48, 
                fontSize: 28,
                textTransform: 'none',
                px: 0,
                py: 0.5,
                minWidth: 40,
                '&.Mui-selected': { color: '#8b5cf6' } 
              },
              '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 3 },
            }}
          >
            <Tooltip title="Flows" arrow><Tab label="🔄" /></Tooltip>
            <Tooltip title="Components" arrow><Tab label="📦" /></Tooltip>
            <Tooltip title="Templates" arrow><Tab label="📋" /></Tooltip>
            <Tooltip title="Connectors" arrow><Tab label="🔌" /></Tooltip>
            <Tooltip title="Variables" arrow><Tab label="📊" /></Tooltip>
          </Tabs>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, borderBottom: '1px solid #2d2d44', bgcolor: '#1a1a2e' }}>
            <Box sx={{ width: 24 }} />
            <Typography sx={{ 
            textAlign: 'center', 
            fontSize: 12, 
            fontWeight: 600,
            color: '#8b5cf6',
            py: 0.5,
            
          }}>
            {sidebarTab === 0 ? '🔄 Flows' : 
             sidebarTab === 1 ? '📦 Components' : 
             sidebarTab === 2 ? '📋 Templates' : 
             sidebarTab === 3 ? '🔌 Connectors' : 
             '📊 Variables'}
          </Typography>
            <Tooltip title="Snooze panel to left">
              <IconButton size="small" onClick={() => setLeftPanelCollapsed(true)} sx={{ color: '#94a3b8', p: 0.25, '&:hover': { color: '#fff', bgcolor: 'rgba(99,102,241,0.25)' } }}>
                <ChevronLeft sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {/* Tab Content */}
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
          {/* Components Tab */}
          {sidebarTab === 1 && (
            <>
              <TextField
                size="small" fullWidth placeholder="Search components..."
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                InputProps={{ startAdornment: <Search sx={{ color: '#707090', mr: 1 }} /> }}
                sx={{
                  mb: 2,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& fieldset': { borderColor: '#3d3d54' },
                    '&:hover fieldset': { borderColor: '#6366f1' },
                  },
                }}
              />

              <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mb: 1.5 }}>
                <Typography
                  onClick={() => setCollapsedCategories(saveCollapsed(Object.fromEntries(componentCategories.map(c => [c.id, false]))))}
                  sx={{ fontSize: 10, color: '#8b5cf6', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                >
                  Expand all
                </Typography>
                <Typography sx={{ fontSize: 10, color: '#4b4b6b' }}>|</Typography>
                <Typography
                  onClick={() => setCollapsedCategories(saveCollapsed(Object.fromEntries(componentCategories.map(c => [c.id, true]))))}
                  sx={{ fontSize: 10, color: '#8b5cf6', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                >
                  Collapse all
                </Typography>
              </Box>

              {filteredCategories.map(category => {
                const isCollapsed = !searchQuery.trim() && !!collapsedCategories[category.id];
                return (
                <Box key={category.id} sx={{ mb: isCollapsed ? 1.25 : 2.5 }}>
                  <Box
                    onClick={() => toggleCategory(category.id)}
                    sx={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      cursor: 'pointer', py: 0.6, px: 0.75, mb: isCollapsed ? 0 : 1,
                      borderRadius: 1, userSelect: 'none',
                      bgcolor: '#1e1e30', border: '1px solid #2d2d44',
                      '&:hover': { borderColor: '#6366f1', bgcolor: '#252538' },
                    }}
                  >
                    <Typography sx={{ fontSize: 10, textTransform: 'uppercase', color: '#a0a0c0', fontWeight: 600 }}>
                      {category.title} ({category.items.length})
                    </Typography>
                    <Typography sx={{ fontSize: 11, color: '#8b5cf6', fontWeight: 700, lineHeight: 1 }}>
                      {isCollapsed ? '▸' : '▾'}
                    </Typography>
                  </Box>
                  {!isCollapsed && category.items.map(component => (
                    <Box
                      key={component.type}
                      draggable
                      onDragStart={(e) => handleDragStart(e, component.type)}
                      sx={{
                        background: 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                        border: '1px solid #3d3d54', borderRadius: 1, p: 1.5, mb: 1,
                        display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'grab',
                        transition: 'all 0.2s',
                        '&:hover': {
                          background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
                          borderColor: '#6366f1', transform: 'translateX(4px)',
                          boxShadow: '0 2px 8px rgba(99, 102, 241, 0.2)',
                        },
                        '&:active': { cursor: 'grabbing' },
                      }}
                    >
                      <Box sx={{
                        width: 32, height: 32, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                        borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 16, flexShrink: 0,
                      }}>
                        {component.icon}
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {component.name}
                        </Typography>
                        <Typography sx={{ fontSize: 10, color: '#707090', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {component.description}
                        </Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
                );
              })}
            </>
          )}

          {/* Templates Tab */}
          {sidebarTab === 2 && (
            <>
              <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 2 }}>
                📋 Available templates ({templates.length})
              </Typography>
              
              {templates.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 4, color: '#707090' }}>
                  <Typography sx={{ fontSize: 32, mb: 1 }}>📋</Typography>
                  <Typography sx={{ fontSize: 12 }}>No templates</Typography>
                </Box>
              ) : (
                templates.map((template) => {
                  // Get the best display name available - prioritize name fields over state_type
                  const displayName = template.name || template.name_he || template.display_name || template.state_type;
                  
                  return (
                    <Box
                      key={template.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('template', JSON.stringify({
                          ...template,
                          displayName, // Include the resolved display name
                        }));
                        setDraggedType(`template:${template.id}`);
                      }}
                      sx={{
                        background: 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                        border: '1px solid #3d3d54', borderRadius: 1, p: 1.5, mb: 1,
                        display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'grab',
                        transition: 'all 0.2s',
                        '&:hover': {
                          background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
                          borderColor: '#22c55e', transform: 'translateX(4px)',
                          boxShadow: '0 2px 8px rgba(34, 197, 94, 0.2)',
                        },
                      }}
                    >
                      <Box sx={{
                        width: 32, height: 32, 
                        background: template.template_type === 'api_based' 
                          ? 'linear-gradient(135deg, #3b82f6, #60a5fa)'
                          : template.template_type === 'value_based'
                          ? 'linear-gradient(135deg, #f59e0b, #fbbf24)'
                          : 'linear-gradient(135deg, #22c55e, #4ade80)',
                        borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 16, flexShrink: 0,
                      }}>
                        {getTemplateIcon(template.template_type)}
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {displayName}
                        </Typography>
                        <Typography sx={{ fontSize: 10, color: '#707090' }}>
                          {template.template_type.replace('_', ' ')}
                        </Typography>
                      </Box>
                    </Box>
                  );
                })
              )}
            </>
          )}

          {/* Flows Tab */}
          {sidebarTab === 0 && (
            <>
              <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 2 }}>
                🔄 Existing flows ({flows.length})
              </Typography>
              
              {/* Current flow indicator */}
              {selectedFlow && (
                <Box sx={{ 
                  mb: 2, p: 1.5, bgcolor: '#252538', borderRadius: 1, 
                  border: '2px solid #22c55e',
                }}>
                  <Typography sx={{ fontSize: 10, color: '#22c55e', fontWeight: 600 }}>
                    ✓ Current flow
                  </Typography>
                  <Typography sx={{ fontSize: 13, color: '#e0e0e0', fontWeight: 600 }}>
                    {selectedFlow.flow_name}
                  </Typography>
                </Box>
              )}

              {/* New Flow Button */}
              <Button 
                fullWidth size="small" variant="contained"
                onClick={createNewFlow}
                startIcon={<Add />}
                sx={{ 
                  mb: 2,
                  background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                  fontSize: 11,
                }}
              >
                New flow
              </Button>

              <Divider sx={{ borderColor: '#3d3d54', mb: 2 }} />

              {flows.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 4, color: '#707090' }}>
                  <Typography sx={{ fontSize: 32, mb: 1 }}>🔄</Typography>
                  <Typography sx={{ fontSize: 12 }}>No flows</Typography>
                </Box>
              ) : (
                flows.map((flow) => (
                  <Box
                    key={flow.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('flow', JSON.stringify(flow));
                      setDraggedType(`flow:${flow.id}`);
                    }}
                    onClick={() => loadFlow(flow)}
                    sx={{
                      background: selectedFlow?.id === flow.id 
                        ? 'linear-gradient(135deg, #2d4a2d 0%, #1a3a1a 100%)'
                        : 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                      border: selectedFlow?.id === flow.id 
                        ? '1px solid #22c55e' 
                        : '1px solid #3d3d54', 
                      borderRadius: 1, p: 1.5, mb: 1,
                      display: 'flex', alignItems: 'center', gap: 1.5, 
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                      '&:hover': {
                        background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
                        borderColor: '#f59e0b', transform: 'translateX(4px)',
                        boxShadow: '0 2px 8px rgba(245, 158, 11, 0.2)',
                      },
                    }}
                  >
                    <Box sx={{
                      width: 32, height: 32, 
                      background: flow.is_main 
                        ? 'linear-gradient(135deg, #f59e0b, #fbbf24)'
                        : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                      borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 16, flexShrink: 0,
                    }}>
                      {flow.is_main ? '⭐' : '🔄'}
                    </Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {flow.flow_name}
                        </Typography>
                        {flow.is_main && (
                          <Chip label="Main" size="small" sx={{ bgcolor: '#f59e0b', color: '#000', height: 16, fontSize: 8 }} />
                        )}
                      </Box>
                      <Typography sx={{ fontSize: 10, color: '#707090' }}>
                        Click to load | Drag to add
                      </Typography>
                    </Box>
                  </Box>
                ))
              )}
            </>
          )}

          {/* Connectors Tab */}
          {sidebarTab === 3 && <ConnectorsSidebarTab onDragStart={handleDragStart} />}

          {/* Variables Tab - Split into two halves */}
          {sidebarTab === 4 && (
            <Box sx={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 180px)', overflow: 'hidden' }}>
                            {/* Upper Half - Variables */}
              <Box sx={{ flex: simChatMinimized ? '1 1 0' : '0 0 52%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {(() => {
                  const wfVars = selectedFlow ? flowVariables : Array.from(new Map(flows.flatMap(fl => { let v: any = fl.variables; while (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } } return Array.isArray(v) ? v : []; }).filter((v: any) => v?.name).map((v: any) => [v.name, v])).values());
                  const list = variableScope === 'global' ? globalVariables : wfVars;
                  const updateVar = async (oldName: string, updated: FlowVariable | null) => {
                    const apply = (arr: FlowVariable[]) => updated ? arr.map(x => x.name === oldName ? updated : x) : arr.filter(x => x.name !== oldName);
                    if (variableScope === 'global') {
                      const next = apply(globalVariables); setGlobalVariables(next);
                      await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                    } else if (selectedFlow) {
                      const next = apply(flowVariables); setFlowVariables(next);
                      await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                    } else {
                      for (const fl of flows) {
                        let v: any = fl.variables; while (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
                        if (Array.isArray(v) && v.some((x: any) => x?.name === oldName))
                          await fetch(`${API_BASE_URL}/state-flows/${fl.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: apply(v) }) });
                      }
                      fetchFlows();
                    }
                    setEditingVarIndex(null);
                  };
                  return (<>
                    <Box sx={{ display: 'flex', gap: 0.5, mb: 0.75 }}>
                      <Button size="small" fullWidth variant={variableScope === 'workflow' ? 'contained' : 'outlined'} onClick={() => { setVariableScope('workflow'); setEditingVarIndex(null); }} sx={{ fontSize: 12, fontWeight: 600, textTransform: 'none', bgcolor: variableScope === 'workflow' ? '#6366f1' : 'transparent', borderColor: '#4a4a6a', color: '#e2e8f0' }}>Workflow ({wfVars.length})</Button>
                      <Button size="small" fullWidth variant={variableScope === 'global' ? 'contained' : 'outlined'} onClick={() => { setVariableScope('global'); setEditingVarIndex(null); }} sx={{ fontSize: 12, fontWeight: 600, textTransform: 'none', bgcolor: variableScope === 'global' ? '#0ea5e9' : 'transparent', borderColor: '#4a4a6a', color: '#e2e8f0' }}>Global ({globalVariables.length})</Button>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5, mb: 0.75, flexShrink: 0 }}>
                      <Button size="small" variant="contained" startIcon={<Add sx={{ fontSize: 15 }} />} onClick={() => setShowAddVar(s => !s)} sx={{ flex: '0 0 auto', fontSize: 11.5, fontWeight: 700, textTransform: 'none', bgcolor: variableScope === 'global' ? '#0284c7' : '#4f46e5', '&:hover': { bgcolor: variableScope === 'global' ? '#0369a1' : '#4338ca' } }}>Add</Button>
                      <Button size="small" fullWidth variant="outlined" onClick={() => { loadGlobalVariables(); setVarManagerOpen(true); }} sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'none', color: '#a5b4fc', borderColor: '#4f46e5', bgcolor: 'rgba(99,102,241,0.12)' }}>Manage All ({wfVars.length + globalVariables.length})</Button>
                    </Box>
                    {showAddVar && (
                      <Box sx={{ bgcolor: '#1e1e36', border: '1px solid #6366f1', borderRadius: 1.5, p: 1, mb: 0.75, display: 'flex', flexDirection: 'column', gap: 0.6, flexShrink: 0 }}>
                        <Typography sx={{ fontSize: 11, fontWeight: 700, color: variableScope === 'global' ? '#38bdf8' : '#a5b4fc' }}>New {variableScope === 'global' ? 'Global' : 'Workflow'} Variable</Typography>
                        <TextField size="small" fullWidth placeholder="Variable name" value={addVarName} onChange={e => setAddVarName(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                        <FormControl fullWidth size="small"><Select value={addVarType} onChange={e => setAddVarType(e.target.value as FlowVariable['type'])} sx={{ bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 }}>{VARIABLE_TYPES.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}</Select></FormControl>
                        <TextField size="small" fullWidth placeholder="Default value" value={addVarDefault} onChange={e => setAddVarDefault(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                          <Button size="small" fullWidth variant="contained" onClick={async () => {
                            const nm = addVarName.trim(); if (!nm) return;
                            const item: FlowVariable = { name: nm, type: addVarType, defaultValue: addVarDefault, currentValue: addVarDefault };
                            if (variableScope === 'global') {
                              const next = [...globalVariables.filter(x => x.name !== nm), item]; setGlobalVariables(next);
                              await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                            } else if (selectedFlow) {
                              const next = [...flowVariables.filter(x => x.name !== nm), item]; setFlowVariables(next);
                              await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                            } else { showToast('Select or save a workflow first to add a workflow variable.'); return; }
                            setAddVarName(''); setAddVarDefault(''); setShowAddVar(false);
                          }} sx={{ bgcolor: '#22c55e', fontSize: 11.5, textTransform: 'none' }}>Save</Button>
                          <Button size="small" fullWidth variant="outlined" onClick={() => setShowAddVar(false)} sx={{ color: '#cbd5e1', borderColor: '#4a4a6a', fontSize: 11.5, textTransform: 'none' }}>Cancel</Button>
                        </Box>
                      </Box>
                    )}
                    <Box sx={{ flex: 1, overflowY: 'auto', pr: 0.25 }}>
                      {list.length === 0 ? <Typography sx={{ fontSize: 12, color: '#94a3b8', textAlign: 'center', py: 2 }}>No variables in this scope</Typography> : list.map((v, idx) => {
                        const usedFlows = Array.from(new Set([...(variableUsage[v.name] || []).map(u => u.flow_name), ...flows.filter(fl => JSON.stringify(fl.states || '').includes(v.name)).map(fl => fl.flow_name)]));
                        return (<Box key={idx} sx={{ bgcolor: '#252538', border: '1px solid #3d3d54', borderRadius: 1.5, p: 1, mb: 0.75 }}>
                          {editingVarIndex === idx ? (<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                            <TextField size="small" fullWidth value={editVarName} onChange={e => setEditVarName(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                            <FormControl fullWidth size="small"><Select value={editVarType} onChange={e => setEditVarType(e.target.value as FlowVariable['type'])} sx={{ bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 }}>{VARIABLE_TYPES.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}</Select></FormControl>
                            <TextField size="small" fullWidth placeholder="Default value" value={editVarDefault} onChange={e => setEditVarDefault(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                            <Box sx={{ display: 'flex', gap: 0.5 }}>
                              <Button size="small" fullWidth variant="contained" onClick={() => editVarName.trim() && updateVar(v.name, { name: editVarName.trim(), type: editVarType, defaultValue: editVarDefault, currentValue: editVarDefault })} sx={{ bgcolor: '#22c55e', fontSize: 11.5, textTransform: 'none' }}>Save</Button>
                              <Button size="small" fullWidth variant="outlined" onClick={() => setEditingVarIndex(null)} sx={{ color: '#cbd5e1', borderColor: '#4a4a6a', fontSize: 11.5, textTransform: 'none' }}>Cancel</Button>
                            </Box>
                          </Box>) : (<>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}><Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</Typography><Chip label={v.type || 'string'} size="small" sx={{ height: 18, fontSize: 10, bgcolor: '#475569', color: '#fff' }} /></Box>
                              <Box sx={{ display: 'flex', flexShrink: 0 }}><IconButton size="small" onClick={() => { setEditingVarIndex(idx); setEditVarName(v.name); setEditVarType(v.type || 'string'); setEditVarDefault(v.defaultValue || ''); }} sx={{ color: '#a78bfa', p: 0.3 }}><Edit sx={{ fontSize: 14 }} /></IconButton><IconButton size="small" onClick={() => updateVar(v.name, null)} sx={{ color: '#f87171', p: 0.3 }}><Delete sx={{ fontSize: 14 }} /></IconButton></Box>
                            </Box>
                            <Typography sx={{ fontSize: 11.5, color: v.currentValue ? '#4ade80' : '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', my: 0.35 }}>= "{v.currentValue || v.defaultValue || '(empty)'}"</Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.4, alignItems: 'center' }}><Typography sx={{ fontSize: 11, color: '#94a3b8' }}>{usedFlows.length ? 'Used in:' : 'Unused'}</Typography>{usedFlows.map((fn, i) => <Chip key={i} label={fn} size="small" sx={{ height: 18, fontSize: 10, bgcolor: variableScope === 'global' ? 'rgba(14,165,233,0.18)' : 'rgba(99,102,241,0.18)', color: variableScope === 'global' ? '#7dd3fc' : '#c7d2fe' }} />)}</Box>
                          </>)}
                        </Box>);
                      })}
                    </Box></>); })()}
              </Box>


              {/* Divider Line */}
              <Divider sx={{ borderColor: '#6366f1', my: 0.5, flexShrink: 0 }} />

              {/* Lower Half - Chat - Fixed height, no growth */}
              <Box sx={{ flex: simChatMinimized ? '0 0 auto' : '1 1 0', height: simChatMinimized ? 36 : 'auto', flexShrink: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: simChatMinimized ? 0 : 0.5 }}>
                  <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600 }}>
                    💬 Simulation chat
                  </Typography>
                  {chatMessages.length > 0 && (
                    <IconButton size="small" onClick={clearChat} sx={{ color: '#707090', p: 0.25 }}>
                      <Delete sx={{ fontSize: 14 }} />
                    </IconButton>
                  )}
                  <IconButton size="small" onClick={() => setSimChatMinimized(m => !m)} title={simChatMinimized ? 'Expand Simulation Chat' : 'Minimize Simulation Chat'} sx={{ ml: 'auto', color: '#e2e8f0', bgcolor: '#252538', p: 0.25, '&:hover': { color: '#f8fafc' } }}>{simChatMinimized ? <KeyboardArrowUp sx={{ fontSize: 16 }} /> : <KeyboardArrowDown sx={{ fontSize: 16 }} />}</IconButton>
                </Box>
                
                {!simChatMinimized && (<>
                {/* Messages Area - Fixed container with visible scrollbar inside */}
                <Box sx={{ 
                  flex: '1 1 0',
                  minHeight: 0,
                  bgcolor: '#0f0f1e', 
                  borderRadius: 1, 
                  p: 1, 
                  mb: 0.5,
                  overflowY: 'auto',
                  border: '1px solid #3d3d54',
                  // Styled scrollbar inside chat
                  '&::-webkit-scrollbar': {
                    width: 6,
                  },
                  '&::-webkit-scrollbar-track': {
                    background: '#1a1a2e',
                    borderRadius: 3,
                  },
                  '&::-webkit-scrollbar-thumb': {
                    background: '#4a4a6a',
                    borderRadius: 3,
                    '&:hover': {
                      background: '#6366f1',
                    },
                  },
                }}>
                  {chatMessages.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 2, color: '#505070' }}>
                      <Typography sx={{ fontSize: 20, mb: 0.5 }}>💬</Typography>
                      <Typography sx={{ fontSize: 10 }}>Type a message to start</Typography>
                    </Box>
                  ) : (
                    chatMessages.map((msg, idx) => (
                      <Box
                        key={`${msg.id}-${idx}`}
                        sx={{
                          display: 'flex',
                          justifyContent: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                          mb: 0.5,
                        }}
                      >
                        <Box
                          sx={{
                            p: 0.75,
                            maxWidth: '85%',
                            borderRadius: 1,
                            bgcolor: msg.sender === 'user' ? '#6366f1' : 
                                     msg.sender === 'system' ? '#3d3d54' : '#252538',
                            color: '#e0e0e0',
                            border: msg.sender !== 'user' ? '1px solid #3d3d54' : 'none',
                          }}
                        >
                          <Typography sx={{ fontSize: 10, whiteSpace: 'pre-wrap', textAlign: 'right' }}>
                            {msg.text}
                          </Typography>
                          
                          {/* Interactive Buttons */}
                          {msg.interactiveType === 'buttons' && msg.options && (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                              {msg.options.map((opt, idx) => (
                                <Button
                                  key={idx}
                                  size="small"
                                  variant="contained"
                                  onClick={() => {
                                    // Save value to output variable
                                    if (msg.outputVariable) {
                                      setFlowVariables(prev => prev.map(v => 
                                        v.name === msg.outputVariable 
                                          ? { ...v, currentValue: opt.value } 
                                          : v
                                      ));
                                    }
                                    // Add user selection message
                                    const selectionMsg: ChatMessage = {
                                      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                      sender: 'user',
                                      text: `✓ ${opt.label}`,
                                      timestamp: new Date(),
                                    };
                                    setChatMessages(prev => [...prev, selectionMsg]);
                                  }}
                                  sx={{
                                    bgcolor: '#6366f1',
                                    color: 'white',
                                    fontSize: 10,
                                    py: 0.5,
                                    px: 1.5,
                                    minHeight: 'auto',
                                    textTransform: 'none',
                                    '&:hover': { bgcolor: '#4f46e5' },
                                  }}
                                >
                                  {opt.label}
                                </Button>
                              ))}
                            </Box>
                          )}
                          
                          {/* Interactive Dropdown */}
                          {msg.interactiveType === 'dropdown' && msg.options && (
                            <Box sx={{ mt: 1 }}>
                              <FormControl size="small" fullWidth>
                                <Select
                                  displayEmpty
                                  value=""
                                  onChange={(e) => {
                                    const selectedOpt = msg.options?.find(o => o.value === e.target.value);
                                    if (selectedOpt && msg.outputVariable) {
                                      setFlowVariables(prev => prev.map(v => 
                                        v.name === msg.outputVariable 
                                          ? { ...v, currentValue: selectedOpt.value } 
                                          : v
                                      ));
                                      const selectionMsg: ChatMessage = {
                                        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                        sender: 'user',
                                        text: `✓ ${selectedOpt.label}`,
                                        timestamp: new Date(),
                                      };
                                      setChatMessages(prev => [...prev, selectionMsg]);
                                    }
                                  }}
                                  sx={{
                                    bgcolor: '#1a1a2e',
                                    color: '#e0e0e0',
                                    fontSize: 10,
                                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                                    '& .MuiSelect-icon': { color: '#6366f1' },
                                  }}
                                >
                                  <MenuItem value="" disabled>Select from the list...</MenuItem>
                                  {msg.options.map((opt, idx) => (
                                    <MenuItem key={idx} value={opt.value} sx={{ fontSize: 11 }}>
                                      {opt.label}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            </Box>
                          )}
                          
                          {/* Date Picker */}
                          {msg.interactiveType === 'date' && (
                            <Box sx={{ mt: 1 }}>
                              <TextField
                                size="small"
                                type="date"
                                fullWidth
                                onChange={(e) => {
                                  if (e.target.value && msg.outputVariable) {
                                    setFlowVariables(prev => prev.map(v => 
                                      v.name === msg.outputVariable 
                                        ? { ...v, currentValue: e.target.value } 
                                        : v
                                    ));
                                    const selectionMsg: ChatMessage = {
                                      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                      sender: 'user',
                                      text: `📅 ${e.target.value}`,
                                      timestamp: new Date(),
                                    };
                                    setChatMessages(prev => [...prev, selectionMsg]);
                                  }
                                }}
                                sx={{
                                  '& .MuiOutlinedInput-root': {
                                    bgcolor: '#1a1a2e',
                                    color: '#e0e0e0',
                                    fontSize: 10,
                                    '& fieldset': { borderColor: '#3d3d54' },
                                  },
                                  '& .MuiOutlinedInput-input': { color: '#e0e0e0', py: 0.5 },
                                }}
                              />
                            </Box>
                          )}
                        </Box>
                      </Box>
                    ))
                  )}
                  <div ref={chatMessagesEndRef} />
                </Box>
                
                {/* Input Area - Fixed at bottom */}
                <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="Type a message..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleChatSubmit()}
                    sx={{
                      '& .MuiOutlinedInput-root': {
                        bgcolor: '#1a1a2e', color: '#e0e0e0', fontSize: 11,
                        '& fieldset': { borderColor: '#3d3d54' },
                      },
                      '& .MuiOutlinedInput-input': { 
                        color: '#e0e0e0', py: 0.75,
                        '&::placeholder': { color: '#505070' },
                      },
                    }}
                  />
                  <IconButton 
                    size="small" 
                    onClick={handleChatSubmit}
                    sx={{ 
                      bgcolor: '#6366f1', 
                      color: '#fff',
                      '&:hover': { bgcolor: '#5558dd' },
                    }}
                  >
                    <Send sx={{ fontSize: 16 }} />
                  </IconButton>
                </Box>
                </>)}
              </Box>
            </Box>
          )}
        </Box>
        </>)}
      </Box>

      {/* Canvas */}
      <Box
        ref={canvasRef}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onMouseMove={handleConnectionDrag}
        onMouseUp={() => endConnectionDrag()}
        onClick={() => { setSelectedNode(null); setSelectedEdge(null); }}
        sx={{
          flex: 1, bgcolor: '#0f0f1e', position: 'relative', overflow: 'auto', mt: '50px',
          backgroundImage: 'linear-gradient(#1a1a2e 1px, transparent 1px), linear-gradient(90deg, #1a1a2e 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          cursor: isDraggingConnection ? 'crosshair' : 'default',
        }}
      >
        {nodes.length === 0 && (
          <Box sx={{
            position: 'absolute', top: 40, left: 40, right: 40, bottom: 40,
            border: '2px dashed #3d3d54', borderRadius: 3,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexDirection: 'column', color: '#404060',
          }}>
            <Typography sx={{ fontSize: 48, mb: 2 }}>🎯</Typography>
            <Typography>Drag components here to build the flow</Typography>
            <Typography sx={{ fontSize: 12, mt: 1, color: '#505080' }}>
              33 Components available: Triggers, AI/LLM, Vector, Scraping, Integrations and more
            </Typography>
          </Box>
        )}

        {/* Connection mode indicator */}
        {connectingFrom && (
          <Box sx={{
            position: 'fixed', top: 80, left: '50%', transform: 'translateX(-50%)',
            bgcolor: '#22c55e', color: '#000', px: 3, py: 1, borderRadius: 2,
            fontWeight: 600, fontSize: 13, zIndex: 100,
            boxShadow: '0 4px 12px rgba(34, 197, 94, 0.4)',
          }}>
            🔗 Click another component to connect, or press ESC to cancel
          </Box>
        )}

        {/* Render edges as SVG */}
        <svg style={{ 
          position: 'absolute', top: 0, left: 0, 
          width: '100%', height: '100%', 
          pointerEvents: 'none', zIndex: 5,
        }}>
          <defs>
            <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#6366f1" />
            </marker>
            <marker id="arrowhead-selected" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#22c55e" />
            </marker>
            <marker id="arrowhead-drag" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
              <polygon points="0 0, 10 3.5, 0 7" fill="#f59e0b" />
            </marker>
          </defs>
          
          {/* Dragging connection line */}
          {isDraggingConnection && connectingFrom && dragConnectionEnd && (() => {
            const sourceNode = nodes.find(n => n.id === connectingFrom);
            if (!sourceNode) return null;
            const sourceX = sourceNode.x + 260 + 11;
            const sourceY = sourceNode.y + (nodeHeights[sourceNode.id] || 120) / 2;
            const targetX = dragConnectionEnd.x;
            const targetY = dragConnectionEnd.y;
            const dx = targetX - sourceX;
            const controlOffset = Math.min(Math.abs(dx) * 0.5, 100);
            return (
              <path
                d={`M ${sourceX} ${sourceY} C ${sourceX + controlOffset} ${sourceY}, ${targetX - controlOffset} ${targetY}, ${targetX} ${targetY}`}
                stroke="#f59e0b"
                strokeWidth="3"
                strokeDasharray="8 4"
                fill="none"
                markerEnd="url(#arrowhead-drag)"
              />
            );
          })()}
          
          {edges.map(edge => {
            const sourceNode = nodes.find(n => n.id === edge.source);
            const targetNode = nodes.find(n => n.id === edge.target);
            if (!sourceNode || !targetNode) return null;
            
            const isSelected = selectedEdge === edge.id;
            const sourceX = sourceNode.x + 260 + 11;
            const sourceY = sourceNode.y + (nodeHeights[sourceNode.id] || 120) / 2;
            const targetX = targetNode.x - 11;
            const targetY = targetNode.y + (nodeHeights[targetNode.id] || 120) / 2;
            const midX = (sourceX + targetX) / 2;
            const midY = (sourceY + targetY) / 2;
            
            const dx = targetX - sourceX;
            const controlOffset = Math.min(Math.abs(dx) * 0.5, 100);
            
            const hasCondition = edge.conditionType && edge.conditionType !== 'always';
            
            return (
              <g key={edge.id} style={{ pointerEvents: 'all' }}>
                {/* Main path */}
                <path
                  d={`M ${sourceX} ${sourceY} C ${sourceX + controlOffset} ${sourceY}, ${targetX - controlOffset} ${targetY}, ${targetX} ${targetY}`}
                  stroke={isSelected ? '#22c55e' : '#6366f1'}
                  strokeWidth={isSelected ? 4 : 3}
                  fill="none"
                  markerEnd={isSelected ? 'url(#arrowhead-selected)' : 'url(#arrowhead)'}
                  style={{ cursor: 'pointer', transition: 'stroke 0.2s, stroke-width 0.2s' }}
                  onClick={(e) => { e.stopPropagation(); selectEdge(edge.id); }}
                  onDoubleClick={(e) => { e.stopPropagation(); openEdgeConfig(edge.id); }}
                />
                {/* Invisible wider path for easier clicking */}
                <path
                  d={`M ${sourceX} ${sourceY} C ${sourceX + controlOffset} ${sourceY}, ${targetX - controlOffset} ${targetY}, ${targetX} ${targetY}`}
                  stroke="transparent"
                  strokeWidth="20"
                  fill="none"
                  style={{ cursor: 'pointer' }}
                  onClick={(e) => { e.stopPropagation(); selectEdge(edge.id); }}
                  onDoubleClick={(e) => { e.stopPropagation(); openEdgeConfig(edge.id); }}
                />
                {/* Condition label */}
                {hasCondition && (
                  <g>
                    <rect x={midX - 30} y={midY - 12} width="60" height="24" rx="4" fill="#252538" stroke="#6366f1" />
                    <text x={midX} y={midY + 4} textAnchor="middle" fill="#e0e0e0" fontSize="10">
                      {edge.conditionType === 'if_true' ? '✓ TRUE' : 
                       edge.conditionType === 'if_false' ? '✗ FALSE' :
                       edge.conditionType === 'equals' ? '= equals' :
                       edge.conditionType === 'not_equals' ? '≠ not equal' :
                       edge.conditionType === 'greater' ? '> greater than' :
                       edge.conditionType === 'less' ? '< less than' :
                       edge.conditionType === 'contains' ? '∈ contains' : ''}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        
        {/* Selected edge actions */}
        {selectedEdge && (() => {
          const edge = edges.find(e => e.id === selectedEdge);
          if (!edge) return null;
          const sourceNode = nodes.find(n => n.id === edge.source);
          const targetNode = nodes.find(n => n.id === edge.target);
          if (!sourceNode || !targetNode) return null;
          const midX = (sourceNode.x + 260 + targetNode.x) / 2;
          const midY = ((sourceNode.y + (nodeHeights[sourceNode.id] || 120) / 2) + (targetNode.y + (nodeHeights[targetNode.id] || 120) / 2)) / 2;
          return (
            <Box sx={{
              position: 'absolute', left: midX - 60, top: midY - 50,
              display: 'flex', gap: 0.5, bgcolor: '#1a1a2e', p: 0.5, borderRadius: 1,
              border: '1px solid #3d3d54', zIndex: 15,
            }}>
              <Tooltip title="Set transition condition" arrow>
                <IconButton size="small" onClick={() => openEdgeConfig(selectedEdge)}
                  sx={{ color: '#6366f1', '&:hover': { bgcolor: 'rgba(99,102,241,0.1)' } }}>
                  <Settings fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title="Delete connection" arrow>
                <IconButton size="small" onClick={() => deleteEdge(selectedEdge)}
                  sx={{ color: '#ef4444', '&:hover': { bgcolor: 'rgba(239,68,68,0.1)' } }}>
                  <Delete fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          );
        })()}

        {nodes.map(node => {
          const component = getComponent(node.type);
          const isTemplate = node.type === 'template';
          
          // For templates, create a virtual component object
          const displayComponent = isTemplate ? {
            icon: getTemplateIcon(node.config.template_type),
            name: node.config.template_name || 'Template',
            category: 'template',
            fields: [],
          } : component;
          
          if (!displayComponent && !isTemplate) return null;
          
          const hasConfig = Object.keys(node.config).length > 0;
          
          return (
            <Paper
              key={node.id}
              ref={(el: HTMLDivElement | null) => { nodeCardRefs.current[node.id] = el; }}
              onMouseUp={(e) => {
                if (connectingFrom && connectingFrom !== node.id) {
                  e.stopPropagation();
                  endConnectionDrag(node.id);
                }
              }}
              onClick={(e) => { e.stopPropagation(); setSelectedNode(node.id); setSelectedEdge(null); const nextOpen = !expandedCardIds[node.id];
                          setExpandedCardIds((prev) => ({ ...prev, [node.id]: nextOpen }));
                          const cId = node.config?.connectorId || node.config?.connector_id;
                          if (nextOpen && cId && !connectorFieldsCache[cId]) {
                            fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(cId)}?limit=1`)
                              .then((r) => (r.ok ? r.json() : null))
                              .then((prevData) => {
                                const rows = prevData?.rows || prevData?.records || prevData?.sample || [];
                                const first = Array.isArray(rows) ? rows[0] : rows;
                                if (first && typeof first === 'object') {
                                  setConnectorFieldsCache((cPrev) => ({ ...cPrev, [cId]: Object.keys(first) }));
                                }
                              })
                              .catch(() => {});
                          } }}
              onDoubleClick={(e) => { e.stopPropagation(); openConfigDialog(node.id); }}
              onMouseDown={(e) => handleNodeDrag(node.id, e)}
              sx={{
                position: 'absolute', left: node.x, top: node.y, width: 260,
                bgcolor: runningNodeId === node.id ? '#1a2a1e' : 
                         selectedNode === node.id ? '#1e1e35' : '#1a1a2e', 
                border: `2px solid ${runningNodeId === node.id ? '#22c55e' : 
                         selectedNode === node.id ? '#22c55e' : '#3d3d54'}`,
                borderRadius: 2, p: 2, cursor: 'move',
                boxShadow: runningNodeId === node.id 
                  ? '0 0 0 6px rgba(34, 197, 94, 0.3), 0 0 30px rgba(34, 197, 94, 0.4)' 
                  : selectedNode === node.id 
                    ? '0 0 0 4px rgba(34, 197, 94, 0.2), 0 8px 20px rgba(34, 197, 94, 0.15)' 
                    : '0 4px 12px rgba(0,0,0,0.3)',
                transition: 'all 0.3s',
                animation: runningNodeId === node.id ? 'pulse 1s infinite' : 'none',
                '@keyframes pulse': {
                  '0%, 100%': { boxShadow: '0 0 0 6px rgba(34, 197, 94, 0.3), 0 0 30px rgba(34, 197, 94, 0.4)' },
                  '50%': { boxShadow: '0 0 0 10px rgba(34, 197, 94, 0.1), 0 0 50px rgba(34, 197, 94, 0.6)' },
                },
                '&:hover': { borderColor: runningNodeId === node.id ? '#22c55e' : 
                             selectedNode === node.id ? '#22c55e' : '#6366f1', zIndex: 10 },
              }}
            >
              {/* Connection points - Input (left) */}
              {node.type !== 'trigger-manual' && (
                <Tooltip title="Input port ? drop wire here or click to connect" arrow>
                  <Box
                    onClick={(e) => { e.stopPropagation(); if (connectingFrom && connectingFrom !== node.id) startConnection(node.id); }}
                    onMouseUp={(e) => { e.stopPropagation(); if (isDraggingConnection) endConnectionDrag(node.id); }}
                    sx={{
                      position: 'absolute', left: -11, top: '50%', transform: 'translateY(-50%)',
                      width: 22, height: 22,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      bgcolor: connectingFrom && connectingFrom !== node.id ? '#f59e0b' : '#4f46e5',
                      border: '3px solid #0f0f1e',
                      boxShadow: connectingFrom && connectingFrom !== node.id
                        ? '0 0 0 4px rgba(245, 158, 11, 0.35)'
                        : '0 0 0 2px rgba(99, 102, 241, 0.45)',
                      borderRadius: '50%', cursor: 'pointer',
                      transition: 'all 0.15s ease',
                      '&::after': { content: '""', position: 'absolute', inset: -10, borderRadius: '50%' },
                      '&:hover': {
                        bgcolor: '#22c55e',
                        transform: 'translateY(-50%) scale(1.25)',
                        boxShadow: '0 0 0 5px rgba(34, 197, 94, 0.35)',
                      },
                      zIndex: 25,
                    }}
                  >
                    <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#fff' }} />
                  </Box>
                </Tooltip>
              )}
              {/* Connection points - Output (right) */}
              <Tooltip title="Output port ? drag to any target card or click to connect" arrow>
                <Box
                  onMouseDown={(e) => { e.stopPropagation(); startConnection(node.id, e); }}
                  onClick={(e) => { e.stopPropagation(); if (justDraggedConnectionRef.current) return; startConnection(node.id); }}
                  onMouseUp={(e) => { e.stopPropagation(); if (isDraggingConnection) endConnectionDrag(node.id); }}
                  sx={{
                    position: 'absolute', right: -11, top: '50%', transform: 'translateY(-50%)',
                    width: 22, height: 22,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    bgcolor: connectingFrom === node.id ? '#22c55e' : '#6366f1',
                    border: '3px solid #0f0f1e',
                    boxShadow: connectingFrom === node.id
                      ? '0 0 0 5px rgba(34, 197, 94, 0.4)'
                      : '0 0 0 2px rgba(99, 102, 241, 0.45)',
                    borderRadius: '50%', cursor: 'grab',
                    transition: 'all 0.15s ease',
                    '&::after': { content: '""', position: 'absolute', inset: -10, borderRadius: '50%' },
                    '&:hover': {
                      bgcolor: '#22c55e',
                      transform: 'translateY(-50%) scale(1.25)',
                      boxShadow: '0 0 0 5px rgba(34, 197, 94, 0.35)',
                    },
                    zIndex: 25,
                  }}
                >
                  <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#fff' }} />
                </Box>
              </Tooltip>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
                <Box sx={{
                  width: 36, height: 36, 
                  background: isTemplate 
                    ? 'linear-gradient(135deg, #22c55e, #4ade80)'
                    : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                  borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                }}>
                  {displayComponent?.icon || '📋'}
                </Box>
                <Box sx={{ flex: 1 }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#e0e0e0' }}>{node.config?.node_name?.trim() || displayComponent?.name || 'Unknown'}</Typography>
                  <Typography sx={{ fontSize: 10, color: '#707090' }}>{node.config?.node_name?.trim() ? `${displayComponent?.name} ? ${displayComponent?.category || 'unknown'}` : (displayComponent?.category || 'unknown')}</Typography>
                </Box>
                <IconButton size="small" onClick={(e) => { e.stopPropagation(); deleteNode(node.id); }}
                  sx={{ color: '#707090', '&:hover': { color: '#ef4444', bgcolor: 'rgba(239,68,68,0.1)' } }}>
                  <Delete fontSize="small" />
                </IconButton>
              </Box>

              <Box 
                onDoubleClick={(e) => { e.stopPropagation(); openConfigDialog(node.id); }}
                sx={{ 
                  bgcolor: '#252538', borderRadius: 1, p: 1.5, fontSize: 11, color: '#a0a0b0',
                  cursor: 'pointer', transition: 'all 0.2s',
                  '&:hover': { bgcolor: '#2d2d44', color: '#e0e0e0' },
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Box>
                    <Typography sx={{ fontSize: 9, textTransform: 'uppercase', color: '#707090', mb: 0.5, fontWeight: 600 }}>
                      Configuration
                    </Typography>
                    {(() => {
                      const incomingSrcId = edges.find((c: any) => (c.target ?? c.to) === node.id)?.source ?? edges.find((c: any) => (c.target ?? c.to) === node.id)?.from;
                      const incomingNode = incomingSrcId ? nodes.find((n) => n.id === incomingSrcId) : undefined;
                      const incomingSample = incomingNode?.data?.sample?.[0] || incomingNode?.config?.sample?.[0];
                      const liveUpstreamFields = incomingSample && typeof incomingSample === 'object' ? Object.keys(incomingSample) : [];
                      const compVal = getComponentValidation(node, liveUpstreamFields);
                      if (!compVal.valid) {
                        return (
                          <Tooltip title={compVal.errors.join(' ? ')} arrow>
                            <Typography sx={{ fontSize: 10, color: '#ef4444', fontWeight: 700 }}>
                              ! Invalid ({compVal.errors[0]})
                            </Typography>
                          </Tooltip>
                        );
                      }
                      if (compVal.warnings && compVal.warnings.length > 0) {
                        return (
                          <Tooltip title={compVal.warnings.join(' ? ')} arrow>
                            <Typography sx={{ fontSize: 10, color: '#fbbf24', fontWeight: 600 }}>
                              ? {compVal.warnings[0]}
                            </Typography>
                          </Tooltip>
                        );
                      }
                      return hasConfig ? (
                        <Typography sx={{ fontSize: 10, color: '#22c55e' }}>? Configured</Typography>
                      ) : (
                        <Typography sx={{ fontSize: 10 }}>Double-click to configure</Typography>
                      );
                    })()}
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Tooltip title={expandedCardIds[node.id] ? 'Show / Hide fields' : 'Show / Hide fields'} arrow>
                      <IconButton
                        size="small"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextOpen = !expandedCardIds[node.id];
                          setExpandedCardIds((prev) => ({ ...prev, [node.id]: nextOpen }));
                          const cId = node.config?.connectorId || node.config?.connector_id;
                          if (nextOpen && cId && !connectorFieldsCache[cId]) {
                            fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(cId)}?limit=1`)
                              .then((r) => (r.ok ? r.json() : null))
                              .then((prevData) => {
                                const rows = prevData?.rows || prevData?.records || prevData?.sample || [];
                                const first = Array.isArray(rows) ? rows[0] : rows;
                                if (first && typeof first === 'object') {
                                  setConnectorFieldsCache((cPrev) => ({ ...cPrev, [cId]: Object.keys(first) }));
                                }
                              })
                              .catch(() => {});
                          }
                        }}
                        sx={{ color: expandedCardIds[node.id] ? '#22c55e' : '#94a3b8', p: 0.25, '&:hover': { bgcolor: 'rgba(99,102,241,0.18)' } }}
                      >
                        {expandedCardIds[node.id] ? <ExpandLess sx={{ fontSize: 16 }} /> : <ExpandMore sx={{ fontSize: 16 }} />}
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Double-click to open settings" arrow>
                      <Settings sx={{ fontSize: 16, color: '#6366f1' }} />
                    </Tooltip>
                  </Box>
                </Box>
              </Box>

              {expandedCardIds[node.id] && (() => {
                const cfg = node.config || {};
                const inEdge = edges.find((e) => e.target === node.id);
                const upNode = inEdge ? nodes.find((n) => n.id === inEdge.source) : null;

                const extractFieldsFromCfg = (c: any, targetSet: Set<string>, nType?: string) => {
                  (c.parsed_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name; if (n) targetSet.add(String(n)); });
                  if ((nType === 'vector-source' || nType === 'vector-target') && targetSet.size === 0 && (c.collection || c.vector_column || c.connector_id)) {
                    targetSet.add(String(c.id_column || 'id'));
                    const vCol = String(c.vector_column || 'embedding');
                    targetSet.add(c.dimensions ? `${vCol} (${c.dimensions}D)` : vCol);
                  }
                  (c.selected_fields || []).forEach((f: any) => f && targetSet.add(String(f)));
                  (c.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) targetSet.add(String(n)); });
                  (c.output_mappings || []).forEach((m: any) => { const n = m?.output || m?.target || m?.to || m?.field; if (n) targetSet.add(String(n)); });
                  (c.external_api_fields || []).forEach((f: any) => f && targetSet.add(String(f)));
                  (c.external_output_mappings || []).forEach((m: any) => m?.field && targetSet.add(String(m.field)));
                  const cid = c.connectorId || c.connector_id;
                  if (targetSet.size === 0 && cid && Array.isArray(connectorFieldsCache[cid])) {
                    connectorFieldsCache[cid].forEach((k) => targetSet.add(k));
                  }
                  const rawSample = c.input_sample || c.sample_message || c.sample_data;
                  if (typeof rawSample === 'string' && rawSample.trim()) {
                    try {
                      const parsed = JSON.parse(rawSample);
                      const first = Array.isArray(parsed) ? parsed[0] : parsed;
                      if (first && typeof first === 'object') Object.keys(first).forEach((k) => targetSet.add(k));
                    } catch {}
                  } else if (Array.isArray(rawSample) && rawSample[0] && typeof rawSample[0] === 'object') {
                    Object.keys(rawSample[0]).forEach((k) => targetSet.add(k));
                  }
                };

                const inSet = new Set<string>();
                const hasUpstreamFields = Boolean(upNode && !String(upNode.type || '').includes('trigger') && !String(node.type || '').endsWith('-source'));
                if (hasUpstreamFields && upNode) {
                  const uCfg = upNode.config || {};
                  if (upNode.type === 'data-transform') {
                    (uCfg.output_mappings || []).forEach((m: any) => { const n = m?.output || m?.target || m?.to || m?.field; if (n) inSet.add(String(n)); });
                    (uCfg.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) inSet.add(String(n)); });
                  } else if (Array.isArray(uCfg.output_fields)) {
                    uCfg.output_fields.forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) inSet.add(String(n)); });
                  } else if (Array.isArray(uCfg.selected_fields)) {
                    uCfg.selected_fields.forEach((f: any) => f && inSet.add(String(f)));
                  } else if (upNode.type === 'vectorvault-projector') {
                    const pTgtDims = cfg.dimensions;
                    const pVecCol = String(cfg.vector_column || 'embedding');
                    inSet.add(String(cfg.id_column || 'id'));
                    inSet.add(pTgtDims ? `${pVecCol} (${pTgtDims}D)` : `${pVecCol} (projected)`);
                  } else {
                    extractFieldsFromCfg(uCfg, inSet, upNode?.type);
                  }
                  if (node.type === 'vector-target') {
                    extractFieldsFromCfg(cfg, inSet, node.type);
                  }
                } else {
                  extractFieldsFromCfg(cfg, inSet, node.type);
                }

                const outSet = new Set<string>();
                if (node.type === 'vectorvault-projector') {
                  const outEdge = edges.find((e) => e.source === node.id);
                  const downNode = outEdge ? nodes.find((n) => n.id === outEdge.target) : null;
                  const tgtDims = downNode?.config?.dimensions;
                  const outVecCol = String(downNode?.config?.vector_column || 'embedding');
                  inSet.forEach((f) => { if (!f.startsWith(outVecCol + ' (')) outSet.add(f); });
                  outSet.add(tgtDims ? `${outVecCol} (${tgtDims}D)` : `${outVecCol} (projected)`);
                } else if (node.type === 'data-transform') {
                  const activeMaps = (cfg.output_mappings || []).filter((m: any) => m?.output || m?.target || m?.to || m?.field);
                  if (activeMaps.length > 0) {
                    activeMaps.forEach((m: any) => { const n = m?.output || m?.target || m?.to || m?.field; if (n) outSet.add(String(n)); });
                  } else {
                    (cfg.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) outSet.add(String(n)); });
                  }
                } else if (node.type === 'file-target') {
                  if (cfg.split_by && cfg.split_by !== '__split__') outSet.add(String(cfg.split_by));
                } else if (Array.isArray(cfg.output_fields)) {
                  cfg.output_fields.forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) outSet.add(String(n)); });
                } else if (Array.isArray(cfg.selected_fields)) {
                  cfg.selected_fields.forEach((f: any) => f && outSet.add(String(f)));
                } else {
                  inSet.forEach((f) => outSet.add(f));
                  (cfg.external_output_mappings || []).forEach((m: any) => m?.field && outSet.add(String(m.field)));
                }

                const allFields = Array.from(new Set<string>([...Array.from(inSet), ...Array.from(outSet)]));

                const isSourceNode = !hasUpstreamFields;

                const toggleInField = (fieldName: string) => {
                  const curIn: string[] = Array.isArray(cfg.in_fields) ? cfg.in_fields : Array.from(inSet);
                  const turningOff = curIn.includes(fieldName);
                  const nextIn = turningOff ? curIn.filter((x) => x !== fieldName) : [...curIn, fieldName];

                  if (turningOff && isSourceNode) {
                    const curOut: string[] = Array.isArray(cfg.output_fields) ? cfg.output_fields : Array.from(outSet);
                    const nextOut = curOut.filter((x) => x !== fieldName);
                    setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, config: { ...n.config, in_fields: nextIn, output_fields: nextOut, selected_fields: nextOut } } : n)));
                  } else {
                    setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, config: { ...n.config, in_fields: nextIn } } : n)));
                  }
                };

                const toggleOutField = (fieldName: string) => {
                  if (node.type === 'data-transform') {
                    const curMaps: any[] = Array.isArray(cfg.output_mappings) ? cfg.output_mappings : [];
                    const exists = curMaps.some((m) => (m?.output || m?.target) === fieldName);
                    const nextMaps = exists ? curMaps.filter((m) => (m?.output || m?.target) !== fieldName) : [...curMaps, { source: fieldName, target: fieldName, output: fieldName }];
                    setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, config: { ...n.config, output_mappings: nextMaps } } : n)));
                  } else {
                    const curOut: string[] = Array.isArray(cfg.output_fields) ? cfg.output_fields : Array.from(outSet);
                    const turningOn = !curOut.includes(fieldName);
                    const nextOut = turningOn ? [...curOut, fieldName] : curOut.filter((x) => x !== fieldName);
                    const curIn: string[] = Array.isArray(cfg.in_fields) ? cfg.in_fields : Array.from(inSet);
                    const nextIn = turningOn && isSourceNode && !curIn.includes(fieldName) ? [...curIn, fieldName] : curIn;
                    setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, config: { ...n.config, in_fields: nextIn, output_fields: nextOut, selected_fields: nextOut } } : n)));
                  }
                };

                return (
                  <Box
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    sx={{ mt: 1.25, bgcolor: '#141424', border: '1px solid #32324e', borderRadius: 1.25, overflow: 'hidden', cursor: 'default' }}
                  >
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 34px 38px', px: 1, py: 0.6, bgcolor: '#1e1e34', borderBottom: '1px solid #32324e' }}>
                      <Typography sx={{ fontSize: 10, fontWeight: 700, color: '#a5b4fc' }}>FieldName</Typography>
                      <Typography sx={{ fontSize: 10, fontWeight: 700, color: '#22c55e', textAlign: 'center' }}>In</Typography>
                      <Typography sx={{ fontSize: 10, fontWeight: 700, color: '#f59e0b', textAlign: 'center' }}>Out</Typography>
                    </Box>
                    {allFields.length === 0 ? (
                      <Typography sx={{ fontSize: 10, color: '#707090', p: 1, textAlign: 'center' }}>No fields detected yet</Typography>
                    ) : (
                      <Box sx={{ maxHeight: 170, overflowY: 'auto' }}>
                        {(node.type === 'document-embedder'
                          ? Array.from(new Set(['id', 'embed', 'metadata', ...allFields]))
                          : allFields
                        ).map((fn) => {
                          const isEmbedder = node.type === 'document-embedder';
                          const isTargetOut = fn === 'id' || fn === 'embed' || fn === 'metadata';
                          const hasExplicitIn = Array.isArray(cfg.in_fields) && cfg.in_fields.length > 0;
                          const isIn = isEmbedder
                            ? (allFields.includes(fn) && (hasExplicitIn ? cfg.in_fields.includes(fn) : inSet.has(fn)))
                            : (isSourceNode ? ((hasExplicitIn ? cfg.in_fields.includes(fn) : inSet.has(fn)) || outSet.has(fn)) : (hasExplicitIn ? cfg.in_fields.includes(fn) : inSet.has(fn)));
                          const isOut = isEmbedder ? isTargetOut : outSet.has(fn);
                          return (
                            <Box key={fn} sx={{ display: 'grid', gridTemplateColumns: '1fr 34px 38px', alignItems: 'center', px: 1, py: 0.4, borderBottom: '1px solid rgba(50,50,78,0.45)', '&:hover': { bgcolor: 'rgba(99,102,241,0.08)' } }}>
                              <Typography title={fn} sx={{ fontSize: 10.5, color: '#e2e8f0', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fn}</Typography>
                              <Box sx={{ display: 'flex', justifyContent: 'center' }}><input type="checkbox" checked={isIn} disabled={isEmbedder && !allFields.includes(fn)} onChange={() => toggleInField(fn)} style={{ accentColor: '#22c55e', cursor: 'pointer', width: 13, height: 13 }} /></Box>
                              <Box sx={{ display: 'flex', justifyContent: 'center' }}><input type="checkbox" checked={isOut} disabled={isEmbedder} onChange={() => toggleOutField(fn)} style={{ accentColor: '#f59e0b', cursor: 'pointer', width: 13, height: 13 }} /></Box>
                            </Box>
                          );
                        })}
                      </Box>
                    )}
                  </Box>
                );
              })()}
            </Paper>
          );
        })}
      </Box>


      {/* Config Dialog */}
      <Dialog 
        open={configDialogOpen} 
        onClose={closeConfigDialog}
        maxWidth={isDialogMaximized ? false : "md"}
        fullWidth
        fullScreen={isDialogMaximized}
        PaperProps={{
          sx: {
            bgcolor: '#1e1e32',
            color: '#e0e0e0',
            border: isDialogMaximized ? 'none' : '1px solid #4a4a6a',
            overflow: 'hidden',
            ...(isDialogMaximized && {
              margin: 2,
              borderRadius: 2,
              maxHeight: 'calc(100vh - 32px)',
              maxWidth: 'calc(100vw - 32px)',
            })
          }
        }}
      >
        {configNode && configComponent && (
          (configNode.type === 'file-source' || configNode.type === 'rdb-source') ? (
            <SourceNodeDialog
              node={configNode}
              component={configComponent}
              onSave={(config) => {
                setNodes(prev => prev.map(n =>
                  n.id === configNodeId ? { ...n, config } : n
                ));
                closeConfigDialog();
              }}
              onClose={() => {
                setIsDialogMaximized(false);
                closeConfigDialog();
              }}
            />
          ) : configNode.type === 'data-transform' ? (
            <TransformDataDialog
              node={configNode}
              mode="transform" 
              upstreamNode={(() => {
                const inEdge = edges.find(e => e.target === configNode.id);
                return inEdge ? nodes.find(n => n.id === inEdge.source) : undefined;
              })()}
              component={configComponent}
              flowVariables={flowVariables}
              isMaximized={isDialogMaximized}
              onToggleMaximize={() => setIsDialogMaximized(!isDialogMaximized)}
              onSave={(config) => {
                setNodes(prev => prev.map(n => 
                  n.id === configNodeId ? { ...n, config } : n
                ));
                closeConfigDialog();
              }}
              onClose={() => {
                setIsDialogMaximized(false);
                closeConfigDialog();
              }}
            />
          ) : (
            <ApiRequestDialog
              node={configNode}
              component={configComponent}
              flowVariables={flowVariables}
              inputNode={findLinkedVectorNode(configNode.id, nodes, edges, 'input')}
              outputNode={findLinkedVectorNode(configNode.id, nodes, edges, 'output')}
              upstreamNode={(() => {
                const inEdge = edges.find(e => e.target === configNode.id);
                return inEdge ? (nodes.find(n => n.id === inEdge.source) || null) : null;
              })()}
              upstreamNodes={edges
                .filter(e => e.target === configNode.id)
                .map(e => nodes.find(n => n.id === e.source))
                .filter((n): n is WorkflowNode => Boolean(n))}
              onSave={(config) => {
                setNodes(prev => prev.map(n => 
                  n.id === configNodeId ? { ...n, config } : n
                ));
                if (configNode?.type === 'merge') {
                  const chosen = Object.keys(config).filter(k => /^merge_fields_[0-9]+$/.test(k))
                    .flatMap(k => String(config[k] || '').split(',').map(s => s.trim()).filter(Boolean));
                  if (chosen.length > 0) {
                    const uniq = Array.from(new Set(chosen));
                    setNodes(prev => prev.map(n => n.id === configNodeId ? { ...n, config: { ...config, output_fields: uniq, selected_fields: uniq } } : n));
                  }
                }
                // Auto-add ApiResult variable if it doesn't exist (for Internal API)
                if (config.api_mode === 'Internal API') {
                  setFlowVariables(prev => {
                    const exists = prev.some(v => v.name === 'ApiResult');
                    if (!exists) {
                      return [...prev, { name: 'ApiResult', type: 'json', defaultValue: '' }];
                    }
                    return prev;
                  });
                }
                closeConfigDialog();
              }}
              onClose={closeConfigDialog}
              connectorFieldsCache={connectorFieldsCache}
          />
          )
        )}
      </Dialog>

      {/* Edge Condition Config Dialog */}
      <Dialog 
        open={edgeConfigDialogOpen} 
        onClose={() => { setEdgeConfigDialogOpen(false); setEditingEdge(null); }}
        maxWidth="sm"
        fullWidth
        PaperProps={{
          sx: {
            bgcolor: '#1a1a2e', color: '#e0e0e0',
            border: '1px solid #3d3d54', borderRadius: 2,
          }
        }}
      >
        <Box sx={{ p: 3 }}>
          <Typography sx={{ fontSize: 18, fontWeight: 600, mb: 3, display: 'flex', alignItems: 'center', gap: 1 }}>
            🔗 Transition condition
          </Typography>
          
          {editingEdge && (
            <>
              <Typography sx={{ fontSize: 12, color: '#707090', mb: 2 }}>
                Connection from: {nodes.find(n => n.id === editingEdge.source)?.config?.template_name || editingEdge.source} 
                → to: {nodes.find(n => n.id === editingEdge.target)?.config?.template_name || editingEdge.target}
              </Typography>

              <FormControl fullWidth sx={{ mb: 2 }}>
                <Typography sx={{ fontSize: 12, color: '#a0a0c0', mb: 0.5 }}>Condition type</Typography>
                <Select
                  value={editingEdge.conditionType || 'always'}
                  onChange={(e) => setEditingEdge({ ...editingEdge, conditionType: e.target.value as any })}
                  sx={{
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                    '& .MuiSelect-icon': { color: '#707090' },
                  }}
                  MenuProps={{
                    PaperProps: { sx: { bgcolor: '#1a1a2e', border: '1px solid #3d3d54' } }
                  }}
                >
                  <MenuItem value="always" sx={{ color: '#e0e0e0' }}>Always (no condition)</MenuItem>
                  <MenuItem value="if_true" sx={{ color: '#e0e0e0' }}>If TRUE</MenuItem>
                  <MenuItem value="if_false" sx={{ color: '#e0e0e0' }}>If FALSE</MenuItem>
                  <MenuItem value="equals" sx={{ color: '#e0e0e0' }}>equals...</MenuItem>
                  <MenuItem value="not_equals" sx={{ color: '#e0e0e0' }}>not equal to...</MenuItem>
                  <MenuItem value="greater" sx={{ color: '#e0e0e0' }}>greater than...</MenuItem>
                  <MenuItem value="less" sx={{ color: '#e0e0e0' }}>less than...</MenuItem>
                  <MenuItem value="contains" sx={{ color: '#e0e0e0' }}>contains...</MenuItem>
                </Select>
              </FormControl>

              {editingEdge.conditionType && editingEdge.conditionType !== 'always' && (
                <>
                  <FormControl fullWidth sx={{ mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#a0a0c0', mb: 0.5 }}>Variable to check</Typography>
                    <Select
                      value={editingEdge.conditionVariable || ''}
                      onChange={(e) => setEditingEdge({ ...editingEdge, conditionVariable: e.target.value })}
                      sx={{
                        bgcolor: '#252538', color: '#e0e0e0',
                        '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                        '& .MuiSelect-icon': { color: '#707090' },
                      }}
                      MenuProps={{
                        PaperProps: { sx: { bgcolor: '#1a1a2e', border: '1px solid #3d3d54' } }
                      }}
                    >
                      <MenuItem value="" sx={{ color: '#707090' }}>Select variable...</MenuItem>
                      {flowVariables.map(v => (
                        <MenuItem key={v.name} value={v.name} sx={{ color: '#e0e0e0' }}>
                          {v.name} ({v.type})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>

                  {['equals', 'not_equals', 'greater', 'less', 'contains'].includes(editingEdge.conditionType) && (
                    <TextField
                      fullWidth
                      placeholder="Value to compare"
                      value={editingEdge.conditionValue || ''}
                      onChange={(e) => setEditingEdge({ ...editingEdge, conditionValue: e.target.value })}
                      sx={{
                        mb: 2,
                        '& .MuiOutlinedInput-root': {
                          bgcolor: '#252538', color: '#e0e0e0',
                          '& fieldset': { borderColor: '#3d3d54' },
                        },
                        '& .MuiOutlinedInput-input': { color: '#e0e0e0' },
                      }}
                    />
                  )}
                </>
              )}

              <TextField
                fullWidth
                placeholder="Label (optional)"
                value={editingEdge.label || ''}
                onChange={(e) => setEditingEdge({ ...editingEdge, label: e.target.value })}
                sx={{
                  mb: 3,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& fieldset': { borderColor: '#3d3d54' },
                  },
                  '& .MuiOutlinedInput-input': { color: '#e0e0e0' },
                }}
              />

              <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                <Button 
                  variant="outlined" 
                  onClick={() => { setEdgeConfigDialogOpen(false); setEditingEdge(null); }}
                  sx={{ color: '#a0a0c0', borderColor: '#3d3d54' }}
                >
                  Cancel
                </Button>
                <Button 
                  variant="contained" 
                  onClick={saveEdgeConfig}
                  sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
                >
                  Save
                </Button>
              </Box>
            </>
          )}
        </Box>
      </Dialog>

      <VariablesManagerDialog
        open={varManagerOpen}
        onClose={() => setVarManagerOpen(false)}
        scope={variableScope}
        onScopeChange={setVariableScope}
        workflowTitle={selectedFlow?.flow_name || 'All Saved Workflows'}
        workflowVars={(() => {
          if (selectedFlow) return flowVariables as ManagedVariable[];
          const seen = new Map<string, ManagedVariable>();
          for (const fl of flows) {
            let vList: any = fl.variables;
            while (typeof vList === 'string') { try { vList = JSON.parse(vList); } catch { vList = []; } }
            if (Array.isArray(vList)) {
              for (const v of vList) {
                if (v && v.name && !seen.has(v.name)) seen.set(v.name, v);
              }
            }
          }
          return Array.from(seen.values());
        })()}
        globalVars={globalVariables as ManagedVariable[]}
        variableUsage={(() => {
          const out: Record<string, Array<{ flow_id: number; flow_name: string; nodes: string[] }>> = { ...variableUsage };
          const allNames = new Set<string>([
            ...flowVariables.map((v) => v.name),
            ...globalVariables.map((v) => v.name),
            ...flows.flatMap((fl) => {
              let vList: any = fl.variables;
              while (typeof vList === 'string') { try { vList = JSON.parse(vList); } catch { vList = []; } }
              return Array.isArray(vList) ? vList.map((v: any) => v?.name).filter(Boolean) : [];
            }),
          ]);
          allNames.forEach((vName) => {
            if (out[vName] && out[vName].length > 0) return;
            out[vName] = flows.flatMap((fl) => {
              let st: any = fl.states;
              while (typeof st === 'string') { try { st = JSON.parse(st); } catch { st = []; } }
              if (!Array.isArray(st)) return [];
              const hitNodes = st.filter((nd: any) => {
                if (!nd) return false;
                const s = JSON.stringify(nd);
                return s.includes(`global.${vName}`) || s.includes(`vars.${vName}`) || s.includes(`{{${vName}}}`) || s.includes(`"{{ ${vName} }}"`) || s.includes(`"${vName}"`);
              }).map((nd: any) => nd?.data?.label || nd?.data?.nodeType || nd?.type || 'Node');
              return hitNodes.length > 0 ? [{ flow_id: fl.id, flow_name: fl.flow_name, nodes: Array.from(new Set(hitNodes)) }] : [];
            });
          });
          return out;
        })()}
        onAdd={async (sc, item) => {
          if (sc === 'global') {
            const next = [...globalVariables, item];
            setGlobalVariables(next);
            await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
          } else {
            setFlowVariables([...flowVariables, item]);
          }
        }}
        onUpdate={async (sc, oldName, item) => {
          if (sc === 'global') {
            const next = globalVariables.map((v) => (v.name === oldName ? item : v));
            setGlobalVariables(next);
            await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
          } else {
            setFlowVariables(flowVariables.map((v) => (v.name === oldName ? item : v)));
          }
        }}
        onDelete={async (sc, name) => {
          if (sc === 'global') {
            const next = globalVariables.filter((v) => v.name !== name);
            setGlobalVariables(next);
            await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
          } else {
            setFlowVariables(flowVariables.filter((v) => v.name !== name));
          }
        }}
        onOpenFlow={(flowId) => {
          const target = flows.find((f) => f.id === flowId);
          if (target) loadFlow(target);
        }}
      />
      <Dialog open={wfPropsOpen} onClose={() => setWfPropsOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#f1f5f9', border: '1px solid #3d3d54' } }}>
        <DialogTitle sx={{ fontWeight: 700, borderBottom: '1px solid #2d2d44', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Workflow Properties {selectedFlow ? `- ${selectedFlow.flow_name}` : ''}</span>
          <IconButton size="small" onClick={() => setWfPropsOpen(false)} sx={{ color: '#94a3b8' }}><Close /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ p: 0, display: 'flex', minHeight: 320 }}>
          <Box sx={{ width: 195, borderRight: '1px solid #2d2d44', p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.5, bgcolor: '#171726' }}>
            <Button fullWidth onClick={() => setWfPropsTab('logging')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'logging' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'logging' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>Execution Logs & Level</Button>
            <Button fullWidth onClick={() => setWfPropsTab('general')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'general' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'general' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>General & Future Options</Button>
          </Box>
          <Box sx={{ flex: 1, p: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {wfPropsTab === 'logging' ? (
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Execution Log Storage</Typography>
                <FormControl fullWidth size="small">
                  <Select value={wfProperties.logging.storage_target} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, storage_target: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                    <MenuItem value="database">PostgreSQL Execution History (Database)</MenuItem>
                    <MenuItem value="file">Local JSONL File on Server</MenuItem>
                    <MenuItem value="both">Both Database & Local File</MenuItem>
                    <MenuItem value="none">Do Not Persist Logs (Memory Only)</MenuItem>
                  </Select>
                </FormControl>
                {(wfProperties.logging.storage_target === 'file' || wfProperties.logging.storage_target === 'both') && (
                  <TextField label="Log File Path" size="small" fullWidth value={wfProperties.logging.file_path} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, file_path: e.target.value } }))} InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }} InputLabelProps={{ sx: { color: '#94a3b8' } }} />
                )}
                <Divider sx={{ borderColor: '#2d2d44' }} />
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Component Log Level Policy</Typography>
                <FormControl fullWidth size="small">
                  <Select value={wfProperties.logging.override_mode} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, override_mode: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                    <MenuItem value="component">Use Component-Level Settings (No Override)</MenuItem>
                    <MenuItem value="override">Override All Components in This Workflow</MenuItem>
                  </Select>
                </FormControl>
                {wfProperties.logging.override_mode === 'override' && (
                  <FormControl fullWidth size="small">
                    <InputLabel sx={{ color: '#94a3b8' }}>Workflow Override Log Level</InputLabel>
                    <Select label="Workflow Override Log Level" value={wfProperties.logging.level} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, level: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                      <MenuItem value="off">Off (Disable Component Logging)</MenuItem>
                      <MenuItem value="error">Errors Only</MenuItem>
                      <MenuItem value="normal">Normal (Standard Summary)</MenuItem>
                      <MenuItem value="verbose">Verbose (Full Payload Diagnostics)</MenuItem>
                    </Select>
                  </FormControl>
                )}
              </>
            ) : (
              <Typography variant="body2" sx={{ color: '#94a3b8' }}>Stored in JSONB per workflow - ready for future timeouts, retry policies, and failure alerts.</Typography>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44' }}>
          <Button onClick={() => setWfPropsOpen(false)} sx={{ color: '#94a3b8' }}>Close</Button>
          <Button variant="contained" onClick={async () => { setWfPropsOpen(false); if (selectedFlow) { await saveCurrentFlow(); } else { showToast('Properties applied - click Save after naming the workflow', 'info'); } }} sx={{ bgcolor: '#6366f1' }}>Apply & Save</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}