import { ExcludeSelectorsInput } from './ExcludeSelectorsInput';
import ComponentHelpButton from './ComponentHelpButton';
import JsonStructureBuilderDialog from './JsonStructureBuilderDialog';
import FirecrawlSampleWizard from './FirecrawlSampleWizard';
import SearchApiSamplePreview from './SearchApiSamplePreview';
import SearchQueryExpressionDialog from './SearchQueryExpressionDialog';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Box, Typography, TextField, Button, Paper, IconButton, Dialog, DialogTitle, DialogContent, DialogActions,
  Tabs, Tab, Select, MenuItem, FormControl, Chip, CircularProgress, Switch, Divider, Tooltip, InputLabel,
  Radio, RadioGroup, FormControlLabel, Checkbox,
} from '@mui/material';
import {
  Delete, Edit, Check, Download, AccountTree, Tune, ExpandMore, ExpandLess, PlayArrow, Search, Settings,
  Close, Refresh, Add, DataObject, FolderOpen, Send, Code, ViewModule, Storage, Message, InsertDriveFile,
  ChevronLeft, ChevronRight, Functions, Input, Output, KeyboardArrowUp, KeyboardArrowDown,
  Home as HomeIcon, Language as LanguageIcon,
} from '@mui/icons-material';
import { confirmDialog, promptDialog, showToast } from '../UiDialogProvider';
import { StartScheduleTab } from './StartScheduleTab';
import { LoopStartConfigPanel } from './LoopStartConfigPanel';
import { WebhookTriggerConfigPanel } from './WebhookTriggerConfigPanel';
import { EventTriggerConfigPanel } from './EventTriggerConfigPanel';
import { ManagedVariable } from './VariablesManagerDialog';
import { FieldMapperEditor } from './FieldMapperEditor';
import { DocumentEmbedderFieldsTab } from './DocumentEmbedderFieldsTab';
import { DocumentEmbedderMappingTab } from './DocumentEmbedderMappingTab';
import { componentRegistry, categories, getComponent } from './index';
import { getComponentValidation, isComponentValid } from './componentValidation';
import ConnectorSelect from './ConnectorSelect';
import { API_BASE_URL } from '../../config';
import { useLabels } from '../../contexts/LabelsContext';
import { Connector, connectorsApi, providerInfo } from '../../lib/connectors';
import { EmbeddingModel, modelsApi } from '../../lib/models';
import ModelSelect from './ModelSelect';
import FolderPickerDialog from './FolderPickerDialog';
import type { LinkedNodeSide } from './types';

export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  config: Record<string, any>;
}

export interface FlowVariable {
  name: string;
  type: 'string' | 'int' | 'float' | 'boolean' | 'date' | 'json' | 'array';
  defaultValue: string;
  currentValue?: string;
}

// Inline API Request Dialog Component with Full Features
const FirecrawlLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M12.5 2.2C12.5 2.2 17.8 6.4 17.8 12.1C17.8 15.6 15.3 18.4 12 18.4C8.7 18.4 6.2 15.6 6.2 12.1C6.2 10.2 7.1 8.3 8.1 7.1C8.1 7.1 8.2 9.2 9.6 9.6C9.1 7.1 10.6 4.1 12.5 2.2Z" fill="#FB923C" stroke="#FFF7ED" strokeWidth="1.3" strokeLinejoin="round"/>
    <path d="M12.1 10.4C12.1 10.4 14.3 12.2 14.3 14.4C14.3 15.8 13.2 16.9 11.9 16.9C10.6 16.9 9.6 15.8 9.6 14.4C9.6 13.4 10.3 12.2 12.1 10.4Z" fill="#FEF08A"/>
    <path d="M4.2 13.5H6.3M17.7 13.5H19.8M5.2 17.5L7.1 16.3M18.8 17.5L16.9 16.3M7.5 20.6L9.1 18.4M16.5 20.6L14.9 18.4" stroke="#FDBA74" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

const ChromeExtLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M13 3a2 2 0 0 1 2 2v1h3a2 2 0 0 1 2 2v3h-1a2 2 0 0 0 0 4h1v3a2 2 0 0 1-2 2h-3v-1a2 2 0 0 0-4 0v1H8a2 2 0 0 1-2-2v-3h1a2 2 0 0 0 0-4H6V8a2 2 0 0 1 2-2h3V5a2 2 0 0 1 2-2Z" fill="#38BDF8" fillOpacity="0.25" stroke="#BAE6FD" strokeWidth="1.5" strokeLinejoin="round"/>
    <circle cx="13" cy="12" r="2.2" fill="#E0F2FE"/>
  </svg>
);

const WebAgentLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <rect x="4" y="6" width="16" height="12" rx="3.5" fill="#34D399" fillOpacity="0.25" stroke="#A7F3D0" strokeWidth="1.5"/>
    <path d="M12 3v3M9 12h.01M15 12h.01" stroke="#ECFDF5" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M9.5 15c.8.7 4.2.7 5 0" stroke="#6EE7B7" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);

const SearchApiLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <circle cx="10.5" cy="10.5" r="5.8" fill="#818CF8" fillOpacity="0.28" stroke="#E0E7FF" strokeWidth="1.6"/>
    <path d="M15 15l4.8 4.8" stroke="#C7D2FE" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M10.5 7.8v5.4M7.8 10.5h5.4" stroke="#FDE047" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);

const _UnusedFirecrawlLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://w3.org" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M12.5 2.2C12.5 2.2 17.8 6.4 17.8 12.1C17.8 15.6 15.3 18.4 12 18.4C8.7 18.4 6.2 15.6 6.2 12.1C6.2 10.2 7.1 8.3 8.1 7.1C8.1 7.1 8.2 9.2 9.6 9.6C9.1 7.1 10.6 4.1 12.5 2.2Z" fill="#FB923C" stroke="#FFF7ED" strokeWidth="1.3" strokeLinejoin="round"/>
    <path d="M12.1 10.4C12.1 10.4 14.3 12.2 14.3 14.4C14.3 15.8 13.2 16.9 11.9 16.9C10.6 16.9 9.6 15.8 9.6 14.4C9.6 13.4 10.3 12.2 12.1 10.4Z" fill="#FEF08A"/>
    <path d="M4.2 13.5H6.3M17.7 13.5H19.8M5.2 17.5L7.1 16.3M18.8 17.5L16.9 16.3M7.5 20.6L9.1 18.4M16.5 20.6L14.9 18.4" stroke="#FDBA74" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

