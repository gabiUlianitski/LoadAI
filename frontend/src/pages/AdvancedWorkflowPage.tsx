import { DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { StartScheduleTab } from '../components/workflow/StartScheduleTab';
import { VariablesManagerDialog, ManagedVariable } from '../components/workflow/VariablesManagerDialog';
import { FieldMapperEditor } from '../components/workflow/FieldMapperEditor';
import { DocumentEmbedderFieldsTab } from '../components/workflow/DocumentEmbedderFieldsTab';
import { DocumentEmbedderMappingTab } from '../components/workflow/DocumentEmbedderMappingTab';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Box, Typography, TextField, Button, Paper, IconButton, Dialog, Tabs, Tab, Select, MenuItem, FormControl, Chip, CircularProgress, Switch, Divider, Tooltip, InputLabel, Radio, RadioGroup, FormControlLabel } from '@mui/material';
import { Delete, Edit, Save, Download, AccountTree, Star, Tune, ExpandMore, ExpandLess, PlayArrow, Search, Settings, Close, Refresh, Add, DataObject, FolderOpen, Send, Code, ViewModule, Storage, Message, InsertDriveFile, ChevronLeft, ChevronRight, Functions, Input, Output, KeyboardArrowUp,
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
import { subscribeWorkflowRunner, getTabRunState, getAllRunningTabKeys, startBackgroundWorkflowRun, stopWorkflowRun, clearTabChat } from '../lib/workflowRunner';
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


import ApiRequestDialog from '../components/workflow/ApiRequestDialog';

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
  durationMs?: number;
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

const renderComponentIcon = (comp: any, size = 18) => {
  const id = String(comp?.type || comp?.component_type || '').toLowerCase();
  const ic = String(comp?.icon || '').trim().toLowerCase();
  if (id === 'firecrawl') return <FirecrawlLogo size={size} />;
  if (id === 'chrome-ext' || ic === 'extension') return <ChromeExtLogo size={size} />;
  if (id === 'web-agent' || ic === 'bot') return <WebAgentLogo size={size} />;
  if (id === 'searchapi' || ic === 'search') return <SearchApiLogo size={size} />;
  if (ic === 'globe') return <LanguageIcon sx={{ fontSize: size, color: '#cbd5e1' }} />;
  return comp?.icon || '??';
};

const VECTOR_NODE_TYPES = new Set(['file-source', 'file-target', 'rdb-source', 'rdb-target', 'data-transform', 'vector-source', 'document-embedder', 'vectorvault-projector', 'vector-target', 'vectorvault-trainer', 'vectorvault-model-target', 'firecrawl', 'searchapi']);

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
  const justDraggedNodeRef = useRef(false);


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
  const [snapTargetNodeId, setSnapTargetNodeId] = useState<string | null>(null);
  const [canvasZoom, setCanvasZoom] = useState<number>(1);
  const dragStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!isDraggingConnection) return;
    const handleWindowMouseUp = () => {
      justDraggedConnectionRef.current = true;
      setTimeout(() => { justDraggedConnectionRef.current = false; }, 120);
      setConnectingFrom(null);
      setIsDraggingConnection(false);
      setDragConnectionEnd(null);
      setSnapTargetNodeId(null);
      dragStartPosRef.current = null;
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
  
  // Flow execution states synced across page switches
  const [isRunning, setIsRunning] = useState(false);
  const [runningNodeIds, setRunningNodeIds] = useState<Set<string>>(new Set());
  const [runningTabKeys, setRunningTabKeys] = useState<string[]>(() => getAllRunningTabKeys());

  const isRunningRef = useRef(false);
  const runTraceRef = useRef<any[]>([]);
  const chatMessagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => { chatMessagesRef.current = chatMessages; }, [chatMessages]);
  const lastNodeOutputRef = useRef<Record<string, any> | null>(null);
  const runtimeVarsRef = useRef<Record<string, any>>({});
  const loopRuntimeRef = useRef<Record<string, { current: number; iteration: number; active: boolean; mode?: string; items?: any[]; aggregated?: any[] }>>({});
  const loopJumpRef = useRef<{ jumpToNodeId?: string; exitAfterNodeId?: string } | null>(null);
  const nodeOutputsRef = useRef<Record<string, any>>({});
  interface WorkflowTab {
    key: string;
    flow: FlowData | null;
    newFlowName: string;
    nodes: WorkflowNode[];
    edges: WorkflowEdge[];
    flowVariables: FlowVariable[];
    wfProperties: { logging: { storage_target: 'database' | 'file' | 'both' | 'none'; file_path: string; retention_days: number; override_mode: 'component' | 'override'; level: 'off' | 'error' | 'normal' | 'verbose' } };
    lastSavedSnapshot: string;
  }

  const TABS_STORAGE_KEY = 'loadai_wf_open_tabs_v1';
  const ACTIVE_TAB_STORAGE_KEY = 'loadai_wf_active_tab_v1';

  const [flows, setFlows] = useState<FlowData[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<FlowData | null>(null);
  const [newFlowName, setNewFlowName] = useState('');
  const [openTabs, setOpenTabs] = useState<WorkflowTab[]>(() => {
    try {
      const raw = localStorage.getItem(TABS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  });
  const [activeTabKey, setActiveTabKey] = useState<string | null>(() => {
    try { return localStorage.getItem(ACTIVE_TAB_STORAGE_KEY) || null; } catch { return null; }
  });
  const tabsHydratedRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      setRunningTabKeys(getAllRunningTabKeys());
      const st = getTabRunState(activeTabKey);
      if (st) {
        setIsRunning(st.isRunning);
        setRunningNodeIds(new Set(st.runningNodeIds));
        setChatMessages(st.chatMessages as any);
      } else {
        setIsRunning(false);
        setRunningNodeIds(new Set());
      }
    };
    sync();
    return subscribeWorkflowRunner(sync);
  }, [activeTabKey]);
  const [wfPropsOpen, setWfPropsOpen] = useState(false);
  const [wfPropsTab, setWfPropsTab] = useState<'logging' | 'general'>('general');
  const [wfProperties, setWfProperties] = useState<{ logging: { storage_target: 'database' | 'file' | 'both' | 'none'; file_path: string; retention_days: number; override_mode: 'component' | 'override'; level: 'off' | 'error' | 'normal' | 'verbose' } }>({ logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } });
  const navigate = useNavigate();
  const buildFlowSnapshot = useCallback((name: string, nList: WorkflowNode[], eList: WorkflowEdge[], vList: FlowVariable[], propsObj: any) =>
    JSON.stringify({
      name: (name || '').trim(),
      nodes: nList.map(n => ({ id: n.id, type: n.type, x: n.x, y: n.y, config: n.config })),
      edges: eList.map(e => ({ id: e.id, source: e.source, target: e.target, label: e.label || '', condition: e.condition || '' })),
      variables: vList.map(v => ({ name: v.name, type: v.type, defaultValue: v.defaultValue })),
      properties: propsObj,
    }), []);
  const lastSavedSnapshotRef = useRef<string>(JSON.stringify({
    name: '', nodes: [], edges: [], variables: [],
    properties: { logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } },
  }));
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [showLeaveDiff, setShowLeaveDiff] = useState(false);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [showSaveDiff, setShowSaveDiff] = useState(false);
  const pendingLeaveActionRef = useRef<(() => void) | null>(null);
  const bypassLeaveGuardRef = useRef(false);

  const hasUnsavedChanges = useCallback(() => {
    if (!selectedFlow && nodes.length === 0 && edges.length === 0 && !newFlowName.trim()) {
      return false;
    }
    return buildFlowSnapshot(selectedFlow?.flow_name || newFlowName, nodes, edges, flowVariables, wfProperties) !== lastSavedSnapshotRef.current;
  }, [buildFlowSnapshot, selectedFlow, newFlowName, nodes, edges, flowVariables, wfProperties]);

  const getUnsavedChangesList = useCallback((): string[] => {
    try {
      const prev = JSON.parse(lastSavedSnapshotRef.current || '{}');
      const cur = JSON.parse(buildFlowSnapshot(selectedFlow?.flow_name || newFlowName, nodes, edges, flowVariables, wfProperties));
      const diffs: string[] = [];
      if ((prev.name || '') !== (cur.name || '')) {
        diffs.push(`Flow name: "${prev.name || '(unnamed)'}" -> "${cur.name || '(unnamed)'}"`);
      }
      const prevNodes = new Map<string, any>((prev.nodes || []).map((n: any) => [n.id, n]));
      const curNodes = new Map<string, any>((cur.nodes || []).map((n: any) => [n.id, n]));
      const nodeLabel = (n: any) => n?.config?.node_name?.trim() || getComponent(n?.type)?.name || n?.type || n?.id;
      for (const [id, n] of curNodes) {
        if (!prevNodes.has(id)) {
          diffs.push(`+ Added component: ${nodeLabel(n)}`);
        } else {
          const pn = prevNodes.get(id);
          const pCfg = pn.config || {};
          const cCfg = n.config || {};
          const keys = Array.from(new Set([...Object.keys(pCfg), ...Object.keys(cCfg)]));
          const changedKeys = keys.filter((k) => JSON.stringify(pCfg[k]) !== JSON.stringify(cCfg[k]));
          if (changedKeys.length > 0) {
            diffs.push(`~ Modified ${nodeLabel(n)} (${changedKeys.join(', ')})`);
          } else if (pn.x !== n.x || pn.y !== n.y) {
            diffs.push(`~ Moved component: ${nodeLabel(n)}`);
          }
        }
      }
      for (const [id, pn] of prevNodes) {
        if (!curNodes.has(id)) diffs.push(`- Removed component: ${nodeLabel(pn)}`);
      }
      const edgeKey = (e: any) => `${e.source}->${e.target}|${e.label || ''}|${e.condition || ''}`;
      const prevEdges = new Set((prev.edges || []).map(edgeKey));
      const curEdges = new Set((cur.edges || []).map(edgeKey));
      for (const e of cur.edges || []) {
        if (!prevEdges.has(edgeKey(e))) diffs.push(`+ Added connection: ${e.source} -> ${e.target}`);
      }
      for (const e of prev.edges || []) {
        if (!curEdges.has(edgeKey(e))) diffs.push(`- Removed connection: ${e.source} -> ${e.target}`);
      }
      const prevVars = new Map<string, any>((prev.variables || []).map((v: any) => [v.name, v]));
      const curVars = new Map<string, any>((cur.variables || []).map((v: any) => [v.name, v]));
      for (const [name, v] of curVars) {
        if (!prevVars.has(name)) diffs.push(`+ Added variable: ${name} (${v.type})`);
        else if (JSON.stringify(prevVars.get(name)) !== JSON.stringify(v)) diffs.push(`~ Modified variable: ${name}`);
      }
      for (const name of prevVars.keys()) {
        if (!curVars.has(name)) diffs.push(`- Removed variable: ${name}`);
      }
      if (JSON.stringify(prev.properties || {}) !== JSON.stringify(cur.properties || {})) {
        diffs.push('~ Updated workflow properties');
      }
      return diffs.length > 0 ? diffs : ['Minor layout or metadata changes'];
    } catch {
      return ['Workflow changes detected'];
    }
  }, [buildFlowSnapshot, selectedFlow, newFlowName, nodes, edges, flowVariables, wfProperties]);

  const guardUnsavedLeave = useCallback((action: () => void) => {
    if (bypassLeaveGuardRef.current || !hasUnsavedChanges()) { action(); return; }
    pendingLeaveActionRef.current = action;
    setLeaveConfirmOpen(true);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    (window as any).__loadaiGuardLeave = guardUnsavedLeave;
    return () => {
      delete (window as any).__loadaiGuardLeave;
    };
  }, [guardUnsavedLeave]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (hasUnsavedChanges()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (bypassLeaveGuardRef.current || !hasUnsavedChanges()) return;
      const anchor = (e.target as HTMLElement | null)?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target === '_blank') return;
      const dest = new URL(anchor.href, window.location.origin);
      if (dest.origin === window.location.origin && dest.pathname !== window.location.pathname) {
        e.preventDefault(); e.stopPropagation();
        guardUnsavedLeave(() => {
          bypassLeaveGuardRef.current = true;
          navigate(dest.pathname + dest.search + dest.hash);
          setTimeout(() => { bypassLeaveGuardRef.current = false; }, 100);
        });
      }
    };
    document.addEventListener('click', onDocClick, true);
    return () => document.removeEventListener('click', onDocClick, true);
  }, [hasUnsavedChanges, guardUnsavedLeave, navigate]);

  const canvasRef = useRef<HTMLDivElement>(null);
  const nodeIdCounter = useRef(0);

  const applyTabToCanvas = useCallback((tab: WorkflowTab | null) => {
    if (!tab) {
      setSelectedFlow(null); setNewFlowName(''); setNodes([]); setEdges([]); setFlowVariables([]);
      setConnectingFrom(null); setSelectedNode(null); setSelectedEdge(null);
      lastSavedSnapshotRef.current = JSON.stringify({
        name: '', nodes: [], edges: [], variables: [],
        properties: { logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } },
      });
      return;
    }
    setSelectedFlow(tab.flow);
    setNewFlowName(tab.newFlowName || '');
    setNodes(Array.isArray(tab.nodes) ? tab.nodes : []);
    setEdges(Array.isArray(tab.edges) ? tab.edges : []);
    setFlowVariables(Array.isArray(tab.flowVariables) ? tab.flowVariables : []);
    if (tab.wfProperties) setWfProperties(tab.wfProperties);
    setConnectingFrom(null); setSelectedNode(null); setSelectedEdge(null);
    const freshSnap = buildFlowSnapshot(tab.flow?.flow_name || tab.newFlowName || '', tab.nodes || [], tab.edges || [], tab.flowVariables || [], tab.wfProperties || wfProperties);
    lastSavedSnapshotRef.current = tab.flow ? freshSnap : (tab.lastSavedSnapshot || freshSnap);
    const maxId = (tab.nodes || []).reduce((m, n) => Math.max(m, parseInt(String(n.id || '').replace('node-', '')) || 0), 0);
    nodeIdCounter.current = maxId + 1;
  }, [buildFlowSnapshot, wfProperties]);

  useEffect(() => {
    if (tabsHydratedRef.current) return;
    tabsHydratedRef.current = true;
    if (openTabs.length > 0) {
      const target = openTabs.find((t) => t.key === activeTabKey) || openTabs[0];
      if (target) {
        if (target.key !== activeTabKey) setActiveTabKey(target.key);
        applyTabToCanvas(target);
      }
    }
  }, [openTabs, activeTabKey, applyTabToCanvas]);

  useEffect(() => {
    if (!tabsHydratedRef.current) return;
    if (!activeTabKey) {
      try { localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(openTabs)); localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY); } catch {}
      return;
    }
    setOpenTabs((prev) => {
      const idx = prev.findIndex((t) => t.key === activeTabKey);
      if (idx === -1) return prev;
      const cur = prev[idx];
      const nextTab: WorkflowTab = { ...cur, flow: selectedFlow, newFlowName, nodes, edges, flowVariables, wfProperties, lastSavedSnapshot: lastSavedSnapshotRef.current };
      if (cur.flow === nextTab.flow && cur.newFlowName === nextTab.newFlowName && cur.nodes === nextTab.nodes && cur.edges === nextTab.edges && cur.flowVariables === nextTab.flowVariables && cur.wfProperties === nextTab.wfProperties && cur.lastSavedSnapshot === nextTab.lastSavedSnapshot) return prev;
      const next = [...prev];
      next[idx] = nextTab;
      try { localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(next)); localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTabKey); } catch {}
      return next;
    });
  }, [activeTabKey, selectedFlow, newFlowName, nodes, edges, flowVariables, wfProperties]);

  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(openTabs));
      if (activeTabKey) localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTabKey);
      else localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
    } catch {}
  }, [openTabs, activeTabKey]);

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

  const switchToTab = (tabKey: string) => {
    if (tabKey === activeTabKey) return;
    const target = openTabs.find((t) => t.key === tabKey);
    if (!target) return;
    setActiveTabKey(tabKey);
    applyTabToCanvas(target);
  };

  const closeTab = (tabKey: string, skipGuard = false) => {
    const target = openTabs.find((t) => t.key === tabKey);
    if (!target) return;
    const isTargetActive = tabKey === activeTabKey;
    const curName = isTargetActive ? (selectedFlow?.flow_name || newFlowName) : (target.flow?.flow_name || target.newFlowName);
    const curNodes = isTargetActive ? nodes : target.nodes;
    const curEdges = isTargetActive ? edges : target.edges;
    const curVars = isTargetActive ? flowVariables : target.flowVariables;
    const curProps = isTargetActive ? wfProperties : target.wfProperties;
    const snap = isTargetActive ? lastSavedSnapshotRef.current : target.lastSavedSnapshot;
    const isDirty = (Boolean(target.flow) || curNodes.length > 0 || curEdges.length > 0 || Boolean(curName.trim())) &&
      buildFlowSnapshot(curName, curNodes, curEdges, curVars, curProps) !== snap;

    if (!skipGuard && isDirty) {
      if (!isTargetActive) { setActiveTabKey(tabKey); applyTabToCanvas(target); }
      pendingLeaveActionRef.current = () => closeTab(tabKey, true);
      setLeaveConfirmOpen(true);
      return;
    }

    const idx = openTabs.findIndex((t) => t.key === tabKey);
    const remaining = openTabs.filter((t) => t.key !== tabKey);
    setOpenTabs(remaining);
    if (isTargetActive) {
      const nextTab = remaining[idx] || remaining[idx - 1] || null;
      setActiveTabKey(nextTab ? nextTab.key : null);
      applyTabToCanvas(nextTab);
    }
  };

  const loadFlow = (flow: FlowData, _skipGuard = false) => {
    const tabKey = `flow-${flow.id}`;
    const existing = openTabs.find((t) => t.key === tabKey);
    if (existing) { setActiveTabKey(tabKey); applyTabToCanvas(existing); return; }
    try {
      const states = typeof flow.states === 'string' ? JSON.parse(flow.states) : flow.states || [];
      const rawEdges = typeof flow.edges === 'string' ? JSON.parse(flow.edges) : flow.edges || [];
      const variables = typeof flow.variables === 'string' ? JSON.parse(flow.variables) : flow.variables || [];
      const loadedNodes: WorkflowNode[] = states.map((state: any, index: number) => ({
        id: state.id || `node-${index}`,
        type: state.type || state.data?.nodeType || 'unknown',
        x: state.position?.x || 100 + index * 50,
        y: state.position?.y || 100 + index * 50,
        config: state.data?.config || state.data || {},
      }));
      const loadedEdges: WorkflowEdge[] = rawEdges.map((edge: any, index: number) => ({
        id: edge.id || `edge-${index}`,
        source: edge.source || edge.sourceHandle || '',
        target: edge.target || edge.targetHandle || '',
        label: edge.label || '',
      }));
      const normalizedVariables = variables.map((v: any) => ({
        name: v.name || '', type: v.type || 'string',
        defaultValue: v.defaultValue || '', currentValue: v.currentValue || v.defaultValue || '',
      }));
      let finalVars = normalizedVariables;
      if (finalVars.length === 0) {
        try { const c = localStorage.getItem(`loadai_flow_vars_${flow.id}`); if (c) finalVars = JSON.parse(c); } catch {}
      }
      const p = (flow as any).properties || {};
      const nextProps = { logging: { storage_target: p.logging?.storage_target || 'database', file_path: p.logging?.file_path || 'logs/workflow_executions.jsonl', retention_days: p.logging?.retention_days ?? 30, override_mode: p.logging?.override_mode || 'component', level: p.logging?.level || 'normal' } };
      const snap = buildFlowSnapshot(flow.flow_name, loadedNodes, loadedEdges, finalVars, nextProps);
      const newTab: WorkflowTab = { key: tabKey, flow, newFlowName: '', nodes: loadedNodes, edges: loadedEdges, flowVariables: finalVars, wfProperties: nextProps, lastSavedSnapshot: snap };
      setOpenTabs((prev) => [...prev.filter((t) => t.key !== tabKey), newTab]);
      setActiveTabKey(tabKey);
      applyTabToCanvas(newTab);
    } catch (err) { console.error('Failed to load flow:', err); }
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

  const saveCurrentFlow = async (skipOverwritePrompt = false): Promise<boolean> => {
    const targetName = (selectedFlow?.flow_name || newFlowName).trim();
    if (!targetName) {
      showToast('Please enter a flow name', 'error');
      return false;
    }
    if (flows.some(f => f.id !== selectedFlow?.id && f.flow_name.trim().toLowerCase() === targetName.toLowerCase())) {
      showToast(`A flow named "${targetName}" already exists`, 'error');
      return false;
    }

    if (selectedFlow && !skipOverwritePrompt) {
      if (!hasUnsavedChanges()) {
        showToast('No changes to save', 'info');
        return true;
      }
      const parseCount = (val: unknown) => {
        if (Array.isArray(val)) return val.length;
        if (typeof val === 'string' && val.trim()) {
          try {
            const parsed = JSON.parse(val);
            return Array.isArray(parsed) ? parsed.length : 0;
          } catch {
            return 0;
          }
        }
        return 0;
      };
      const hasExistingContent =
        parseCount(selectedFlow.states) > 0 ||
        parseCount(selectedFlow.edges) > 0 ||
        nodes.length > 0 ||
        edges.length > 0;
      if (hasExistingContent) {
        setShowSaveDiff(false);
        setSaveConfirmOpen(true);
        return false;
      }
    }
    
    const flowData = {
      flow_name: targetName,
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
        const saved = await response.json().catch(() => null);
        const nextId = selectedFlow?.id || saved?.id;
        const nextSnap = buildFlowSnapshot(saved?.flow_name || targetName, nodes, edges, flowVariables, wfProperties);
        lastSavedSnapshotRef.current = nextSnap;
        if (nextId) {
          const nextFlowObj: FlowData = {
            id: nextId,
            flow_name: saved?.flow_name || targetName,
            description: flowData.description,
            is_main: flowData.is_main,
            states: flowData.states,
            edges: flowData.edges,
            variables: flowData.variables,
          };
          const nextKey = `flow-${nextId}`;
          setSelectedFlow(nextFlowObj);
          setOpenTabs((prev) => {
            const exists = prev.some((t) => t.key === activeTabKey || t.key === nextKey);
            if (!exists) return [...prev, { key: nextKey, flow: nextFlowObj, newFlowName: '', nodes, edges, flowVariables, wfProperties, lastSavedSnapshot: nextSnap }];
            return prev.map((t) => (t.key === activeTabKey || t.key === nextKey) ? { ...t, key: nextKey, flow: nextFlowObj, newFlowName: '', lastSavedSnapshot: nextSnap } : t);
          });
          setActiveTabKey(nextKey);
        }
        showToast('Flow saved successfully!');
        fetchFlows();
        setNewFlowName('');
        return true;
      } else {
        const err = await response.json().catch(() => ({}));
        showToast(err.detail || 'Error saving the flow', 'error');
        return false;
      }
    } catch (err) {
      console.error('Failed to save flow:', err);
      showToast('Error saving the flow', 'error');
      return false;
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
        closeTab(`flow-${flow.id}`, true);
        fetchFlows();
      } else {
        showToast('Failed to delete flow');
      }
    } catch (err) {
      console.error('Failed to delete flow:', err);
      showToast('Failed to delete flow');
    }
  };

  const createNewFlow = (_skipGuard = false) => {
    const newKey = `new-${Date.now()}`;
    const defaultProps = { logging: { storage_target: 'database' as const, file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component' as const, level: 'normal' as const } };
    const snap = buildFlowSnapshot('', [], [], [], defaultProps);
    const tab: WorkflowTab = { key: newKey, flow: null, newFlowName: '', nodes: [], edges: [], flowVariables: [], wfProperties: defaultProps, lastSavedSnapshot: snap };
    setOpenTabs((prev) => [...prev, tab]);
    setActiveTabKey(newKey);
    applyTabToCanvas(tab);
  };

  const cancelConnection = () => {
    setConnectingFrom(null);
    setIsDraggingConnection(false);
    setDragConnectionEnd(null);
    setSnapTargetNodeId(null);
    dragStartPosRef.current = null;
  };

  const startConnection = (nodeId: string, e?: React.MouseEvent) => {
    if (connectingFrom === null) {
      setConnectingFrom(nodeId);
      setSnapTargetNodeId(null);
      if (e) {
        dragStartPosRef.current = { x: e.clientX, y: e.clientY };
        setIsDraggingConnection(true);
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect) {
          setDragConnectionEnd({
            x: (e.clientX - rect.left + (canvasRef.current?.scrollLeft || 0)) / canvasZoom,
            y: (e.clientY - rect.top + (canvasRef.current?.scrollTop || 0)) / canvasZoom,
          });
        }
      }
    } else if (connectingFrom !== nodeId) {
      setEdges(prev => {
        if (prev.some(ed => ed.source === connectingFrom && ed.target === nodeId)) return prev;
        return [...prev, {
          id: `edge-${Date.now()}`,
          source: connectingFrom,
          target: nodeId,
          conditionType: 'always',
        }];
      });
      cancelConnection();
    } else {
      cancelConnection();
    }
  };

  const handleConnectionDrag = (e: React.MouseEvent) => {
    if ((isDraggingConnection || connectingFrom) && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const cx = (e.clientX - rect.left + canvasRef.current.scrollLeft) / canvasZoom;
      const cy = (e.clientY - rect.top + canvasRef.current.scrollTop) / canvasZoom;

      // Magnetic snap to closest valid target input port (within 56px) or card body
      let bestTarget: WorkflowNode | null = null;
      let bestDist = 56;
      for (const cand of nodes) {
        if (cand.id === connectingFrom || cand.type === 'trigger-manual') continue;
        if (edges.some(ed => ed.source === connectingFrom && ed.target === cand.id)) continue;
        const portX = cand.x - 11;
        const portY = cand.y + (nodeHeights[cand.id] || 120) / 2;
        const dist = Math.hypot(cx - portX, cy - portY);
        const insideCard = cx >= cand.x - 16 && cx <= cand.x + 260 && cy >= cand.y - 8 && cy <= cand.y + (nodeHeights[cand.id] || 120) + 8;
        if (dist < bestDist) {
          bestDist = dist;
          bestTarget = cand;
        } else if (insideCard && !bestTarget) {
          bestTarget = cand;
        }
      }

      if (bestTarget) {
        setSnapTargetNodeId(bestTarget.id);
        setDragConnectionEnd({
          x: bestTarget.x - 11,
          y: bestTarget.y + (nodeHeights[bestTarget.id] || 120) / 2,
        });
      } else {
        setSnapTargetNodeId(null);
        setDragConnectionEnd({ x: cx, y: cy });
      }
    }
  };

  const endConnectionDrag = (targetNodeId?: string) => {
    const startPos = dragStartPosRef.current;
    const wasRealDrag = startPos && dragConnectionEnd ? true : false;
    const resolvedTarget = targetNodeId || snapTargetNodeId || undefined;
    justDraggedConnectionRef.current = true;
    setTimeout(() => { justDraggedConnectionRef.current = false; }, 120);
    if (connectingFrom && resolvedTarget && connectingFrom !== resolvedTarget) {
      setEdges(prev => {
        if (prev.some(e => e.source === connectingFrom && e.target === resolvedTarget)) return prev;
        return [...prev, {
          id: `edge-${Date.now()}`,
          source: connectingFrom,
          target: resolvedTarget,
          conditionType: 'always',
        }];
      });
      cancelConnection();
      return;
    }
    if (wasRealDrag) {
      cancelConnection();
    }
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
      setRunningNodeIds(new Set());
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
    const timeoutMs = node.type === 'vectorvault-trainer' ? 300000 : 180000;
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${API_BASE_URL}/workflow-components/${node.type}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          component_type: node.type,
          inputs: {
            ...((() => {
              const inSrcs = edges.filter(e => e.target === node.id).map(e => e.source).filter(sid => nodeOutputsRef.current[sid] !== undefined);
              if (inSrcs.length === 1) {
                const d = nodeOutputsRef.current[inSrcs[0]];
                return Array.isArray(d) ? { records: d, items: d } : (d || {});
              }
              return lastNodeOutputRef.current || {};
            })()),
            ...(node.type === 'merge' ? Object.fromEntries(
              Object.entries(config).filter(([k, v]) => /^source[0-9]+$/.test(k) && typeof v === 'string')
                .map(([k, v]) => { const m = /^\{\{([^.}]+)\.output\}\}$/.exec(String(v)); return [k, m ? (nodeOutputsRef.current[m[1]] ?? null) : v]; })
            ) : {}),
            _flow_variables: { ...Object.fromEntries(flowVariables.map(v => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])), ...runtimeVarsRef.current } },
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
    if (activeTabKey) clearTabChat(activeTabKey);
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
    items: allComponents.filter(c => c.category === cat.id && c.name !== 'Conditional Branch'),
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
    const x = (e.clientX - rect.left + canvasRef.current.scrollLeft) / canvasZoom - 130;
    const y = (e.clientY - rect.top + canvasRef.current.scrollTop) / canvasZoom - 50;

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
    if (e.button !== 0 || !canvasRef.current) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const node = nodes.find(n => n.id === nodeId);
    if (!node) return;

    const startNodeX = node.x;
    const startNodeY = node.y;
    let dragged = false;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if ((moveEvent.buttons & 1) === 0) {
        onMouseUp();
        return;
      }
      const deltaX = (moveEvent.clientX - startX) / canvasZoom;
      const deltaY = (moveEvent.clientY - startY) / canvasZoom;
      if (!dragged && Math.hypot(deltaX, deltaY) < 4) return;
      dragged = true;

      setNodes(prev => prev.map(n =>
        n.id === nodeId
          ? { ...n, x: Math.max(0, startNodeX + deltaX), y: Math.max(0, startNodeY + deltaY) }
          : n
      ));
    };

    const onMouseUp = () => {
      if (dragged) {
        justDraggedNodeRef.current = true;
        setTimeout(() => { justDraggedNodeRef.current = false; }, 120);
      }
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('blur', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('blur', onMouseUp);
  }, [nodes, canvasZoom]);

  const deleteNode = async (nodeId: string) => {
    const target = nodes.find(n => n.id === nodeId);
    const label = target?.config?.node_name?.trim() || target?.config?.template_name || getComponent(target?.type || '')?.name || target?.type || 'this component';
    if (!await confirmDialog(`Are you sure you want to delete "${label}" from the workflow?`)) {
      return;
    }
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

  const closeCurrentFlow = (skipGuard = false) => {
    if (activeTabKey) { closeTab(activeTabKey, skipGuard); return; }
    if (!skipGuard) { guardUnsavedLeave(() => closeCurrentFlow(true)); return; }
    applyTabToCanvas(null);
    setChatMessages([]);
  };

  const runFlow = async () => {
    if (nodes.length === 0) {
      showToast('There are no components in the flow to run');
      return;
    }
    const runTabKey = activeTabKey || (selectedFlow ? `flow-${selectedFlow.id}` : 'default-run-tab');
    if (isRunning || getTabRunState(runTabKey)?.isRunning) {
      stopWorkflowRun(runTabKey);
      return;
    }
    setSidebarTab(4);
    startBackgroundWorkflowRun({
      tabKey: runTabKey,
      flowId: selectedFlow?.id,
      flowName: selectedFlow?.flow_name || newFlowName || 'Unnamed',
      nodes, edges, flowVariables, wfProperties,
      onUpdateVariables: setFlowVariables,
    });
    return;
    
    if (isRunning) {
      // Stop running
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeIds(new Set());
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
    const workflowStartTime = Date.now();
    isRunningRef.current = true;
    runTraceRef.current = [];
    lastNodeOutputRef.current = null;
    runtimeVarsRef.current = {};
    loopRuntimeRef.current = {};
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
    // Topological execution with parallel wave execution for fan-out branches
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

    const hasLoops = order.some(id => {
      const t = nodes.find(n => n.id === id)?.type;
      return t === 'loop' || t === 'loop_end';
    });

    if (!hasLoops) {
      const reachableSet = new Set(order);
      const inDegree = new Map<string, number>();
      order.forEach(id => {
        const deps = edges.filter(e => e.target === id && reachableSet.has(e.source));
        inDegree.set(id, deps.length);
      });
      const completed = new Set<string>();
      while (completed.size < order.length && isRunningRef.current) {
        const readyBatch = order.filter(id => !completed.has(id) && (inDegree.get(id) || 0) === 0);
        if (readyBatch.length === 0) break;
        await Promise.all(readyBatch.map(nid => executeFlowFromNode(nid, true)));
        if (!isRunningRef.current) break;
        for (const nid of readyBatch) {
          completed.add(nid);
          for (const e of edges.filter(edge => edge.source === nid && reachableSet.has(edge.target))) {
            inDegree.set(e.target, Math.max(0, (inDegree.get(e.target) || 0) - 1));
          }
        }
      }
    } else {
      let stepIdx = 0;
      let safetySteps = 0;
      while (stepIdx < order.length && safetySteps < 5000) {
        if (!isRunningRef.current) break;
        safetySteps += 1;
        loopJumpRef.current = null;
        const nid = order[stepIdx];
        await executeFlowFromNode(nid, true);
        if (!isRunningRef.current) break;
        const jump = loopJumpRef.current as { jumpToNodeId?: string; exitAfterNodeId?: string } | null;
        if (jump?.jumpToNodeId) {
          const targetIdx = order.indexOf(jump.jumpToNodeId);
          if (targetIdx >= 0) {
            stepIdx = targetIdx;
            continue;
          }
        }
        if (jump?.exitAfterNodeId) {
          const endIdx = order.indexOf(jump.exitAfterNodeId);
          if (endIdx >= 0) {
            stepIdx = endIdx + 1;
            continue;
          }
        }
        stepIdx += 1;
      }
    }
    if (isRunningRef.current) {
      setChatMessages(prev => [...prev, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: 'Workflow finished successfully!', timestamp: new Date(), durationMs: Date.now() - workflowStartTime }]);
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
                      ...(s.error ? { error: s.error } : {}),
                    };
                  });
                const latestErr = [...rawSteps].reverse().find(s => s.error)?.error || '';
                return {
                  steps_executed: order.length,
                  override_mode: wfProperties.logging.override_mode,
                  log_level: effLevel,
                  ...(latestErr ? { error: latestErr } : {}),
                  steps: shapedSteps,
                };
              })(),
            }),
          }).catch((e) => console.error('Failed to record flow log:', e));
        }
      }
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeIds(new Set());
    }
  };

  const executeFlowFromNode = async (nodeId: string, singleStep = false): Promise<void> => {
    if (!isRunningRef.current) return;
    
    const node = nodes.find(n => n.id === nodeId);
    if (!node) {
      isRunningRef.current = false;
      setIsRunning(false);
      setRunningNodeIds(new Set());
      return;
    }
    
    // Highlight current node
    setRunningNodeIds(prev => new Set(prev).add(nodeId));
    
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
    } else if (VECTOR_NODE_TYPES.has(node.type) || ['slack', 'slack-source', 'slack-target', 'airtable', 'airtable-source', 'airtable-target', 'google-sheets', 'google-sheets-source', 'google-sheets-target', 'gmail', 'gmail-source', 'pipedream', 'mcp-source'].includes(node.type)) {
      await executeVectorNode(node, componentName);
    } else if (node.type === 'loop') {
      const cfg = node.config || {};
      const loopMode = String(cfg.loop_mode || 'For Each (Container)');
      const isForEach = loopMode.startsWith('For Each');
      const idxVar = String(cfg.index_variable || cfg.index_var || 'index').trim() || 'index';
      const itemVar = String(cfg.loop_variable || 'item').trim() || 'item';
      const maxIter = Math.max(1, Number(cfg.max_iterations ?? 1000) || 1000);
      const startVal = Number(cfg.range_start ?? 0);
      const endVal = Number(cfg.range_end ?? 10);
      const stepVal = isForEach ? 1 : (Number(cfg.range_step ?? 1) || 1);
      const inclusive = Boolean(cfg.range_inclusive);
      let state = loopRuntimeRef.current[node.id];
      if (!state) {
        if (isForEach) {
          const prevOut = lastNodeOutputRef.current || {};
          const rawList = Array.isArray(prevOut.records) ? prevOut.records : Array.isArray(prevOut.items) ? prevOut.items : Array.isArray(prevOut) ? prevOut : [];
          state = { current: 0, iteration: 0, active: true, mode: 'foreach', items: rawList.slice(0, maxIter), aggregated: [] };
        } else {
          state = { current: startVal, iteration: 0, active: true, mode: 'range', aggregated: [] };
        }
      }
      const shouldContinue = isForEach
        ? state.current < (state.items?.length || 0)
        : (state.iteration < maxIter && (stepVal >= 0 ? (inclusive ? state.current <= endVal : state.current < endVal) : (inclusive ? state.current >= endVal : state.current > endVal)));
      if (!shouldContinue) {
        const finalRecords = state.aggregated || [];
        delete loopRuntimeRef.current[node.id];
        const endNode = nodes.find(n => n.type === 'loop_end' && (n.config?.paired_loop_id === node.id || !n.config?.paired_loop_id));
        if (isForEach) {
          const summaryOut = { records: finalRecords, items: finalRecords, iterations_completed: state.iteration, loop_completed: true };
          lastNodeOutputRef.current = summaryOut;
          nodeOutputsRef.current[node.id] = summaryOut;
          if (endNode) nodeOutputsRef.current[endNode.id] = summaryOut;
        }
        setChatMessages(prev => [...prev, {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          sender: 'bot',
          text: `? ${componentName} completed (${state.iteration} iteration${state.iteration === 1 ? '' : 's'}).`,
          timestamp: new Date(),
        }]);
        if (singleStep) {
          loopJumpRef.current = { exitAfterNodeId: endNode ? endNode.id : node.id };
          return;
        }
        if (endNode) {
          const afterEnd = edges.find(e => e.source === endNode.id);
          if (afterEnd) { await executeFlowFromNode(afterEnd.target); return; }
        }
        isRunningRef.current = false;
        setIsRunning(false);
        setRunningNodeIds(new Set());
        setChatMessages(prev => [...prev, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: '? Flow finished successfully!', timestamp: new Date() }]);
        return;
      }
      state.iteration += 1;
      loopRuntimeRef.current[node.id] = state;
      runtimeVarsRef.current[idxVar] = state.current;
      if (isForEach && state.items) {
        const curItem = state.items[state.current];
        const iterRec = curItem && typeof curItem === 'object' ? curItem : { value: curItem };
        runtimeVarsRef.current[itemVar] = curItem;
        const iterPayload = { records: [iterRec], items: [iterRec], current_item: curItem, current_index: state.current, iteration: state.iteration, total_iterations: state.items.length };
        lastNodeOutputRef.current = iterPayload;
        nodeOutputsRef.current[node.id] = iterPayload;
        setChatMessages(prev => [...prev, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'bot', text: `?? ${componentName} ? Iteration ${state.iteration}/${state.items!.length}`, timestamp: new Date() }]);
      } else {
        setFlowVariables(prev => prev.map(v => v.name === idxVar ? { ...v, currentValue: String(state.current) } : v));
        setChatMessages(prev => [...prev, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'bot', text: `?? ${componentName} ? Pass #${state.iteration} (${idxVar} = ${state.current})`, timestamp: new Date() }]);
      }
    } else if (node.type === 'loop_end') {
      const cfg = node.config || {};
      const pairedId = String(cfg.paired_loop_id || '').trim() || nodes.find(n => n.type === 'loop')?.id || '';
      const loopNode = nodes.find(n => n.id === pairedId);
      if (loopNode && loopRuntimeRef.current[loopNode.id]) {
        const lCfg = loopNode.config || {};
        const isForEach = String(lCfg.loop_mode || 'For Each (Container)').startsWith('For Each');
        const stepVal = isForEach ? 1 : (Number(lCfg.range_step ?? 1) || 1);
        const idxVar = String(lCfg.index_variable || lCfg.index_var || 'index').trim() || 'index';
        const st = loopRuntimeRef.current[loopNode.id];
        const bodyOut = lastNodeOutputRef.current || {};
        if (Array.isArray(bodyOut.records) && bodyOut.records.length > 0) {
          st.aggregated = [...(st.aggregated || []), ...bodyOut.records];
        } else if (st.mode === 'foreach' && st.items && st.current < st.items.length) {
          st.aggregated = [...(st.aggregated || []), st.items[st.current]];
        }
        st.current += stepVal;
        runtimeVarsRef.current[idxVar] = st.current;
        if (!isForEach) {
          setFlowVariables(prev => prev.map(v => v.name === idxVar ? { ...v, currentValue: String(st.current) } : v));
        }
        if (singleStep) {
          loopJumpRef.current = { jumpToNodeId: loopNode.id };
        } else {
          await executeFlowFromNode(loopNode.id);
          return;
        }
      }
    } else {
      // Other node types - just simulate for now
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    
    // Check if stopped during execution
    if (!isRunningRef.current) {
      setRunningNodeIds(new Set());
      return;
    }
    
    const elapsed = Date.now() - startTime;
    setChatMessages(prev => {
      const next = [...prev];
      const runIdx = next.findIndex(m => m.id === nodeMessage.id);
      if (runIdx >= 0) {
        if (next.length > runIdx + 1) {
          for (let i = next.length - 1; i > runIdx; i--) {
            if (next[i].sender === 'bot' || next[i].sender === 'system') {
              next[i] = { ...next[i], durationMs: elapsed };
              break;
            }
          }
        } else {
          next[runIdx] = { ...next[runIdx], durationMs: elapsed };
        }
      }
      return next;
    });
    const stepMsgs = chatMessagesRef.current.slice(msgStartIdx).map(m => ({ sender: m.sender, text: m.text }));
    const errMsgObj = [...stepMsgs].reverse().find(m => /error|failed|exception|unauthorized|invalid|timeout/i.test(m.text));
    const stepErrorText = errMsgObj ? errMsgObj.text.replace(/^[???\s]+/, '').trim() : '';
    const stepFailed = !isRunningRef.current || Boolean(stepErrorText);
    runTraceRef.current.push({
      node_id: node.id,
      node_type: node.type,
      name: componentName,
      status: stepFailed ? 'error' : 'completed',
      ...(stepFailed ? { error: stepErrorText || 'Step execution failed' } : {}),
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
      setRunningNodeIds(new Set());
      return;
    }
    
    setRunningNodeIds(prev => { const next = new Set(prev); next.delete(nodeId); return next; });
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
      setRunningNodeIds(new Set());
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
        position: 'absolute', top: 0, left: leftPanelCollapsed ? 48 : 280, right: 0, height: 50, transition: 'left 0.18s ease',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16162a 100%)',
        borderBottom: '1px solid #2d2d44',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, zIndex: 10,
      }}>
        {/* Left side - Persistent Open Workflow Tabs */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0, overflowX: 'auto', mr: 1.5, py: 0.5 }}>
          {openTabs.map((tab) => {
            const isActive = tab.key === activeTabKey;
            const label = isActive
              ? (selectedFlow?.flow_name || newFlowName.trim() || 'New Flow')
              : (tab.flow?.flow_name || tab.newFlowName.trim() || 'New Flow');
            const isDirty = isActive
              ? hasUnsavedChanges()
              : (Boolean(tab.flow) || tab.nodes.length > 0 || tab.edges.length > 0) &&
                buildFlowSnapshot(tab.flow?.flow_name || tab.newFlowName || '', tab.nodes, tab.edges, tab.flowVariables, tab.wfProperties) !== tab.lastSavedSnapshot;
            const isMain = Boolean(isActive ? selectedFlow?.is_main : tab.flow?.is_main);
            return (
              <Box
                key={tab.key}
                onClick={() => switchToTab(tab.key)}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1,
                  bgcolor: isActive ? '#252540' : '#16162a',
                  px: 1.5, py: 0.6, borderRadius: 2, cursor: 'pointer', flexShrink: 0,
                  border: isActive ? '1px solid #6366f1' : '1px solid #2d2d44',
                  transition: 'all 0.15s ease',
                  '&:hover': { bgcolor: '#252540', borderColor: isActive ? '#6366f1' : '#4a4a6a' },
                }}
              >
                <Box sx={{
                  width: 24, height: 24, borderRadius: 1, color: '#fff',
                  background: isMain ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' : tab.flow ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'linear-gradient(135deg, #22c55e, #4ade80)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {isMain ? <Star sx={{ fontSize: 15 }} /> : tab.flow ? <AccountTree sx={{ fontSize: 14 }} /> : <Add sx={{ fontSize: 15 }} />}
                </Box>
                <Box>
                  <Typography sx={{ fontSize: 9.5, color: isActive ? '#a5b4fc' : '#707090', lineHeight: 1.1 }}>
                    {tab.flow ? (isActive ? 'Editing:' : 'Open:') : 'New flow:'}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: isActive ? 700 : 500, color: isActive ? '#f8fafc' : '#cbd5e1', lineHeight: 1.2, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{label}</span>{isDirty && <Box component="span" title="Unsaved changes" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: '#f59e0b', flexShrink: 0 }} />}
                    {runningTabKeys.includes(tab.key) && (
                      <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#22c55e', boxShadow: '0 0 8px #22c55e', flexShrink: 0 }} />
                    )}
                  </Typography>
                </Box>
                <IconButton
                  size="small"
                  onClick={(e) => { e.stopPropagation(); closeTab(tab.key); }}
                  title="Close tab"
                  sx={{ p: 0.25, ml: 0.25, color: '#94a3b8', '&:hover': { color: '#ef4444', bgcolor: 'rgba(239,68,68,0.14)' } }}
                >
                  <Close sx={{ fontSize: 14 }} />
                </IconButton>
              </Box>
            );
          })}

          {!selectedFlow && (
            <Box sx={{
              display: 'flex', alignItems: 'center', gap: 1,
              bgcolor: '#1a3a1a', px: 1.5, py: 0.5, borderRadius: 2,
              border: '1px solid #22c55e', flexShrink: 0,
            }}>
              <TextField
                size="small"
                placeholder="New flow name..."
                value={newFlowName}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewFlowName(val);
                  if (!activeTabKey) {
                    const newKey = `new-${Date.now()}`;
                    const snap = buildFlowSnapshot('', nodes, edges, flowVariables, wfProperties);
                    setOpenTabs((prev) => [...prev, { key: newKey, flow: null, newFlowName: val, nodes, edges, flowVariables, wfProperties, lastSavedSnapshot: snap }]);
                    setActiveTabKey(newKey);
                  }
                }}
                variant="standard"
                sx={{
                  width: 140,
                  '& .MuiInput-root': { color: '#e0e0e0', fontSize: 13, fontWeight: 600 },
                  '& .MuiInput-underline:before': { borderBottomColor: '#3d3d54' },
                  '& .MuiInput-underline:after': { borderBottomColor: '#22c55e' },
                }}
              />
            </Box>
          )}
        </Box>

        {/* Right side - Actions */}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" variant="outlined" startIcon={<Close />} onClick={() => closeCurrentFlow()}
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
          <Button size="small" variant="contained" startIcon={<Save />} onClick={() => saveCurrentFlow()}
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
        display: 'flex', flexDirection: 'column', mt: 0, overflow: 'hidden',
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
                        {renderComponentIcon(component, 17)}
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
                onClick={() => createNewFlow()}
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
                          {typeof msg.durationMs === 'number' && (
                            <Box sx={{ display: 'flex', justifyContent: 'flex-start', mt: 0.4 }}>
                              <Typography sx={{ fontSize: 9, fontFamily: 'monospace', color: '#93c5fd', bgcolor: 'rgba(15, 23, 42, 0.65)', px: 0.6, py: 0.1, borderRadius: 0.75 }}>
                                ? {msg.durationMs >= 1000 ? `${(msg.durationMs / 1000).toFixed(2)}s` : `${msg.durationMs}ms`}
                              </Typography>
                            </Box>
                          )}
                          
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
        onClick={() => { setSelectedNode(null); setSelectedEdge(null); if (connectingFrom) cancelConnection(); }}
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

        {/* Zoomable stage */}
        <Box sx={{
          position: 'relative',
          transform: `scale(${canvasZoom})`,
          transformOrigin: '0 0',
          width: Math.max(2400, ...nodes.map(n => n.x + 600)),
          height: Math.max(1600, ...nodes.map(n => n.y + (nodeHeights[n.id] || 140) + 400)),
        }}>
        {/* Render edges as SVG sized to full scrollable canvas bounds */}
        <svg style={{ 
          position: 'absolute', top: 0, left: 0, 
          width: Math.max(2400, ...nodes.map(n => n.x + 600)),
          height: Math.max(1600, ...nodes.map(n => n.y + (nodeHeights[n.id] || 140) + 400)),
          overflow: 'visible',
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
              onClick={(e) => { e.stopPropagation(); if (justDraggedNodeRef.current) return; setSelectedNode(node.id); setSelectedEdge(null); const nextOpen = !expandedCardIds[node.id];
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
                bgcolor: runningNodeIds.has(node.id) ? '#1a2a1e' : 
                         selectedNode === node.id ? '#1e1e35' : '#1a1a2e', 
                border: `2px solid ${runningNodeIds.has(node.id) ? '#22c55e' : 
                         selectedNode === node.id ? '#22c55e' : '#3d3d54'}`,
                borderRadius: 2, p: 2, cursor: 'move',
                boxShadow: runningNodeIds.has(node.id) 
                  ? '0 0 0 6px rgba(34, 197, 94, 0.3), 0 0 30px rgba(34, 197, 94, 0.4)' 
                  : selectedNode === node.id 
                    ? '0 0 0 4px rgba(34, 197, 94, 0.2), 0 8px 20px rgba(34, 197, 94, 0.15)' 
                    : '0 4px 12px rgba(0,0,0,0.3)',
                transition: 'all 0.3s',
                animation: runningNodeIds.has(node.id) ? 'pulse 1s infinite' : 'none',
                '@keyframes pulse': {
                  '0%, 100%': { boxShadow: '0 0 0 6px rgba(34, 197, 94, 0.3), 0 0 30px rgba(34, 197, 94, 0.4)' },
                  '50%': { boxShadow: '0 0 0 10px rgba(34, 197, 94, 0.1), 0 0 50px rgba(34, 197, 94, 0.6)' },
                },
                '&:hover': { borderColor: runningNodeIds.has(node.id) ? '#22c55e' : 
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
                      bgcolor: snapTargetNodeId === node.id ? '#22c55e' : (connectingFrom && connectingFrom !== node.id ? '#f59e0b' : '#4f46e5'),
                      border: '3px solid #0f0f1e',
                      boxShadow: snapTargetNodeId === node.id
                        ? '0 0 0 6px rgba(34, 197, 94, 0.45)'
                        : connectingFrom && connectingFrom !== node.id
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
                  {renderComponentIcon({ ...displayComponent, type: node.type }, 21)}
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
                      const incomingSrcId = edges.find((c: any) => (c.target ?? c.to) === node.id)?.source ?? (edges.find((c: any) => (c.target ?? c.to) === node.id) as any)?.from;
                      const incomingNode = incomingSrcId ? nodes.find((n) => n.id === incomingSrcId) : undefined;
                      const incomingSample = (incomingNode as any)?.data?.sample?.[0] || incomingNode?.config?.sample?.[0];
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
                const inNodes = edges
                  .filter((e) => e.target === node.id)
                  .map((e) => nodes.find((n) => n.id === e.source))
                  .filter((n): n is WorkflowNode => Boolean(n));
                const upNode =
                  inNodes.find((n) => (Array.isArray(n.config?.output_fields) && n.config.output_fields.length > 0) || (Array.isArray(n.config?.parsed_fields) && n.config.parsed_fields.length > 0) || (Array.isArray(n.config?.selected_fields) && n.config.selected_fields.length > 0)) ||
                  inNodes[0] ||
                  null;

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
                  const regComp = nType ? getComponent(nType) : undefined;
                  if (targetSet.size === 0 && Array.isArray(regComp?.outputFields)) {
                    regComp.outputFields.forEach((f: any) => {
                      const raw = typeof f === 'string' ? f : f?.name;
                      if (!raw || raw === 'records' || raw === 'count') return;
                      targetSet.add(String(raw).replace(/^records\[\]\./, ''));
                    });
                  }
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
                let schemaUpNode = upNode;
                const visitedUp = new Set<string>();
                while (
                  schemaUpNode &&
                  ['loop', 'loop_end', 'delay', 'log'].includes(schemaUpNode.type) &&
                  !(Array.isArray(schemaUpNode.config?.output_fields) && schemaUpNode.config.output_fields.length > 0) &&
                  !(Array.isArray(schemaUpNode.config?.selected_fields) && schemaUpNode.config.selected_fields.length > 0) &&
                  !visitedUp.has(schemaUpNode.id)
                ) {
                  visitedUp.add(schemaUpNode.id);
                  const prevEdge = edges.find((e) => e.target === schemaUpNode!.id);
                  schemaUpNode = prevEdge ? nodes.find((n) => n.id === prevEdge.source) || null : null;
                }
                const effectiveUp = schemaUpNode || upNode;
                const hasUpstreamFields = Boolean(effectiveUp);
                if (hasUpstreamFields && effectiveUp) {
                  const uCfg = effectiveUp.config || {};
                  if (effectiveUp.type === 'data-transform') {
                    (uCfg.output_mappings || []).forEach((m: any) => { const n = m?.output || m?.target || m?.to || m?.field; if (n) inSet.add(String(n)); });
                    (uCfg.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) inSet.add(String(n)); });
                  } else if (Array.isArray(uCfg.output_fields)) {
                    uCfg.output_fields.forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) inSet.add(String(n)); });
                  } else if (Array.isArray(uCfg.selected_fields)) {
                    uCfg.selected_fields.forEach((f: any) => f && inSet.add(String(f)));
                  } else if (effectiveUp.type === 'vectorvault-projector') {
                    const pTgtDims = cfg.dimensions;
                    const pVecCol = String(cfg.vector_column || 'embedding');
                    inSet.add(String(cfg.id_column || 'id'));
                    inSet.add(pTgtDims ? `${pVecCol} (${pTgtDims}D)` : `${pVecCol} (projected)`);
                  } else {
                    extractFieldsFromCfg(uCfg, inSet, effectiveUp?.type);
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
                          const explicitInList: string[] = Array.isArray(cfg.in_fields) && cfg.in_fields.length > 0
                            ? cfg.in_fields
                            : (node.type === 'data-transform' && Array.isArray(cfg.selected_fields) && cfg.selected_fields.length > 0 ? cfg.selected_fields : []);
                          const hasExplicitIn = explicitInList.length > 0;
                          const isIn = isEmbedder
                            ? (allFields.includes(fn) && (hasExplicitIn ? explicitInList.includes(fn) : inSet.has(fn)))
                            : (isSourceNode
                                ? ((hasExplicitIn ? explicitInList.includes(fn) : inSet.has(fn)) || outSet.has(fn))
                                : (inSet.has(fn) && (!hasExplicitIn || explicitInList.includes(fn))));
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

        {/* Floating Bottom-Right Zoom Controls */}
        <Box
          onClick={(e) => e.stopPropagation()}
          sx={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            bgcolor: 'rgba(26, 26, 46, 0.94)',
            backdropFilter: 'blur(8px)',
            border: '1px solid #3d3d54',
            borderRadius: 2,
            px: 1,
            py: 0.5,
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.45)',
            zIndex: 40,
          }}
        >
          <Tooltip title="Zoom out (-)" arrow>
            <IconButton
              size="small"
              onClick={() => setCanvasZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
              sx={{ color: '#e2e8f0', fontWeight: 700, width: 28, height: 28, '&:hover': { bgcolor: '#2d2d44', color: '#818cf8' } }}
            >-</IconButton>
          </Tooltip>
          <Tooltip title="Reset zoom to 100%" arrow>
            <Button
              size="small"
              onClick={() => setCanvasZoom(1)}
              sx={{
                minWidth: 50,
                px: 0.75,
                py: 0.25,
                fontSize: 11.5,
                fontWeight: 700,
                fontFamily: 'monospace',
                color: '#a5b4fc',
                '&:hover': { bgcolor: '#2d2d44' },
              }}
            >
              {Math.round(canvasZoom * 100)}%
            </Button>
          </Tooltip>
          <Tooltip title="Zoom in (+)" arrow>
            <IconButton
              size="small"
              onClick={() => setCanvasZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
              sx={{ color: '#e2e8f0', fontWeight: 700, width: 28, height: 28, '&:hover': { bgcolor: '#2d2d44', color: '#818cf8' } }}
            >
              +
            </IconButton>
          </Tooltip>
          {nodes.length > 0 && (
            <Tooltip title="Fit entire flow in view" arrow>
              <Button
                size="small"
                onClick={() => {
                  if (!canvasRef.current || nodes.length === 0) return;
                  const maxX = Math.max(...nodes.map((n) => n.x + 320));
                  const maxY = Math.max(...nodes.map((n) => n.y + (nodeHeights[n.id] || 140) + 120));
                  const fit = Math.min(canvasRef.current.clientWidth / maxX, canvasRef.current.clientHeight / maxY, 1);
                  setCanvasZoom(Math.max(0.4, Number(fit.toFixed(2))));
                  canvasRef.current.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
                }}
                sx={{
                  minWidth: 'auto',
                  px: 1,
                  py: 0.25,
                  ml: 0.25,
                  fontSize: 11,
                  fontWeight: 600,
                  textTransform: 'none',
                  color: '#cbd5e1',
                  borderLeft: '1px solid #3d3d54',
                  borderRadius: 0,
                  '&:hover': { color: '#22c55e', bgcolor: 'transparent' },
                }}
              >
                Fit
              </Button>
            </Tooltip>
          )}
        </Box>
      </Box>


      {/* Config Dialog */}
      <Dialog 
        open={configDialogOpen} 
        onClose={closeConfigDialog}
        maxWidth={isDialogMaximized ? false : (configNode?.type === "firecrawl" ? "xl" : "md")}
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
              downstreamNode={(() => {
                const outNodes = edges
                  .filter(e => e.source === configNode.id)
                  .map(e => nodes.find(n => n.id === e.target))
                  .filter((n): n is WorkflowNode => Boolean(n));
                return outNodes.find(n => (Array.isArray(n.config?.output_fields) && n.config.output_fields.length > 0) || Boolean(n.config?.table_name) || Boolean(n.config?.sheet_name)) || outNodes[0];
              })()}
              node={configNode}
              mode="transform" 
              upstreamNode={(() => {
                const resolveUp = (start?: WorkflowNode): WorkflowNode | undefined => {
                  let cur = start;
                  const seen = new Set<string>();
                  while (
                    cur &&
                    ['loop', 'loop_end', 'delay', 'log'].includes(cur.type) &&
                    !(Array.isArray(cur.config?.output_fields) && cur.config.output_fields.length > 0) &&
                    !(Array.isArray(cur.config?.parsed_fields) && cur.config.parsed_fields.length > 0) &&
                    !seen.has(cur.id)
                  ) {
                    seen.add(cur.id);
                    const e = edges.find(ed => ed.target === cur!.id);
                    cur = e ? nodes.find(n => n.id === e.source) : undefined;
                  }
                  return cur || start;
                };
                const inNodes = edges
                  .filter(e => e.target === configNode.id)
                  .map(e => resolveUp(nodes.find(n => n.id === e.source)))
                  .filter((n): n is WorkflowNode => Boolean(n));
                return (
                  inNodes.find(n => (Array.isArray(n.config?.output_fields) && n.config.output_fields.length > 0) || (Array.isArray(n.config?.parsed_fields) && n.config.parsed_fields.length > 0)) ||
                  inNodes[0]
                );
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
              allNodes={nodes}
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
                if (configNode?.type === 'loop') {
                  const idxName = String(config.index_variable || config.index_var || 'index').trim();
                  const startVal = String(config.range_start ?? 0);
                  const modeStr = String(config.loop_mode || '');
                  const extraVar = modeStr.startsWith('For Each')
                    ? { name: String(config.loop_variable || 'item').trim(), type: 'json' as const, defaultValue: '' }
                    : modeStr.startsWith('Pagination')
                    ? { name: String(config.cursor_variable || config.cursor_var || 'cursor').trim(), type: 'string' as const, defaultValue: '' }
                    : null;
                  setFlowVariables(prev => {
                    let next = [...prev];
                    if (idxName && !next.some(v => v.name === idxName)) {
                      next.push({ name: idxName, type: 'int', defaultValue: startVal });
                    }
                    if (extraVar && extraVar.name && !next.some(v => v.name === extraVar.name)) {
                      next.push(extraVar);
                    }
                    return next;
                  });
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
            <Button fullWidth onClick={() => setWfPropsTab('general')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'general' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'general' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>General</Button>
            <Button fullWidth onClick={() => setWfPropsTab('logging')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'logging' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'logging' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>Execution Logs & Level</Button>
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
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Workflow Name</Typography>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Enter workflow name..."
                  value={selectedFlow ? selectedFlow.flow_name : newFlowName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (selectedFlow) {
                      setSelectedFlow(prev => prev ? { ...prev, flow_name: val } : null);
                    } else {
                      setNewFlowName(val);
                    }
                  }}
                  InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }}
                />
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Description</Typography>
                <TextField
                  size="small"
                  fullWidth
                  multiline
                  minRows={2}
                  placeholder="Optional workflow description..."
                  value={selectedFlow?.description || ''}
                  disabled={!selectedFlow}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedFlow(prev => prev ? { ...prev, description: val } : null);
                  }}
                  InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }}
                />
              </>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44' }}>
          <Button onClick={() => setWfPropsOpen(false)} sx={{ color: '#94a3b8' }}>Close</Button>
          <Button variant="contained" onClick={async () => { setWfPropsOpen(false); if (selectedFlow) { await saveCurrentFlow(); } else { showToast('Properties applied - click Save after naming the workflow', 'info'); } }} sx={{ bgcolor: '#6366f1' }}>Apply & Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={leaveConfirmOpen}
        onClose={() => { setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; }}
        maxWidth={showLeaveDiff ? 'sm' : 'xs'}
        fullWidth
        PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#e2e8f0', border: '1px solid #2d2d44', borderRadius: 2 } }}
      >
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600, borderBottom: '1px solid #2d2d44', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Unsaved Changes</span>
          <Button
            size="small"
            onClick={() => setShowLeaveDiff((v) => !v)}
            sx={{ textTransform: 'none', fontSize: 12, color: '#a5b4fc', bgcolor: 'rgba(99,102,241,0.14)', px: 1.25, '&:hover': { bgcolor: 'rgba(99,102,241,0.25)' } }}
          >
            {showLeaveDiff ? 'Hide Changes' : 'Show Changes'}
          </Button>
        </DialogTitle>
        <DialogContent sx={{ pt: 2.5 }}>
          <Typography variant="body2" sx={{ color: '#cbd5e1', lineHeight: 1.6 }}>
            Do you want to save your changes to this flow before leaving?
          </Typography>
          {showLeaveDiff && (
            <Box sx={{ mt: 2, p: 1.5, bgcolor: '#131322', border: '1px solid #2d2d44', borderRadius: 1.5, maxHeight: 220, overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', mb: 1, textTransform: 'uppercase' }}>
                Changes Since Last Save
              </Typography>
              {getUnsavedChangesList().map((line, idx) => (
                <Typography
                  key={idx}
                  sx={{
                    fontSize: 12,
                    fontFamily: 'monospace',
                    py: 0.35,
                    color: line.startsWith('+') ? '#4ade80' : line.startsWith('-') ? '#f87171' : '#fbbf24',
                  }}
                >
                  {line}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44', gap: 1 }}>
          <Button onClick={() => { setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; }} sx={{ color: '#94a3b8' }}>
            Cancel
          </Button>
          <Button
            onClick={() => { const act = pendingLeaveActionRef.current; setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; if (act) act(); }}
            sx={{ color: '#f87171', '&:hover': { bgcolor: 'rgba(248,113,113,0.1)' } }}
          >
            Don't Save
          </Button>
          <Button
            variant="contained"
            onClick={async () => {
              const ok = await saveCurrentFlow(true);
              const act = pendingLeaveActionRef.current;
              setLeaveConfirmOpen(false);
              setShowLeaveDiff(false);
              pendingLeaveActionRef.current = null;
              if (ok && act) act();
            }}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={saveConfirmOpen}
        onClose={() => { setSaveConfirmOpen(false); setShowSaveDiff(false); }}
        maxWidth={showSaveDiff ? 'sm' : 'xs'}
        fullWidth
        PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#e2e8f0', border: '1px solid #2d2d44', borderRadius: 2 } }}
      >
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600, borderBottom: '1px solid #2d2d44', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Save Changes</span>
          <Button
            size="small"
            onClick={() => setShowSaveDiff((v) => !v)}
            sx={{ textTransform: 'none', fontSize: 12, color: '#a5b4fc', bgcolor: 'rgba(99,102,241,0.14)', px: 1.25, '&:hover': { bgcolor: 'rgba(99,102,241,0.25)' } }}
          >
            {showSaveDiff ? 'Hide Changes' : 'Show Changes'}
          </Button>
        </DialogTitle>
        <DialogContent sx={{ pt: 2.5 }}>
          <Typography variant="body2" sx={{ color: '#cbd5e1', lineHeight: 1.6 }}>
            Overwrite existing flow "{selectedFlow?.flow_name || newFlowName}" with your new changes?
          </Typography>
          {showSaveDiff && (
            <Box sx={{ mt: 2, p: 1.5, bgcolor: '#131322', border: '1px solid #2d2d44', borderRadius: 1.5, maxHeight: 220, overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', mb: 1, textTransform: 'uppercase' }}>
                Changes Since Last Save
              </Typography>
              {getUnsavedChangesList().map((line, idx) => (
                <Typography
                  key={idx}
                  sx={{
                    fontSize: 12,
                    fontFamily: 'monospace',
                    py: 0.35,
                    color: line.startsWith('+') ? '#4ade80' : line.startsWith('-') ? '#f87171' : '#fbbf24',
                  }}
                >
                  {line}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44', gap: 1 }}>
          <Button onClick={() => { setSaveConfirmOpen(false); setShowSaveDiff(false); }} sx={{ color: '#94a3b8' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={async () => {
              setSaveConfirmOpen(false);
              setShowSaveDiff(false);
              await saveCurrentFlow(true);
            }}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
          >
            Confirm & Save
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