export default function ApiRequestDialog({ 
  node, 
  component, 
  flowVariables = [],
  inputNode = null,
  outputNode = null,
  upstreamNode = null,
  upstreamNodes = [],
  allNodes = [],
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
  allNodes?: WorkflowNode[];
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
  const [airtableTables, setAirtableTables] = useState<{ id: string; name: string; fields: string[] }[]>([]);
  const [loadingAirtableTables, setLoadingAirtableTables] = useState(false);
  const [airtableTablesError, setAirtableTablesError] = useState<string | null>(null);
  const [airtableFormulaOpen, setAirtableFormulaOpen] = useState(false);
  const [googleSheetsTabs, setGoogleSheetsTabs] = useState<{ id: string; name: string; fields: string[] }[]>([]);
  const [loadingGoogleSheetsTabs, setLoadingGoogleSheetsTabs] = useState(false);
  const [googleSheetsError, setGoogleSheetsError] = useState<string | null>(null);
  const isGmailSourceNode = node.type === 'gmail-source' || node.type === 'gmail';
  useEffect(() => {
    if (!isGmailSourceNode) return;
    const cols = ['id', 'subject', 'from', 'to', 'date', 'snippet', 'body', 'text'];
    setConfig((prev: any) => {
      if (Array.isArray(prev.output_fields) && prev.output_fields.length > 0) return prev;
      return { ...prev, output_fields: cols, in_fields: cols, selected_fields: cols };
    });
  }, [isGmailSourceNode]);
  const isGoogleSheetsNode = node.type === 'google-sheets-source' || node.type === 'google-sheets-target' || node.type === 'google-sheets';
  const fetchGoogleSheetsTabs = async (connId: string, sid?: string) => {
    if (!connId) { setGoogleSheetsTabs([]); setGoogleSheetsError(null); return; }
    setLoadingGoogleSheetsTabs(true); setGoogleSheetsError(null);
    try {
      const d = await connectorsApi.listGoogleSheetsTabs(connId, sid);
      const tabs = Array.isArray(d.sheets) ? d.sheets : [];
      setGoogleSheetsTabs(tabs);
      setConfig((prev: any) => {
        const chosenName = prev.sheet_name || d.default_sheet || tabs[0]?.name || '';
        const chosenTab = tabs.find((s: any) => s.name === chosenName) || tabs[0];
        const cols: string[] = Array.isArray(chosenTab?.fields) ? chosenTab.fields : [];
        const nextOut = cols.length > 0 ? Array.from(new Set(['_row_number', ...cols])) : prev.output_fields;
        const shouldSetOut = cols.length > 0 && (!Array.isArray(prev.output_fields) || prev.output_fields.length === 0);
        return { ...prev, ...(chosenName && !prev.sheet_name ? { sheet_name: chosenName } : {}), ...(shouldSetOut ? { output_fields: nextOut, in_fields: nextOut, selected_fields: nextOut } : {}) };
      });
    } catch (e: any) { setGoogleSheetsTabs([]); setGoogleSheetsError(e?.message || 'Failed to load worksheets'); }
    finally { setLoadingGoogleSheetsTabs(false); }
  };
  useEffect(() => { if (isGoogleSheetsNode) fetchGoogleSheetsTabs(String(config.connector_id || '').trim(), String(config.spreadsheet_id || '').trim()); }, [isGoogleSheetsNode, config.connector_id]);
  const isAirtableNode = node.type === 'airtable-source' || node.type === 'airtable-target' || node.type === 'airtable';
  const fetchAirtableTables = async (connId: string) => {
    if (!connId) { setAirtableTables([]); setAirtableTablesError(null); return; }
    setLoadingAirtableTables(true); setAirtableTablesError(null);
    try {
      const d = await connectorsApi.listAirtableTables(connId);
      const tbls = Array.isArray(d.tables) ? d.tables : [];
      setAirtableTables(tbls);
      setConfig((prev: any) => {
        const chosenName = prev.table_name || d.default_table || tbls[0]?.name || '';
        const chosenTbl = tbls.find((t: any) => t.name === chosenName) || tbls[0];
        const tblFields: string[] = Array.isArray(chosenTbl?.fields) ? chosenTbl.fields : [];
        const nextOut = tblFields.length > 0 ? Array.from(new Set(['id', 'createdTime', ...tblFields])) : prev.output_fields;
        const stale = Array.isArray(prev.output_fields) && prev.output_fields.includes('base_id') && prev.output_fields.includes('table_name');
        const shouldSetOut = tblFields.length > 0 && (!Array.isArray(prev.output_fields) || prev.output_fields.length === 0 || stale);
        return {
          ...prev,
          ...(chosenName && !prev.table_name ? { table_name: chosenName } : {}),
          ...(shouldSetOut ? { output_fields: nextOut, in_fields: nextOut, selected_fields: nextOut } : {}),
        };
      });
    } catch (e: any) { setAirtableTables([]); setAirtableTablesError(e?.message || 'Failed to load tables'); }
    finally { setLoadingAirtableTables(false); }
  };
  useEffect(() => { if (isAirtableNode) fetchAirtableTables(String(config.connector_id || '').trim()); }, [isAirtableNode, config.connector_id]);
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

  const hydrateWebhookFromRegistry = useCallback(async (apiKey: string, fallbackFlowKey?: string) => {
    if (!apiKey) return;
    try {
      let resolvedKey = apiKey;
      let r = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(resolvedKey)}`);
      if (!r.ok && r.status === 404 && fallbackFlowKey && fallbackFlowKey !== resolvedKey) {
        resolvedKey = fallbackFlowKey;
        r = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(resolvedKey)}`);
      }
      if (!r.ok) {
        if (r.status === 404) {
          setConfig((prev: Record<string, any>) => {
            const slug = String(prev.api_slug || '').trim();
            if (!slug) {
              return {
                ...prev,
                webhook_source: 'Create New Webhook',
                webhook_mode: 'Create New Webhook',
                existing_webhook_key: '',
                webhook_url: '',
                _deleted_from_registry: true,
              };
            }
            return { ...prev, existing_webhook_key: '', _deleted_from_registry: true };
          });
        }
        return;
      }
      const detail = await r.json();
      let pObj: any = detail.request_params || {};
      while (typeof pObj === 'string') {
        try { pObj = JSON.parse(pObj); } catch { break; }
      }
      const detEp = detail.endpoint || '';
      const detSlug = pObj.slug || (detEp.startsWith('/custom-apis/hooks/') ? detEp.replace('/custom-apis/hooks/', '') : '');
      const detUrl = detEp ? (detEp.startsWith('http') ? detEp : `${API_BASE_URL}${detEp}`) : '';
      let detSchema = '';
      if (typeof pObj.payload_schema === 'string' && pObj.payload_schema.trim()) {
        detSchema = pObj.payload_schema;
      } else if (pObj && typeof pObj === 'object') {
        const cleanObj = { ...pObj };
        delete cleanObj.flow_id; delete cleanObj.slug; delete cleanObj.auth_type;
        delete cleanObj.auth_header; delete cleanObj.auth_secret; delete cleanObj.allowed_methods;
        if (Object.keys(cleanObj).length > 0) detSchema = JSON.stringify(cleanObj, null, 2);
      }
      setConfig((prev: Record<string, any>) => ({
        ...prev,
        webhook_source: 'Use Existing Webhook',
          webhook_mode: 'Use Existing Webhook',
          _deleted_from_registry: false,
        existing_webhook_key: resolvedKey,
        api_slug: detSlug || prev.api_slug || '',
        webhook_url: detUrl || prev.webhook_url || '',
        ...(detSchema ? { payload_schema: detSchema } : {}),
        auth_type: pObj.auth_type || prev.auth_type || 'None',
        auth_header: pObj.auth_header || prev.auth_header || '',
        auth_secret: pObj.auth_secret || prev.auth_secret || '',
        allowed_methods: pObj.allowed_methods || (detail.method === 'GET' ? 'POST and GET' : 'POST only'),
      }));
    } catch {}
  }, []);

  useEffect(() => {
    if (node.type === 'api-request' || node.type === 'trigger-webhook') {
      fetchApis();
    }
    if (node.type === 'trigger-webhook') {
      const flowKey = node.config?.flow_id ? `webhook_flow_${node.config.flow_id}` : '';
      const knownKey = node.config?.existing_webhook_key || flowKey;
      if (knownKey) {
        setConfig((prev: Record<string, any>) => ({ ...prev, webhook_source: 'Use Existing Webhook',
          webhook_mode: 'Use Existing Webhook',
          _deleted_from_registry: false, existing_webhook_key: knownKey }));
        hydrateWebhookFromRegistry(knownKey, flowKey);
      }
    }
  }, [node.type, hydrateWebhookFromRegistry]);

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
        const clean = (Array.isArray(data.fields) ? data.fields : [])
          .map((f: string) => String(f || '').replace(/^\[\]\./, '').trim())
          .filter(Boolean);
        setApiFields(clean);
        setConfig((prev: Record<string, any>) => {
          const prevSel = Array.isArray(prev.selected_fields) && prev.selected_fields.length > 0
            ? prev.selected_fields.filter((x: string) => clean.includes(x))
            : [];
          const nextSel = prevSel.length > 0 ? prevSel : clean;
          return {
            ...prev,
            output_fields: nextSel,
            selected_fields: nextSel,
            in_fields: clean,
            parsed_fields: clean.map((name: string) => ({ name, type: 'string', sample: '' })),
          };
        });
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
  const [samplingComponent, setSamplingComponent] = useState(false);
  const [sampleFeedback, setSampleFeedback] = useState<{
    ok: boolean; message: string; fields: string[]; rawMarkdown?: string; rawHtml?: string;
    detectedSelectors?: { selector: string; count: number }[]; results?: any[]; rawData?: Record<string, any>;
  } | null>(null);
  const [wizardTab, setWizardTab] = useState<'rules' | 'expected'>('rules');
  const [activeStudioField, setActiveStudioField] = useState<string | null>(null);
  const isFirecrawl = [node?.type, (component as any)?.component_type, (component as any)?.type, (component as any)?.name].some((v) => String(v || '').toLowerCase().includes('firecrawl'));
  const upstreamScrapeConnId = String(config?.connector_id || '').trim();
  const [upstreamScrapeConn, setUpstreamScrapeConn] = useState<any>(null);
  const [lastConnectorId, setLastConnectorId] = useState<string>(upstreamScrapeConnId);
  useEffect(() => {
    if (!isFirecrawl) return;
    if (upstreamScrapeConnId !== lastConnectorId) {
      setLastConnectorId(upstreamScrapeConnId);
      setConfig((prev: Record<string, any>) => ({ ...prev, path: '', url: '' }));
    }
  }, [isFirecrawl, upstreamScrapeConnId, lastConnectorId]);
  useEffect(() => {
    if (!isFirecrawl || !upstreamScrapeConnId) {
      setUpstreamScrapeConn(null);
      return;
    }
    connectorsApi.list(['scrape'])
      .then((list) => {
        const found = Array.isArray(list) ? list.find((c: any) => c.id === upstreamScrapeConnId) : null;
        setUpstreamScrapeConn(found || null);
      })
      .catch(() => setUpstreamScrapeConn(null));
  }, [isFirecrawl, upstreamScrapeConnId]);
  const inheritedBaseUrl = String(upstreamScrapeConn?.config?.base_url || '').trim();
  const inheritedScrapeType = String(upstreamScrapeConn?.config?.scrape_type || '').toUpperCase();

  const computeExpected = (raw: string, sa: string, eb: string) => {
    let out = raw || '';
    if (sa.trim() && out.includes(sa.trim())) out = out.slice(out.indexOf(sa.trim()));
    if (eb.trim() && out.includes(eb.trim())) out = out.slice(0, out.indexOf(eb.trim()));
    return out.trim();
  };

  const toggleExclude = (sel: string) => {
    const cur = String(config.exclude_selectors || '').split(',').map((x) => x.trim()).filter(Boolean);
    const next = cur.some((x) => x.toLowerCase() === sel.toLowerCase())
      ? cur.filter((x) => x.toLowerCase() !== sel.toLowerCase()) : [...cur, sel];
    setConfig((prev: Record<string, any>) => ({ ...prev, exclude_selectors: next.join(', ') }));
  };

  const [queryExprOpen, setQueryExprOpen] = useState(false);
  const [jsonBuilderField, setJsonBuilderField] = useState<{ name: string; label: string } | null>(null);
  const isSearchApi = String(node?.type || component?.type || '').toLowerCase() === 'searchapi';
  const hasSearchApiPreview = isSearchApi && Boolean(sampleFeedback || (Array.isArray(config.output_fields) && config.output_fields.length > 0));
  const hasRightPane = isFirecrawl || hasSearchApiPreview;
  const isSampleSupported = ['firecrawl', 'searchapi'].includes(String(node?.type || component?.type || '').toLowerCase());

  const handleFetchComponentSample = async () => {
    setSamplingComponent(true);
    setSampleFeedback(null);
    try {
      const sampleCfg = { ...config };
      if (node.type === 'firecrawl') {
        if (upstreamScrapeConnId && !sampleCfg.connector_id) sampleCfg.connector_id = upstreamScrapeConnId;
        if (!String(sampleCfg.path || sampleCfg.url || '').trim() && !inheritedBaseUrl) { setSampleFeedback({ ok: false, message: 'Enter a target URL or select a Scrape Connector first.', fields: [] }); setSamplingComponent(false); return; }
      }
      if (node.type === 'searchapi' && !String(sampleCfg.query || '').trim()) {
        sampleCfg.query = 'PostgreSQL vector database';
      }
      const res = await fetch(`${API_BASE_URL}/workflow-components/${node.type}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ component_type: node.type, inputs: {}, config: sampleCfg }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSampleFeedback({ ok: false, message: json.error || json.detail || 'Sample fetch failed.', fields: [] });
        return;
      }
      const data = json.data || {};
      const recordObj = (Array.isArray(data.records) && data.records.length > 0 && typeof data.records[0] === 'object')
        ? { ...data, ...data.records[0] }
        : data;
      const detectedKeys = Object.keys(recordObj).filter((k) => !['records', 'raw_html', 'detected_selectors'].includes(k));
      const parsedFields = detectedKeys.map((k) => {
        const val = recordObj[k];
        const t = Array.isArray(val) ? 'array' : val !== null && typeof val === 'object' ? 'object' : typeof val;
        return {
          name: k,
          type: t,
          sample: val !== null && val !== undefined ? String(typeof val === 'object' ? JSON.stringify(val) : val).slice(0, 80) : '',
        };
      });
      setConfig((prev: Record<string, any>) => ({
        ...prev,
        output_fields: detectedKeys,
        parsed_fields: parsedFields,
        selected_fields: detectedKeys,
        ...(node.type === 'searchapi' ? { sample_results: Array.isArray(data.results) ? data.results : [], sample_raw_data: data } : {}),
      }));
      setSampleFeedback({
        ok: true,
        message: `Detected ${detectedKeys.length} output fields (${data.provider || node.type})`,
        fields: detectedKeys,
        rawMarkdown: String(data.raw_markdown || data.markdown || data.text || ''),
        rawHtml: String(data.raw_html || data.html || ''),
        detectedSelectors: Array.isArray(data.detected_selectors) ? data.detected_selectors : [],
        results: Array.isArray(data.results) ? data.results : [],
        rawData: data,
      });
    } catch (err: any) {
      setSampleFeedback({ ok: false, message: err?.message || 'Network error while fetching sample.', fields: [] });
    } finally {
      setSamplingComponent(false);
    }
  };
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
          existing_api_key: config.webhook_mode === 'Use Existing Webhook' ? (config.existing_webhook_key || null) : null,
          flow_id: config.flow_id || null,
          platform: config.platform || 'Local Folder (New File)',
          connector_id: config.connector_id || '',
          watch_target: config.watch_target,
          cursor_field: config.cursor_field || 'mtime',
          event_filter: config.event_filter || '',
          run_workflow: true,
          delete_after_execution: Boolean(config.delete_after_execution),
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
    const cleanSlug = String(config.api_slug || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    const activeKey = config.webhook_source === 'Use Existing Webhook' ? (config.existing_webhook_key || '') : '';
    if (cleanSlug) {
      const dup = (availableApis || []).find(
        (a) => a.endpoint === `/custom-apis/hooks/${cleanSlug}` && a.api_key !== activeKey
      );
      if (dup) {
        setWebhookApiMsg(`Error: Slug "${cleanSlug}" is already registered (${dup.display_name || dup.name}). Pick a unique slug or switch to Existing Registry.`);
        return;
      }
    }
    setCreatingWebhookApi(true);
    setWebhookApiMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/custom-apis/register-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          existing_api_key: activeKey || null,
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
          webhook_source: 'Use Existing Webhook',
          webhook_mode: 'Use Existing Webhook',
          _deleted_from_registry: false,
          existing_webhook_key: data.api_key || prev.existing_webhook_key,
          flow_id: data.flow_id || prev.flow_id,
        }));
        fetchApis();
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

  const handleSave = async () => {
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
    if (isGoogleSheetsNode) {
      const tab = googleSheetsTabs.find((s) => s.name === finalConfig.sheet_name);
      const cols = tab?.fields || [];
      if (cols.length > 0) {
        const validFields = Array.from(new Set(['_row_number', ...cols]));
        const existing = Array.isArray(finalConfig.output_fields) ? finalConfig.output_fields.filter((f: string) => validFields.includes(f)) : [];
        finalConfig.output_fields = existing.length > 0 ? existing : validFields;
        finalConfig.in_fields = validFields;
        finalConfig.selected_fields = finalConfig.output_fields;
      }
    }
    if (isAirtableNode) {
      const tbl = airtableTables.find((t) => t.name === finalConfig.table_name);
      const tblFields = tbl?.fields || [];
      if (tblFields.length > 0) {
        const validFields = Array.from(new Set(['id', 'createdTime', ...tblFields]));
        const existing = Array.isArray(finalConfig.output_fields)
          ? finalConfig.output_fields.filter((f: string) => validFields.includes(f))
          : [];
        finalConfig.output_fields = existing.length > 0 ? existing : validFields;
        finalConfig.in_fields = validFields;
        finalConfig.selected_fields = finalConfig.output_fields;
      }
    }
    if (node.type === 'trigger-webhook' || component.type === 'trigger-webhook') {
      try {
        const res = await fetch(`${API_BASE_URL}/custom-apis/register-webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            existing_api_key: finalConfig.existing_webhook_key || null,
            flow_id: finalConfig.flow_id || null,
            flow_name: finalConfig.flow_name || null,
            api_slug: finalConfig.api_slug || '',
            payload_schema: finalConfig.payload_schema || '{}',
            auth_type: finalConfig.auth_type || 'None',
            auth_header: finalConfig.auth_header || '',
            auth_secret: finalConfig.auth_secret || '',
            allowed_methods: finalConfig.allowed_methods || 'POST only',
          }),
        });
        if (res.ok) {
          const reg = await res.json();
          if (reg?.success) {
            finalConfig.webhook_mode = 'Use Existing Webhook';
            finalConfig.api_slug = reg.api_slug || finalConfig.api_slug;
            finalConfig.webhook_url = reg.webhook_url || finalConfig.webhook_url;
            finalConfig.existing_webhook_key = reg.api_key || finalConfig.existing_webhook_key;
            finalConfig.flow_id = reg.flow_id || finalConfig.flow_id;
            if (reg.auth_header) finalConfig.auth_header = reg.auth_header;
            if (reg.auth_secret) finalConfig.auth_secret = reg.auth_secret;
          }
        }
      } catch {}
      try {
        let parsed = typeof finalConfig.payload_schema === 'string'
          ? JSON.parse(finalConfig.payload_schema || '{}')
          : (finalConfig.payload_schema || {});
        if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
          parsed = parsed[0];
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const schemaKeys = Object.keys(parsed).filter((k) => k.trim().length > 0);
          finalConfig.output_fields = schemaKeys;
          finalConfig.in_fields = schemaKeys;
          finalConfig.selected_fields = schemaKeys;
          finalConfig.parsed_fields = schemaKeys.map((k) => ({
            name: k,
            type: typeof parsed[k] === 'string' ? parsed[k] : Array.isArray(parsed[k]) ? 'array' : typeof parsed[k],
            sample: '',
          }));
        }
      } catch {}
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
    <Box sx={{ display: 'flex', flexDirection: 'column', height: node.type === 'trigger-manual' ? '90vh' : isFirecrawl ? '86vh' : '80vh', maxHeight: node.type === 'trigger-manual' ? 880 : isFirecrawl ? 820 : 700 }}>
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
            {isFirecrawl ? <FirecrawlLogo size={24} /> : String(node?.type || component?.type || '').toLowerCase() === 'searchapi' ? <SearchApiLogo size={24} /> : component.icon === 'globe' ? <LanguageIcon sx={{ fontSize: 24, color: '#fff' }} /> : component.icon}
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
          <ComponentHelpButton component={component} nodeType={node?.type} />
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

      {isFirecrawl && (
        <Box sx={{ px: 2.5, py: 1.5, bgcolor: '#17172b', borderBottom: '1px solid #323252', display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>
          <TextField
            size="small"
            fullWidth
            disabled={!upstreamScrapeConn}
            value={(() => {
              const raw = String(config.path ?? config.url ?? '');
              const cleanBase = inheritedBaseUrl.replace(/\/+$/, '');
              if (cleanBase && raw.startsWith(cleanBase)) return raw.slice(cleanBase.length);
              return raw;
            })()}
            onChange={(e) => {
              const cleanBase = inheritedBaseUrl.replace(/\/+$/, '');
              let suffix = e.target.value;
              if (cleanBase && suffix.startsWith(cleanBase)) {
                suffix = suffix.slice(cleanBase.length);
              }
              setConfig({ ...config, path: suffix, url: suffix });
            }}
            placeholder={inheritedBaseUrl ? '' : 'Select a Scrape Connector below first...'}
            InputProps={{
              startAdornment: (
                <Box
                  sx={{
                    pr: 1.25,
                    mr: 1,
                    py: 0.4,
                    px: 1,
                    ml: 0,
                    borderRadius: 1,
                    bgcolor: inheritedBaseUrl ? 'rgba(99, 102, 241, 0.14)' : 'transparent',
                    border: inheritedBaseUrl ? '1px solid rgba(99, 102, 241, 0.35)' : 'none',
                    borderRight: inheritedBaseUrl ? '1px solid rgba(99, 102, 241, 0.45)' : '1px solid #3a3a5a',
                    color: '#818cf8',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.75,
                    
                    overflow: 'hidden',
                    userSelect: 'none',
                    pointerEvents: 'none',
                    flexShrink: 0,
                  }}
                >
                  <LanguageIcon sx={{ fontSize: 17, flexShrink: 0 }} />
                  {inheritedBaseUrl && (
                    <Typography
                      sx={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 600, color: '#c7d2fe', whiteSpace: 'nowrap' }}
                    >
                      {inheritedBaseUrl.replace(/\/+$/, '')}
                    </Typography>
                  )}
                </Box>
              ),
            }}
            sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0f0f1d', color: '#fff', fontSize: 13.5, fontFamily: 'monospace', '& fieldset': { borderColor: '#3f3f63' } } }}
          />
          {upstreamScrapeConn ? (
            <Chip
              size="small"
              label={`${upstreamScrapeConn.name} · ${inheritedScrapeType}`}
              sx={{ bgcolor: 'rgba(99, 102, 241, 0.16)', color: '#c7d2fe', border: '1px solid rgba(99, 102, 241, 0.4)', fontFamily: 'monospace', fontSize: 11.5, flexShrink: 0 }}
            />
          ) : (
            <Chip
              size="small"
              label="Select a Scrape Connector"
              sx={{ bgcolor: 'rgba(245, 158, 11, 0.14)', color: '#fcd34d', border: '1px solid rgba(245, 158, 11, 0.4)', fontFamily: 'monospace', fontSize: 11.5, flexShrink: 0 }}
            />
          )}
          <Button
            variant="contained"
            startIcon={samplingComponent ? <CircularProgress size={15} color="inherit" /> : <PlayArrow />}
            onClick={handleFetchComponentSample}
            disabled={samplingComponent || !upstreamScrapeConn || (!String(config.path || config.url || '').trim() && !inheritedBaseUrl)}
            sx={{ px: 2.5, py: 0.95, whiteSpace: 'nowrap', textTransform: 'none', fontWeight: 600, borderRadius: 1.5, background: 'linear-gradient(135deg, #0284c7, #6366f1)' }}
          >
            {samplingComponent ? 'Scraping...' : 'Run Sample'}
          </Button>
        </Box>
      )}
      <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden', flexDirection: hasRightPane ? { xs: 'column', md: 'row' } : 'column' }}>
      <Box sx={{ p: 3, flex: hasRightPane ? '0 0 42%' : 1, maxWidth: hasRightPane ? { md: '42%' } : '100%', borderRight: hasRightPane ? '1px solid #2e2e4a' : 'none', overflowY: 'auto' }}>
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
                    label="Downstream Ready" 
                    size="small" 
                    sx={{ fontSize: 10, height: 22, bgcolor: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', border: '1px solid rgba(34, 197, 94, 0.4)' }}
                  />
                </Box>
              )}
            </Box>

            {selectedApi && (
              <>
                {apiFields.length > 0 && (() => {
                  const sel: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : apiFields;
                  const toggleField = (fname: string) => {
                    const next = sel.includes(fname) ? sel.filter((x) => x !== fname) : [...sel, fname];
                    setConfig({
                      ...config,
                      selected_fields: next,
                      output_fields: next,
                      parsed_fields: next.map((name) => ({ name, type: 'string', sample: '' })),
                    });
                  };
                  return (
                    <Box sx={{ mb: 2.5, p: 1.75, bgcolor: '#17172b', borderRadius: 2, border: '1px solid #323252' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                        <Box>
                          <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0' }}>
                            Downstream Output Fields ({sel.length} of {apiFields.length} selected)
                          </Typography>
                          <Typography sx={{ fontSize: 11, color: '#94a3b8' }}>
                            Passed automatically to connected downstream components (no variables required)
                          </Typography>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1 }}>
                          <Typography onClick={() => setConfig({ ...config, selected_fields: apiFields, output_fields: apiFields, parsed_fields: apiFields.map((name) => ({ name, type: 'string', sample: '' })) })} sx={{ fontSize: 11, color: '#818cf8', cursor: 'pointer', fontWeight: 600 }}>All</Typography>
                          <Typography sx={{ fontSize: 11, color: '#475569' }}>|</Typography>
                          <Typography onClick={() => setConfig({ ...config, selected_fields: [], output_fields: [], parsed_fields: [] })} sx={{ fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}>None</Typography>
                        </Box>
                      </Box>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                        {apiFields.map((f) => {
                          const active = sel.includes(f);
                          return (
                            <Chip
                              key={f}
                              label={f}
                              size="small"
                              onClick={() => toggleField(f)}
                              icon={active ? <Check sx={{ fontSize: '14px !important', color: '#4ade80 !important' }} /> : undefined}
                              sx={{
                                fontFamily: 'monospace',
                                fontSize: 12,
                                bgcolor: active ? 'rgba(99, 102, 241, 0.22)' : '#10101e',
                                color: active ? '#e0e7ff' : '#64748b',
                                border: active ? '1px solid rgba(129, 140, 248, 0.5)' : '1px solid #2e2e4a',
                                cursor: 'pointer',
                                '&:hover': { borderColor: '#818cf8' },
                              }}
                            />
                          );
                        })}
                      </Box>
                    </Box>
                  );
                })()}

                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25 }}>
                  <Typography sx={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>
                    Map Results to Flow Variables (Optional)
                  </Typography>
                  {apiFields.length > 0 && (
                    <Button
                      size="small"
                      startIcon={<Tune sx={{ fontSize: 14 }} />}
                      onClick={() => {
                        const targetFields = (Array.isArray(config.selected_fields) && config.selected_fields.length > 0)
                          ? config.selected_fields
                          : apiFields;
                        const mapped = targetFields.map((f) => {
                          const fl = f.toLowerCase();
                          const match = flowVariables.find(
                            (v) => v.name.toLowerCase() === fl || v.name.toLowerCase() === `api_${fl}` || v.name.toLowerCase().endsWith(`_${fl}`)
                          );
                          return { field: f, variable: match ? match.name : `api_${f}` };
                        });
                        setOutputMappings(mapped);
                        showToast(`Auto-mapped ${mapped.length} field(s) to variables`, 'success');
                      }}
                      sx={{
                        fontSize: 11.5,
                        py: 0.25,
                        px: 1.25,
                        textTransform: 'none',
                        fontWeight: 600,
                        color: '#c4b5fd',
                        bgcolor: 'rgba(139, 92, 246, 0.16)',
                        border: '1px solid rgba(139, 92, 246, 0.4)',
                        '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.28)' },
                      }}
                    >
                      Auto-Map
                    </Button>
                  )}
                </Box>
                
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
                        {mapping.variable && !flowVariables.some((v) => v.name === mapping.variable) && (
                          <MenuItem key={mapping.variable} value={mapping.variable}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Chip label="auto" size="small" sx={{ fontSize: 9, height: 18, bgcolor: '#8b5cf6', color: '#fff' }} />
                              <span>{mapping.variable}</span>
                            </Box>
                          </MenuItem>
                        )}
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
            {externalTab === 0 && (() => {
              const curMethod = String(config.method || 'GET').toUpperCase();
              const methodColors: Record<string, { bg: string; fg: string }> = {
                GET: { bg: 'rgba(34, 197, 94, 0.18)', fg: '#4ade80' },
                POST: { bg: 'rgba(59, 130, 246, 0.18)', fg: '#60a5fa' },
                PUT: { bg: 'rgba(245, 158, 11, 0.18)', fg: '#fbbf24' },
                PATCH: { bg: 'rgba(168, 85, 247, 0.18)', fg: '#c084fc' },
                DELETE: { bg: 'rgba(239, 68, 68, 0.18)', fg: '#f87171' },
              };
              const mStyle = methodColors[curMethod] || methodColors.GET;
              const formatJson = (key: 'headers' | 'body') => {
                const fallback = key === 'headers' ? '{\n  "Content-Type": "application/json"\n}' : '{}';
                const raw = String(config[key] ?? fallback).trim() || fallback;
                try { setConfig({ ...config, [key]: JSON.stringify(JSON.parse(raw), null, 2) }); }
                catch { showToast('Invalid JSON syntax', 'error'); }
              };
              return (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 1, fontWeight: 600, textTransform: 'uppercase' }}>
                      Endpoint Request <span style={{ color: '#ef4444' }}>*</span>
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <FormControl size="small" sx={{ minWidth: 108 }}>
                        <Select value={curMethod} onChange={(e) => setConfig({ ...config, method: e.target.value })}
                          sx={{ bgcolor: mStyle.bg, color: mStyle.fg, fontWeight: 700, fontFamily: 'monospace', fontSize: 13, '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(139,92,246,0.35)' }, '& .MuiSelect-icon': { color: mStyle.fg } }}
                          MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#1e1e36', border: '1px solid #3d3d5c' } } }}>
                          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => <MenuItem key={m} value={m} sx={{ fontFamily: 'monospace', fontWeight: 700, color: methodColors[m].fg }}>{m}</MenuItem>)}
                        </Select>
                      </FormControl>
                      <TextField fullWidth size="small" value={config.url || ''} onChange={(e) => setConfig({ ...config, url: e.target.value })}
                        placeholder="Enter endpoint URL (https://...)"
                        sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13 } }} />
                      <Button variant="contained" size="small" startIcon={<PlayArrow sx={{ fontSize: 16 }} />}
                        disabled={loadingExternalFields || !String(config.url || '').trim()}
                        onClick={() => { setExternalTab(3); testExternalApi(); }}
                        sx={{ px: 2, py: 0.9, textTransform: 'none', fontWeight: 600, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
                        Test
                      </Button>
                    </Box>
                  </Box>

                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Request Headers (JSON)</Typography>
                      <Button size="small" onClick={() => formatJson('headers')} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#a5b4fc' }}>Format JSON</Button>
                    </Box>
                    <TextField fullWidth size="small" multiline minRows={2} maxRows={5}
                      value={config.headers ?? '{\n  "Content-Type": "application/json"\n}'}
                      onChange={(e) => setConfig({ ...config, headers: e.target.value })}
                      placeholder="{}"
                      sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e' }, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12.5 } }} />
                  </Box>

                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Request Body (JSON)</Typography>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        <Button size="small" onClick={() => formatJson('body')} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#a5b4fc' }}>Format JSON</Button>
                        <Button size="small" onClick={() => setJsonBuilderField({ name: 'body', label: 'Request Body (JSON)' })} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#c4b5fd', fontFamily: 'monospace', fontWeight: 600 }}>fx Builder</Button>
                      </Box>
                    </Box>
                    <TextField fullWidth size="small" multiline minRows={4} maxRows={8}
                      value={config.body || ''}
                      onChange={(e) => setConfig({ ...config, body: e.target.value })}
                      placeholder="{}"
                      sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e' }, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12.5 } }} />
                  </Box>
                </Box>
              );
            })()}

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
            
            {(node.type === 'loop' || component.type === 'loop') ? (
              <LoopStartConfigPanel config={config} setConfig={setConfig} upstreamNodes={upstreamNodes} />
            ) : (node.type === 'trigger-webhook' || component.type === 'trigger-webhook') ? (
              <WebhookTriggerConfigPanel
                config={config}
                setConfig={setConfig}
                availableApis={availableApis || []}
                loadingApis={loadingApis}
                fetchApis={fetchApis}
                creatingWebhookApi={creatingWebhookApi}
                webhookApiMsg={webhookApiMsg}
                handleCreateWebhookApi={handleCreateWebhookApi}
                onOpenJsonBuilder={() => setJsonBuilderField({ name: 'payload_schema', label: 'Payload Schema (JSON)' })}
              />
            ) : (node.type === 'trigger-event' || component.type === 'trigger-event') ? (
              <EventTriggerConfigPanel config={config} setConfig={setConfig} eventTables={eventTables} loadingEventTables={loadingEventTables} pollingEvent={pollingEvent} eventPollMsg={eventPollMsg} handleTestPollEvent={handleTestPollEvent} onOpenFolderPicker={(fieldName) => setFolderPickerField(fieldName)} />
            ) : component.type === 'trigger-manual' && externalTab === 1 ? (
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
                if (Array.isArray(component.tabs) && component.tabs.length > 1) {
                  const activeTabId = component.tabs[externalTab]?.id || 'basic';
                  const fieldTab = f.tab || 'basic';
                  if (fieldTab !== activeTabId) return false;
                }
                if (f.showWhen) {
                  const depVal = config[f.showWhen.field] ?? (component.fields || []).find((x: any) => x.name === f.showWhen.field)?.default;
                  if (f.showWhen.equals !== undefined && depVal !== f.showWhen.equals) return false;
                  if (f.showWhen.value !== undefined && depVal !== f.showWhen.value) return false;
                  if (Array.isArray(f.showWhen.values) && !f.showWhen.values.includes(depVal)) return false;
                }
                if (node.type === 'loop_end' && f.name === 'next_cursor_source') {
                  const paired = allNodes.find((n) => n.id === (config.paired_loop_id || '')) || allNodes.find((n) => n.type === 'loop');
                  return String(paired?.config?.loop_mode || '').startsWith('Pagination');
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
              <Box key={field.name} onFocusCapture={() => setActiveStudioField(field.name)} onClick={() => setActiveStudioField(field.name)} sx={{ mb: 2.5 }}>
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
                {component.type === 'trigger-webhook' && field.name === 'webhook_url' && (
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
                {component.type === 'trigger-webhook' && field.name === 'existing_webhook_key' ? (
                  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                    <FormControl fullWidth size="small" sx={inputSx}>
                      <Select
                        value={config.existing_webhook_key || ''}
                        displayEmpty
                        onChange={async (e) => {
                          const apiKey = String(e.target.value);
                          const picked = (availableApis || []).find((a) => a.api_key === apiKey);
                          const ep = picked?.endpoint || '';
                          const derivedSlug = ep.startsWith('/custom-apis/hooks/') ? ep.replace('/custom-apis/hooks/', '') : '';
                          const fullUrl = ep ? (ep.startsWith('http') ? ep : `${API_BASE_URL}${ep}`) : '';
                          setConfig((prev: Record<string, any>) => ({
                            ...prev,
                            webhook_source: 'Use Existing Webhook',
        existing_webhook_key: apiKey,
        _deleted_from_registry: false,
                            api_slug: derivedSlug || prev.api_slug || '',
                            webhook_url: fullUrl || prev.webhook_url || '',
                          }));
                          if (!apiKey) return;
                          try {
                            const r = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(apiKey)}`);
                            if (r.ok) {
                              const detail = await r.json();
                              let pObj: any = detail.request_params || {};
                              while (typeof pObj === 'string') {
                                try { pObj = JSON.parse(pObj); } catch { break; }
                              }
                              const detEp = detail.endpoint || ep;
                              const detSlug = pObj.slug || (detEp.startsWith('/custom-apis/hooks/') ? detEp.replace('/custom-apis/hooks/', '') : derivedSlug);
                              const detUrl = detEp ? (detEp.startsWith('http') ? detEp : `${API_BASE_URL}${detEp}`) : fullUrl;
                              setConfig((prev: Record<string, any>) => ({
                                ...prev,
                                webhook_source: 'Use Existing Webhook',
        existing_webhook_key: apiKey,
        _deleted_from_registry: false,
                                api_slug: detSlug || '',
                                webhook_url: detUrl || '',
                                payload_schema: typeof pObj.payload_schema === 'string' && pObj.payload_schema.trim()
                                  ? pObj.payload_schema
                                  : prev.payload_schema,
                                auth_type: pObj.auth_type || 'None',
                                auth_header: pObj.auth_header || '',
                                auth_secret: pObj.auth_secret || '',
                                allowed_methods: pObj.allowed_methods || 'POST only',
                              }));
                            }
                          } catch {}
                        }}
                        MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', color: '#e2e8f0', maxHeight: 300 } } }}
                      >
                        <MenuItem value="" disabled>
                          <em>{loadingApis ? 'Loading webhooks...' : 'Select an existing webhook from API Registry...'}</em>
                        </MenuItem>
                        {(availableApis || [])
                          .filter((a) => a.api_group === 'webhooks' || String(a.endpoint || '').startsWith('/custom-apis/hooks/'))
                          .map((a) => (
                            <MenuItem key={a.api_key} value={a.api_key}>
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 1.5 }}>
                                <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{a.display_name || a.name}</Typography>
                                <Typography sx={{ fontSize: 11, color: '#94a3b8', fontFamily: 'monospace' }}>{a.endpoint}</Typography>
                              </Box>
                            </MenuItem>
                          ))}
                      </Select>
                    </FormControl>
                    <IconButton size="small" disabled={loadingApis} onClick={fetchApis} sx={{ color: '#a5b4fc', border: '1px solid #3a3a5a', borderRadius: 1.5, p: 0.9 }}>
                      {loadingApis ? <CircularProgress size={16} /> : <Refresh fontSize="small" />}
                    </IconButton>
                  </Box>
                ) : component.type === 'trigger-event' && field.name === 'connector_id' ? (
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
                ) : isGoogleSheetsNode && field.name === 'sheet_name' ? (
                  <Box>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <FormControl fullWidth size="small">
                        <Select displayEmpty value={config.sheet_name || ''} onChange={(e) => {
                          const nextTab = String(e.target.value);
                          const found = googleSheetsTabs.find((s) => s.name === nextTab);
                          const nextOut = found?.fields?.length ? Array.from(new Set(['_row_number', ...found.fields])) : config.output_fields;
                          setConfig({ ...config, sheet_name: nextTab, ...(nextOut ? { output_fields: nextOut, in_fields: nextOut, selected_fields: nextOut } : {}) });
                        }} sx={inputSx} MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                          <MenuItem value="" disabled><em>{!config.connector_id ? 'Select a Google Sheets connector first' : loadingGoogleSheetsTabs ? 'Loading worksheets...' : 'Select a worksheet...'}</em></MenuItem>
                          {googleSheetsTabs.map((s) => (<MenuItem key={s.id || s.name} value={s.name}>{s.name}</MenuItem>))}
                          {config.sheet_name && !googleSheetsTabs.some((s) => s.name === config.sheet_name) && (<MenuItem value={config.sheet_name}>{config.sheet_name}</MenuItem>)}
                        </Select>
                      </FormControl>
                      {config.connector_id && (<IconButton size="small" disabled={loadingGoogleSheetsTabs} onClick={() => fetchGoogleSheetsTabs(String(config.connector_id), String(config.spreadsheet_id || '').trim())} sx={{ color: '#a5b4fc', border: '1px solid #3a3a5a', borderRadius: 1.5, p: 0.9 }}>{loadingGoogleSheetsTabs ? <CircularProgress size={16} /> : <Refresh fontSize="small" />}</IconButton>)}
                    </Box>
                    {googleSheetsError && <Typography sx={{ fontSize: 11.5, color: '#f87171', mt: 0.5 }}>{googleSheetsError}</Typography>}
                  </Box>
                ) : isAirtableNode && field.name === 'table_name' ? (
                  <Box>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <FormControl fullWidth size="small">
                        <Select displayEmpty value={config.table_name || ''} onChange={(e) => {
                          const nextTbl = String(e.target.value);
                          const found = airtableTables.find((t) => t.name === nextTbl);
                          const nextOut = found?.fields?.length ? Array.from(new Set(['id', 'createdTime', ...found.fields])) : config.output_fields;
                          setConfig({ ...config, table_name: nextTbl, ...(nextOut ? { output_fields: nextOut, in_fields: nextOut, selected_fields: nextOut } : {}) });
                        }} sx={inputSx} MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                          <MenuItem value="" disabled><em>{!config.connector_id ? 'Select an Airtable connector first' : loadingAirtableTables ? 'Loading tables...' : 'Select a table...'}</em></MenuItem>
                          {airtableTables.map((t) => (<MenuItem key={t.id || t.name} value={t.name}>{t.name}</MenuItem>))}
                          {config.table_name && !airtableTables.some((t) => t.name === config.table_name) && (<MenuItem value={config.table_name}>{config.table_name}</MenuItem>)}
                        </Select>
                      </FormControl>
                      {config.connector_id && (<IconButton size="small" disabled={loadingAirtableTables} onClick={() => fetchAirtableTables(String(config.connector_id))} sx={{ color: '#a5b4fc', border: '1px solid #3a3a5a', borderRadius: 1.5, p: 0.9 }}>{loadingAirtableTables ? <CircularProgress size={16} /> : <Refresh fontSize="small" />}</IconButton>)}
                    </Box>
                    {airtableTablesError && <Typography sx={{ fontSize: 11.5, color: '#f87171', mt: 0.5 }}>{airtableTablesError}</Typography>}
                  </Box>
                ) : isAirtableNode && field.name === 'filter_formula' ? (
                  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                    <TextField fullWidth size="small" value={config.filter_formula || ''} placeholder={field.placeholder || "{Status} = 'Active'"} onChange={(e) => setConfig({ ...config, filter_formula: e.target.value })} sx={inputSx} />
                    <Tooltip title="Open Formula Expression Builder"><IconButton size="small" onClick={() => setAirtableFormulaOpen(true)} sx={{ color: '#c4b5fd', border: '1px solid #4a4a6a', borderRadius: 1.5, px: 1.1, py: 0.85, fontFamily: 'monospace', fontWeight: 700, fontSize: 13 }}>fx</IconButton></Tooltip>
                  </Box>
                ) : field.type === 'connector' ? (
                  <ConnectorSelect value={config[field.name] || ''} categories={field.connectorCategories || []} providers={field.connectorProviders} onChange={(id) => setConfig(isAirtableNode ? { ...config, [field.name]: id, table_name: '' } : isGoogleSheetsNode ? { ...config, [field.name]: id, sheet_name: '' } : { ...config, [field.name]: id })} sx={inputSx} />
                ) : field.type === 'select' ? (
                  <FormControl fullWidth size="small">
                    <Select
                      value={config[field.name] || field.default || ''}
                      onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                      sx={inputSx}
                      MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                    >
                      {(node.type === 'loop_end' && field.name === 'paired_loop_id' ? allNodes.filter((n) => n.type === 'loop').map((n) => ({ value: n.id, label: `${n.config?.loop_name || (n as any).name || (n as any).label || 'Loop Start'} (${n.id})` })) : (field.options || [])).map((opt: any) => {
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
                ) : isSearchApi && field.name === 'query' ? (
                  <Box>
                    <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 0.5 }}>
                      <Button size="small" onClick={() => setQueryExprOpen(true)} sx={{ fontSize: 11.5, py: 0.25, px: 1.25, textTransform: 'none', color: '#c4b5fd', bgcolor: 'rgba(139, 92, 246, 0.16)', border: '1px solid rgba(139, 92, 246, 0.45)', fontFamily: 'monospace', fontWeight: 600 }}>fx Expression Builder</Button>
                    </Box>
                    <TextField fullWidth multiline minRows={3} maxRows={6} size="small" value={config[field.name] ?? ''}
                      InputProps={{ readOnly: Boolean((field as any).readOnly || field.name === 'webhook_url') }} onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })} placeholder={field.placeholder} sx={{ ...inputSx, '& .MuiInputBase-input': { fontFamily: "'Cascadia Code', 'Consolas', monospace", fontSize: 13.5, color: '#f8fafc' } }} />
                  </Box>
                ) : isFirecrawl && field.name === 'exclude_selectors' ? (
                  <ExcludeSelectorsInput value={String(config.exclude_selectors || '')} onChange={(v) => setConfig({ ...config, exclude_selectors: v })} />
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
                    {field.type === 'json' && (
                      <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 0.5 }}>
                        <Button
                          size="small"
                          onClick={() => setJsonBuilderField({ name: field.name, label: field.label || field.name })}
                          sx={{
                            fontSize: 11.5, py: 0.25, px: 1.25, textTransform: 'none',
                            color: '#c4b5fd', bgcolor: 'rgba(139, 92, 246, 0.16)',
                            border: '1px solid rgba(139, 92, 246, 0.45)',
                            fontFamily: 'monospace', fontWeight: 600,
                            '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.28)' },
                          }}
                        >
                          fx JSON Structure Builder
                        </Button>
                      </Box>
                    )}
                    <TextField
                      fullWidth
                      size="small"
                      autoComplete="off"
                      type={field.type === 'number' ? 'number' : field.type === 'password' ? 'password' : 'text'}
                      value={
                        component.type === 'trigger-webhook' && field.name === 'webhook_url'
                          ? (String(config.api_slug || '').trim()
                              ? `${API_BASE_URL}/custom-apis/hooks/${String(config.api_slug).trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')}`
                              : (config.webhook_url || ''))
                          : (config[field.name] ?? field.default ?? '')
                      }
                      InputProps={{
                        readOnly: Boolean((field as any).readOnly || (component.type === 'trigger-webhook' && field.name === 'webhook_url')),
                      }}
                      onChange={(e) => {
                        if (component.type === 'trigger-webhook' && field.name === 'webhook_url') return;
                        const val = e.target.value;
                        if (component.type === 'trigger-webhook' && field.name === 'api_slug') {
                          const clean = val.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
                          setConfig({
                            ...config,
                            api_slug: val,
                            webhook_url: clean ? `${API_BASE_URL}/custom-apis/hooks/${clean}` : '',
                          });
                        } else {
                          setConfig({ ...config, [field.name]: val });
                        }
                      }}
                      placeholder={field.placeholder}
                      multiline={field.type === 'textarea' || field.type === 'json' || field.type === 'code'}
                      rows={field.type === 'textarea' || field.type === 'json' ? 3 : field.type === 'code' ? 6 : 1}
                      sx={{
                        ...inputSx,
                        ...(component.type === 'trigger-webhook' && field.name === 'webhook_url'
                          ? { '& .MuiOutlinedInput-root': { bgcolor: '#18182b', color: '#94a3b8' }, '& .MuiInputBase-input': { cursor: 'default', fontFamily: 'monospace', fontSize: 12 } }
                          : {}),
                        '& .MuiInputBase-input': field.type === 'code' || field.type === 'json' ? { fontFamily: 'monospace', fontSize: 12 } : {},
                      }}
                    />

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
      {isFirecrawl && (() => {
        const parsed: { name: string; type: string; sample?: string }[] = Array.isArray(config.parsed_fields) && config.parsed_fields.length > 0
          ? config.parsed_fields
          : (sampleFeedback?.fields || config.output_fields || []).map((k: string) => ({ name: k, type: 'string', sample: '' }));
        if (parsed.length === 0) return null;
        const sel: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : parsed.map((f) => f.name);
        const toggleField = (name: string) => {
          const next = sel.includes(name) ? sel.filter((x) => x !== name) : [...sel, name];
          setConfig((prev: Record<string, any>) => ({ ...prev, selected_fields: next, output_fields: next }));
        };
        return (
          <Box sx={{ mt: 2.5, p: 1.75, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#f1f5f9' }}>
                Output Fields ({sel.length} selected)
              </Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Typography onClick={() => { const all = parsed.map((f) => f.name); setConfig((p: any) => ({ ...p, selected_fields: all, output_fields: all })); }} sx={{ fontSize: 11, color: '#818cf8', cursor: 'pointer', fontWeight: 600 }}>All</Typography>
                <Typography sx={{ fontSize: 11, color: '#475569' }}>|</Typography>
                <Typography onClick={() => setConfig((p: any) => ({ ...p, selected_fields: [], output_fields: [] }))} sx={{ fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}>None</Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 240, overflowY: 'auto' }}>
              {parsed.map((f) => (
                <Box key={f.name} onClick={() => toggleField(f.name)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.45, borderRadius: 1, bgcolor: '#252540', cursor: 'pointer', '&:hover': { bgcolor: '#2c2c4a' } }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    <Checkbox size="small" checked={sel.includes(f.name)} sx={{ p: 0.25, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
                    <Typography sx={{ fontSize: 12.5, fontWeight: 500, color: '#e2e8f0' }}>{f.name}</Typography>
                    <Chip size="small" label={f.type} sx={{ height: 18, fontSize: 10.5, bgcolor: '#1a1a2e', color: '#94a3b8' }} />
                  </Box>
                  {f.sample && <Typography dir="auto" sx={{ fontSize: 11, color: '#64748b', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ml: 1 }}>{f.sample}</Typography>}
                </Box>
              ))}
            </Box>
          </Box>
        );
      })()}
      </Box>

      {isFirecrawl && <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}><FirecrawlSampleWizard isFirecrawl={true} config={config} setConfig={setConfig} sampleFeedback={sampleFeedback} studioPane={true} activeField={activeStudioField} /></Box>}
      {hasSearchApiPreview && <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}><SearchApiSamplePreview config={config} sampleFeedback={sampleFeedback} /></Box>}
      {isAirtableNode && <SearchQueryExpressionDialog
        open={airtableFormulaOpen}
        value={String(config.filter_formula || '')}
        title="Airtable Filter Formula Builder"
        subtitle="Click table fields, Airtable operators, or workflow variables to build your filter"
        placeholder="e.g. AND({Status} = 'Active', {Owner} = '{{user_name}}')"
        applyLabel="Apply Formula"
        tableName={String(config.table_name || 'Table')}
        tableFields={(airtableTables.find((t) => t.name === config.table_name)?.fields) || []}
        operators={[
          { token: "= ''", desc: "Equals text value", insert: " = ''" },
          { token: "!= ''", desc: "Not equal to text value", insert: " != ''" },
          { token: "AND( , )", desc: "All conditions must be true", insert: "AND(, )" },
          { token: "OR( , )", desc: "At least one condition is true", insert: "OR(, )" },
          { token: "NOT()", desc: "Negate a condition", insert: "NOT()" },
          { token: "FIND('', )", desc: "Check if substring exists in field", insert: "FIND('', )" },
          { token: "LEN() > 0", desc: "Field is not empty", insert: "LEN() > 0" },
          { token: "IS_AFTER(, '')", desc: "Date is after YYYY-MM-DD", insert: "IS_AFTER(, '2026-01-01')" },
          { token: "IS_BEFORE(, '')", desc: "Date is before YYYY-MM-DD", insert: "IS_BEFORE(, '2026-01-01')" },
        ]}
        flowVariables={flowVariables}
        inputFields={Array.from(new Set([upstreamNode, inputNode].filter(Boolean).flatMap((n: any) => [...(n?.config?.output_fields || []), ...(n?.config?.selected_fields || []), ...(n?.config?.parsed_fields || []).map((f: any) => typeof f === 'string' ? f : f?.name)].filter(Boolean))))}
        onApply={(v) => setConfig((prev: Record<string, any>) => ({ ...prev, filter_formula: v }))}
        onClose={() => setAirtableFormulaOpen(false)}
      />}
      {isSearchApi && <SearchQueryExpressionDialog open={queryExprOpen} value={String(config.query || '')} flowVariables={flowVariables} inputFields={Array.from(new Set([upstreamNode, inputNode].filter(Boolean).flatMap((n: any) => [...(n?.config?.output_fields || []), ...(n?.config?.selected_fields || []), ...(n?.config?.parsed_fields || []).map((f: any) => typeof f === 'string' ? f : f?.name)].filter(Boolean))))} onApply={(v) => setConfig((prev: Record<string, any>) => ({ ...prev, query: v }))} onClose={() => setQueryExprOpen(false)} />}
      </Box>
      {!isFirecrawl && node.type !== 'searchapi' && isSampleSupported && (sampleFeedback || (Array.isArray(config.output_fields) && config.output_fields.length > 0)) && <FirecrawlSampleWizard isFirecrawl={false} config={config} setConfig={setConfig} sampleFeedback={sampleFeedback} />}

      {/* Footer */}
      <Box sx={{
        display: 'flex', alignItems: 'center', gap: 1.5, p: 2.5,
        borderTop: '1px solid #3a3a5a', bgcolor: '#252540',
        flexShrink: 0,
      }}>
        <Button
          variant="contained"
          startIcon={<Check />}
          onClick={handleSave}
          sx={{
            px: 3, py: 1,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            fontWeight: 600,
            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
            '&:hover': { background: 'linear-gradient(135deg, #5558e8, #7c4fe0)' },
          }}
        >OK</Button>
        {isSampleSupported && !isFirecrawl && (
          <Button
            variant="outlined"
            startIcon={samplingComponent ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
            onClick={handleFetchComponentSample}
            disabled={samplingComponent}
            sx={{
              px: 2.5, py: 1,
              color: '#38bdf8',
              borderColor: '#0284c7',
              fontWeight: 600,
              '&:hover': { borderColor: '#38bdf8', bgcolor: 'rgba(56, 189, 248, 0.1)' },
            }}
          >
            {samplingComponent ? 'Sampling...' : 'Sample'}
          </Button>
        )}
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
                  <JsonStructureBuilderDialog
        open={Boolean(jsonBuilderField)}
        initialJson={jsonBuilderField ? String(config[jsonBuilderField.name] ?? '') : '{}'}
        title={jsonBuilderField ? `${jsonBuilderField.label} ? JSON Structure Builder` : 'JSON Structure Builder'}
        onClose={() => setJsonBuilderField(null)}
        onApply={(formatted) => {
          if (jsonBuilderField) {
            setConfig({ ...config, [jsonBuilderField.name]: formatted });
          }
        }}
      />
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

