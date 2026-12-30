import { WorkflowSidebar } from '../components/workflow/panels/WorkflowSidebar';
import { WorkflowToolbar } from '../components/workflow/panels/WorkflowToolbar';
import { WorkflowModals } from '../components/workflow/dialogs/WorkflowModals';
import { DraggableDockablePaper } from '../components/workflow/dialogs/DraggableDockablePaper';
import { FirecrawlLogo, ChromeExtLogo, WebAgentLogo, SearchApiLogo, renderComponentIcon, VECTOR_NODE_TYPES, findLinkedVectorNode, FieldTypeChip, extractNodeFieldTypes, VARIABLE_TYPES, type FlowData, type Template } from '../components/workflow/workflowHelpers';
import { DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { StartScheduleTab } from '../components/workflow/panels/StartScheduleTab';
import { VariablesManagerDialog, ManagedVariable } from '../components/workflow/dialogs/VariablesManagerDialog';
import { FieldMapperEditor } from '../components/workflow/panels/FieldMapperEditor';
import { DocumentEmbedderFieldsTab } from '../components/workflow/panels/DocumentEmbedderFieldsTab';
import { DocumentEmbedderMappingTab } from '../components/workflow/panels/DocumentEmbedderMappingTab';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Box, Typography, TextField, Button, Paper, IconButton, Dialog, Tabs, Tab, Select, MenuItem, FormControl, Chip, CircularProgress, Switch, Divider, Tooltip, InputLabel, Radio, RadioGroup, FormControlLabel } from '@mui/material';
import { Delete, Edit, Save, Download, AccountTree, Star, Tune, ExpandMore, ExpandLess, PlayArrow, Search, Settings, Close, Refresh, Add, DataObject, FolderOpen, Folder, CreateNewFolder, CheckCircle, Send, Code, ViewModule, Storage, Message, InsertDriveFile, ChevronLeft, ChevronRight, Functions, Input, Output, KeyboardArrowUp,
  KeyboardArrowDown,
} from '@mui/icons-material';
import { Home as HomeIcon, Language as LanguageIcon } from '@mui/icons-material';
import { componentRegistry, categories, getComponent } from '../components/workflow';
import TransformDataDialog from '../components/workflow/dialogs/TransformDataDialog';
import { getComponentValidation, isComponentValid } from '../components/workflow/componentValidation';
import SourceNodeDialog from '../components/workflow/dialogs/SourceNodeDialog';
import RdbTargetDialog from '../components/workflow/dialogs/RdbTargetDialog';
import ConnectorSelect from '../components/workflow/panels/ConnectorSelect';
import ConnectorsSidebarTab from '../components/workflow/panels/ConnectorsSidebarTab';
import { API_BASE_URL } from '../config';
import { subscribeWorkflowRunner, getTabRunState, getAllRunningTabKeys, startBackgroundWorkflowRun, stopWorkflowRun, clearTabChat } from '../lib/workflowRunner';
import { useLabels } from '../contexts/LabelsContext';
import { useAuth } from '../contexts/AuthContext';
import { Connector, connectorsApi, providerInfo } from '../lib/connectors';
import { EmbeddingModel, modelsApi } from '../lib/models';
import ModelSelect from '../components/workflow/panels/ModelSelect';
import FolderPickerDialog from '../components/workflow/dialogs/FolderPickerDialog';
import type { LinkedNodeSide } from '../components/workflow/types';

interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  config: Record<string, any>;
}

// TransformDataDialog is now imported from ../components/workflow/TransformDataDialog


import ApiRequestDialog from '../components/workflow/dialogs/ApiRequestDialog';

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
  fieldMappings?: Array<{ sourceField: string; targetField: string }>;
}

export default function AdvancedWorkflowPage() {
  const { activeProjectId } = useAuth();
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

  const projSuffix = activeProjectId || 'default';
  const TABS_STORAGE_KEY = `loadai_wf_open_tabs_v2_${projSuffix}`;
  const ACTIVE_TAB_STORAGE_KEY = `loadai_wf_active_tab_v2_${projSuffix}`;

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
  const [targetWorker, setTargetWorker] = useState<string>('auto');
  const buildFlowSnapshot = useCallback((name: string, nList: WorkflowNode[], eList: WorkflowEdge[], vList: FlowVariable[], propsObj: any, workerVal: string = 'auto') =>
    JSON.stringify({
      name: (name || '').trim(),
      nodes: nList.map(n => ({ id: n.id, type: n.type, x: n.x, y: n.y, config: n.config })),
      edges: eList.map(e => ({ id: e.id, source: e.source, target: e.target, label: e.label || '', condition: e.condition || '', fieldMappings: e.fieldMappings || [] })),
      variables: vList.map(v => ({ name: v.name, type: v.type, defaultValue: v.defaultValue })),
      properties: propsObj,
      target_worker: workerVal || 'auto',
    }), []);
  const lastSavedSnapshotRef = useRef<string>(JSON.stringify({
    name: '', nodes: [], edges: [], variables: [],
    properties: { logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } },
    target_worker: 'auto',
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
    return buildFlowSnapshot(selectedFlow?.flow_name || newFlowName, nodes, edges, flowVariables, wfProperties, targetWorker) !== lastSavedSnapshotRef.current;
  }, [buildFlowSnapshot, selectedFlow, newFlowName, nodes, edges, flowVariables, wfProperties, targetWorker]);

  const getUnsavedChangesList = useCallback((): string[] => {
    try {
      const prev = JSON.parse(lastSavedSnapshotRef.current || '{}');
      const cur = JSON.parse(buildFlowSnapshot(selectedFlow?.flow_name || newFlowName, nodes, edges, flowVariables, wfProperties, targetWorker));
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
      if ((prev.target_worker || 'auto') !== (cur.target_worker || 'auto')) {
        diffs.push(`~ Server instance: "${prev.target_worker || 'auto'}" -> "${cur.target_worker || 'auto'}"`);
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
      setSelectedFlow(null); setNewFlowName(''); setSelectedFolder(''); setNodes([]); setEdges([]); setFlowVariables([]);
      setConnectingFrom(null); setSelectedNode(null); setSelectedEdge(null);
      lastSavedSnapshotRef.current = JSON.stringify({
        name: '', nodes: [], edges: [], variables: [],
        properties: { logging: { storage_target: 'database', file_path: 'logs/workflow_executions.jsonl', retention_days: 30, override_mode: 'component', level: 'normal' } },
      });
      return;
    }
    setSelectedFlow(tab.flow);
    setNewFlowName(tab.newFlowName || '');
    setSelectedFolder(String((tab.flow as any)?.folder_name || ''));
    setNodes(Array.isArray(tab.nodes) ? tab.nodes : []);
    setEdges(Array.isArray(tab.edges) ? tab.edges : []);
    setFlowVariables(Array.isArray(tab.flowVariables) ? tab.flowVariables : []);
    const tabWorker = String((tab.flow as any)?.properties?.target_worker || (tab.wfProperties as any)?.target_worker || 'auto');
    setTargetWorker(tabWorker);
    if (tab.wfProperties) setWfProperties(tab.wfProperties);
    setConnectingFrom(null); setSelectedNode(null); setSelectedEdge(null);
    const freshSnap = buildFlowSnapshot(tab.flow?.flow_name || tab.newFlowName || '', tab.nodes || [], tab.edges || [], tab.flowVariables || [], tab.wfProperties || wfProperties, tabWorker);
    lastSavedSnapshotRef.current = tab.lastSavedSnapshot || freshSnap;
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

  const [flowsLoading, setFlowsLoading] = useState(true);
  const [projectFolders, setProjectFolders] = useState<string[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>('');
  const [saveFolderDialogOpen, setSaveFolderDialogOpen] = useState(false);
  const [inlineNewFolder, setInlineNewFolder] = useState('');
  const fetchProjectFolders = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/state-flows/folders`);
      if (r.ok) {
        const d = await r.json();
        setProjectFolders(Array.isArray(d.folders) ? d.folders : []);
      }
    } catch {}
  }, []);
  useEffect(() => { fetchProjectFolders(); }, [fetchProjectFolders, flows]);
  useEffect(() => {
    if (!selectedFlow?.id) return;
    const fromFlow = String((selectedFlow as any)?.folder_name || '').trim();
    const fromList = String((flows.find((f: any) => f.id === selectedFlow.id) as any)?.folder_name || '').trim();
    const resolved = fromFlow || fromList;
    if (resolved && selectedFolder !== resolved) {
      setSelectedFolder(resolved);
    }
  }, [selectedFlow, flows]);
  const fetchFlows = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows`);
      if (response.ok) {
        const data = await response.json();
        // API returns { flows: [...] }
        const list: FlowData[] = Array.isArray(data.flows || data) ? (data.flows || data) : [];
        setFlows(list);
        const validIds = new Set(list.map((f) => Number(f.id)));
        setOpenTabs((prev) => {
          const filtered = prev.filter((t) => !t.flow?.id || validIds.has(Number(t.flow.id)));
          if (filtered.length !== prev.length) {
            const nextActive = filtered.find((t) => t.key === activeTabKey) || filtered[0] || null;
            setActiveTabKey(nextActive ? nextActive.key : null);
            if (nextActive) applyTabToCanvas(nextActive);
            else {
              setSelectedFlow(null);
              setNewFlowName('');
              setNodes([]);
              setEdges([]);
              setFlowVariables([]);
            }
          }
          return filtered;
        });
      }
    } catch (err) {
      console.error('Failed to fetch flows:', err);
    } finally {
      setFlowsLoading(false);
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
        conditionType: edge.conditionType || 'always',
        conditionVariable: edge.conditionVariable || '',
        conditionValue: edge.conditionValue || '',
        fieldMappings: Array.isArray(edge.fieldMappings) ? edge.fieldMappings : [],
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
      const savedWorker = String(p.target_worker || 'auto');
      const snap = buildFlowSnapshot(flow.flow_name, loadedNodes, loadedEdges, finalVars, nextProps, savedWorker);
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
    const listFolder = selectedFlow?.id ? String((flows.find((f: any) => f.id === selectedFlow.id) as any)?.folder_name || '') : '';
    const effectiveFolder = (selectedFolder || String((selectedFlow as any)?.folder_name || '') || listFolder).trim();
    if (!effectiveFolder) {
      setInlineNewFolder('');
      setSaveFolderDialogOpen(true);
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
      folder_name: effectiveFolder,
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
      properties: { ...wfProperties, target_worker: targetWorker || 'auto' },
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
        const nextSnap = buildFlowSnapshot(saved?.flow_name || targetName, nodes, edges, flowVariables, wfProperties, targetWorker);
        lastSavedSnapshotRef.current = nextSnap;
        if (nextId) {
          const nextFlowObj: FlowData = {
            id: nextId,
            flow_name: saved?.flow_name || targetName,
            folder_name: effectiveFolder,
            description: flowData.description,
            is_main: flowData.is_main,
            states: flowData.states,
            edges: flowData.edges,
            variables: flowData.variables,
            properties: flowData.properties,
          } as any;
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

  const getNodeSchemaFields = useCallback((nd?: WorkflowNode | null): string[] => {
    if (!nd) return [];
    const c = nd.config || {};
    const out: string[] = [];
    const add = (v: any) => { const s = typeof v === 'string' ? v : v?.name || v?.field || v?.output || v?.target; if (s && !out.includes(String(s))) out.push(String(s)); };
    (c.output_mappings || []).forEach(add);
    (c.output_fields || []).forEach(add);
    (c.parsed_fields || []).forEach(add);
    (c.selected_fields || []).forEach(add);
    (c.external_api_fields || []).forEach(add);
    return out;
  }, []);

  const connectNodesWithMapping = useCallback((srcId: string, tgtId: string) => {
    if (!srcId || !tgtId || srcId === tgtId) return;
    if (edges.some(ed => ed.source === srcId && ed.target === tgtId)) return;
    const srcNode = nodes.find(n => n.id === srcId);
    const tgtNode = nodes.find(n => n.id === tgtId);
    const srcFields = getNodeSchemaFields(srcNode);
    const tgtFields = getNodeSchemaFields(tgtNode);
    let initialMappings: Array<{ sourceField: string; targetField: string }> = [];
    const rdbHasTable = tgtNode?.type === 'rdb-target' && Boolean(String(tgtNode?.config?.table_name || '').trim());
    if (srcFields.length > 0 && tgtFields.length === 0 && !rdbHasTable && tgtNode && !['trigger-manual', 'loop', 'loop_end', 'delay', 'log'].includes(tgtNode.type)) {
      initialMappings = srcFields.map((sf) => ({ sourceField: sf, targetField: sf }));
      setNodes(prev => prev.map(n => n.id === tgtId ? { ...n, config: { ...n.config, output_fields: [...srcFields], selected_fields: [...srcFields], in_fields: [...srcFields] } } : n));
    } else if (srcFields.length > 0 && tgtFields.length > 0) {
      initialMappings = tgtFields
        .map((tf) => {
          const hit = srcFields.find((sf) => sf.toLowerCase() === tf.toLowerCase());
          return hit ? { sourceField: hit, targetField: tf } : null;
        })
        .filter((x): x is { sourceField: string; targetField: string } => Boolean(x));
      const matchedIn = initialMappings.map((m) => m.sourceField);
      setNodes(prev => prev.map(n => n.id === tgtId ? { ...n, config: { ...n.config, in_fields: matchedIn } } : n));
    }
    setEdges(prev => [...prev, { id: `edge-${Date.now()}`, source: srcId, target: tgtId, conditionType: 'always', fieldMappings: initialMappings }]);
  }, [edges, nodes, getNodeSchemaFields]);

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
      connectNodesWithMapping(connectingFrom, nodeId);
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
      connectNodesWithMapping(connectingFrom, resolvedTarget);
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
      if (Array.isArray(editingEdge.fieldMappings)) {
        const tgtNode = nodes.find(n => n.id === editingEdge.target);
        const isLockedRdb = tgtNode?.type === 'rdb-target' && tgtNode?.config?.table_mode !== 'create' && Array.isArray(tgtNode?.config?.output_fields) && tgtNode.config.output_fields.length > 0;
        const allowedOutSet = isLockedRdb ? new Set<string>(tgtNode!.config.output_fields) : null;
        const validMaps = editingEdge.fieldMappings.filter(m => m.sourceField && m.targetField && (!allowedOutSet || allowedOutSet.has(m.targetField)));
        if (allowedOutSet) {
          setEdges(prev => prev.map(e => e.id === editingEdge.id ? { ...editingEdge, fieldMappings: validMaps } : e));
        }
        const mappedIn = validMaps.map(m => m.sourceField);
        const mappedOut = validMaps.map(m => m.targetField);
        setNodes(prev => prev.map(n => n.id === editingEdge.target ? { ...n, config: { ...n.config, in_fields: mappedIn, mapped_out_fields: mappedOut } } : n));
      }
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

  const [workerNodes, setWorkerNodes] = useState<any[]>([]);
  useEffect(() => {
    let alive = true;
    const loadWorkers = async () => {
      try {
        const tok = (() => { try { return localStorage.getItem('loadai_token') || localStorage.getItem('token') || ''; } catch { return ''; } })();
        const orgId = (() => { try { return localStorage.getItem('loadai_active_org_id') || ''; } catch { return ''; } })();
        const res = await fetch(`${API_BASE_URL}/state-flows/workers`, {
          credentials: 'include',
          headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...(orgId ? { 'X-Org-Id': orgId } : {}) },
        });
        if (res.ok && alive) {
          const d = await res.json();
          setWorkerNodes(Array.isArray(d.workers) ? d.workers : []);
        }
      } catch {}
    };
    loadWorkers();
    const iv = setInterval(loadWorkers, 5000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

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
    if (hasUnsavedChanges()) {
      showToast('Please save your changes before running the workflow.');
      return;
    }
    setSidebarTab(4);
    startBackgroundWorkflowRun({
      tabKey: runTabKey,
      flowId: selectedFlow?.id,
      flowName: selectedFlow?.flow_name || newFlowName || 'Unnamed',
      nodes, edges, flowVariables, wfProperties, targetWorker,
      onUpdateVariables: setFlowVariables,
    });
    return;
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
      <WorkflowToolbar
        leftPanelCollapsed={leftPanelCollapsed} openTabs={openTabs} activeTabKey={activeTabKey}
        selectedFlow={selectedFlow} newFlowName={newFlowName} setNewFlowName={setNewFlowName}
        nodes={nodes} edges={edges} flowVariables={flowVariables} wfProperties={wfProperties}
        runningTabKeys={runningTabKeys} isRunning={isRunning}
        hasUnsavedChanges={hasUnsavedChanges} buildFlowSnapshot={buildFlowSnapshot}
        switchToTab={switchToTab} closeTab={closeTab} setOpenTabs={setOpenTabs} setActiveTabKey={setActiveTabKey}
        closeCurrentFlow={closeCurrentFlow} clearCanvas={clearCanvas} deleteFlow={deleteFlow}
        setWfPropsOpen={setWfPropsOpen} arrangeFlow={arrangeFlow} saveCurrentFlow={saveCurrentFlow}
        exportWorkflow={exportWorkflow} runFlow={runFlow} workers={workerNodes} targetWorker={targetWorker} setTargetWorker={setTargetWorker}
        folders={Array.from(new Set([...projectFolders, ...flows.map((f: any) => String(f.folder_name || '').trim()).filter(Boolean)])).sort()}
        selectedFolder={selectedFolder}
        onSelectFolder={(fn) => {
          setSelectedFolder(fn);
          if (selectedFlow) setSelectedFlow({ ...selectedFlow, folder_name: fn } as any);
        }}
        onOpenNewFolderPrompt={() => { setInlineNewFolder(''); setSaveFolderDialogOpen(true); }}
      />

      {/* Sidebar with Tabs */}
      <WorkflowSidebar
        leftPanelCollapsed={leftPanelCollapsed} setLeftPanelCollapsed={setLeftPanelCollapsed}
        sidebarTab={sidebarTab} setSidebarTab={setSidebarTab}
        searchQuery={searchQuery} setSearchQuery={setSearchQuery}
        componentCategories={componentCategories} filteredCategories={filteredCategories}
        collapsedCategories={collapsedCategories} setCollapsedCategories={setCollapsedCategories}
        saveCollapsed={saveCollapsed} toggleCategory={toggleCategory} handleDragStart={handleDragStart}
        templates={templates} getTemplateIcon={getTemplateIcon} setDraggedType={setDraggedType}
        flows={flows} flowsLoading={flowsLoading} selectedFlow={selectedFlow} createNewFlow={createNewFlow} loadFlow={loadFlow} fetchFlows={fetchFlows}
        flowVariables={flowVariables} setFlowVariables={setFlowVariables}
        globalVariables={globalVariables} setGlobalVariables={setGlobalVariables}
        variableScope={variableScope} setVariableScope={setVariableScope}
        editingVarIndex={editingVarIndex} setEditingVarIndex={setEditingVarIndex}
        editVarName={editVarName} setEditVarName={setEditVarName}
        editVarType={editVarType} setEditVarType={setEditVarType}
        editVarDefault={editVarDefault} setEditVarDefault={setEditVarDefault}
        showAddVar={showAddVar} setShowAddVar={setShowAddVar}
        addVarName={addVarName} setAddVarName={setAddVarName}
        addVarType={addVarType} setAddVarType={setAddVarType}
        addVarDefault={addVarDefault} setAddVarDefault={setAddVarDefault}
        variableUsage={variableUsage} loadGlobalVariables={loadGlobalVariables} setVarManagerOpen={setVarManagerOpen}
        simChatMinimized={simChatMinimized} setSimChatMinimized={setSimChatMinimized}
        chatMessages={chatMessages} setChatMessages={setChatMessages} clearChat={clearChat}
        chatInput={chatInput} setChatInput={setChatInput} handleChatSubmit={handleChatSubmit}
        chatMessagesEndRef={chatMessagesEndRef}
      />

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
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.25 }}>
                    <Typography sx={{ fontSize: 10, color: '#707090' }}>{node.config?.node_name?.trim() ? `${displayComponent?.name} ? ${displayComponent?.category || 'unknown'}` : (displayComponent?.category || 'unknown')}</Typography>
                    {(node.type === 'file-source' || node.type === 'storage-source') && (
                      <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: (node.config?.multi_file_mode === 'one_by_one') ? 'rgba(56,189,248,0.16)' : 'rgba(148,163,184,0.14)', color: (node.config?.multi_file_mode === 'one_by_one') ? '#38bdf8' : '#94a3b8', border: `1px solid ${(node.config?.multi_file_mode === 'one_by_one') ? 'rgba(56,189,248,0.4)' : 'rgba(148,163,184,0.28)'}` }}>
                        {node.config?.multi_file_mode === 'one_by_one' ? 'One by one' : 'All at once'}
                      </span>
                    )}
                  </Box>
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
                      const liveUpstreamFields = incomingSample && typeof incomingSample === 'object'
                        ? Object.keys(incomingSample)
                        : getNodeSchemaFields(incomingNode);
                      const inEdgeObj = edges.find((c: any) => (c.target ?? c.to) === node.id);
                      const edgeMaps = Array.isArray((inEdgeObj as any)?.fieldMappings) ? (inEdgeObj as any).fieldMappings.filter((m: any) => m?.sourceField && m?.targetField) : null;
                      const compVal = getComponentValidation(node, liveUpstreamFields, edgeMaps);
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

                const isFixedTargetSchema = node.type === 'rdb-target' && outSet.size > 0;
                const allFields = isFixedTargetSchema
                  ? Array.from(outSet)
                  : Array.from(new Set<string>([...Array.from(inSet), ...Array.from(outSet)]));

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
                          const incomingEdgeForCard = edges.find((ed) => ed.target === node.id);
                          const hasIncomingEdge = Boolean(incomingEdgeForCard);
                          const activeEdgeMaps = Array.isArray(incomingEdgeForCard?.fieldMappings)
                            ? incomingEdgeForCard!.fieldMappings!.filter((m) => m.sourceField && m.targetField)
                            : [];
                          const isIn = isEmbedder
                            ? (allFields.includes(fn) && (hasExplicitIn ? explicitInList.includes(fn) : inSet.has(fn)))
                            : isSourceNode
                            ? ((hasExplicitIn ? explicitInList.includes(fn) : inSet.has(fn)) || outSet.has(fn))
                            : hasIncomingEdge
                            ? activeEdgeMaps.some((m) => m.sourceField === fn)
                            : (inSet.has(fn) && (!hasExplicitIn || explicitInList.includes(fn)));
                          const isOut = isEmbedder
                            ? isTargetOut
                            : (hasIncomingEdge && !isSourceNode && ['rdb-target', 'vector-target', 'file-target'].includes(node.type))
                            ? (outSet.has(fn) && activeEdgeMaps.some((m) => m.targetField === fn))
                            : outSet.has(fn);
                          const isTargetCard = ['rdb-target', 'vector-target', 'file-target', 'airtable-target'].includes(node.type);
                          const nodeTypeMap = extractNodeFieldTypes(node);
                          const upTypeMap = (!isTargetCard && incomingEdgeForCard) ? extractNodeFieldTypes(nodes.find((un) => un.id === incomingEdgeForCard.source)) : {};
                          const fieldTypeBadge = isTargetCard ? nodeTypeMap[fn] : (nodeTypeMap[fn] || upTypeMap[fn]);
                          return (
                            <Box key={fn} sx={{ display: 'grid', gridTemplateColumns: '1fr 34px 38px', alignItems: 'center', px: 1, py: 0.4, borderBottom: '1px solid rgba(50,50,78,0.45)', '&:hover': { bgcolor: 'rgba(99,102,241,0.08)' } }}>
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, minWidth: 0, pr: 0.5 }}>
                                <Typography title={fn} sx={{ fontSize: 10.5, color: '#e2e8f0', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fn}</Typography>
                                <FieldTypeChip rawType={fieldTypeBadge} />
                              </Box>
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
        PaperComponent={DraggableDockablePaper}
        maxWidth={isDialogMaximized ? false : (configNode?.type === "firecrawl" ? "xl" : configNode?.type === "rdb-target" ? "lg" : "md")}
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
                const targetCols: string[] = Array.isArray(config.output_fields) ? config.output_fields : [];
                setNodes(prev => prev.map(n =>
                  n.id === configNodeId ? { ...n, config } : n
                ));
                if (configNodeId && targetCols.length > 0) {
                  setEdges(prev => prev.map(ed => {
                    if (ed.target !== configNodeId) return ed;
                    const srcNode = nodes.find(n => n.id === ed.source);
                    const srcFields = getNodeSchemaFields(srcNode);
                    const prevMaps = Array.isArray(ed.fieldMappings) ? ed.fieldMappings : [];
                    const syncedMaps = targetCols.map((tf) => {
                      const existing = prevMaps.find((m) => m.targetField === tf && srcFields.includes(m.sourceField));
                      if (existing) return existing;
                      const autoHit = srcFields.find((sf) => sf.toLowerCase() === tf.toLowerCase());
                      return autoHit ? { sourceField: autoHit, targetField: tf } : null;
                    }).filter((x): x is { sourceField: string; targetField: string } => Boolean(x));
                    return { ...ed, fieldMappings: syncedMaps };
                  }));
                }
                closeConfigDialog();
              }}
              onClose={() => {
                setIsDialogMaximized(false);
                closeConfigDialog();
              }}
            />
          ) : configNode.type === 'rdb-target' ? (
            <RdbTargetDialog
              node={configNode}
              upstreamNodes={edges
                .filter(e => e.target === configNode.id)
                .map(e => nodes.find(n => n.id === e.source))
                .filter((n): n is WorkflowNode => Boolean(n))}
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
      <WorkflowModals
        nodes={nodes} flowVariables={flowVariables} selectedFlow={selectedFlow} setSelectedFlow={setSelectedFlow}
        newFlowName={newFlowName} setNewFlowName={setNewFlowName}
        edgeConfigDialogOpen={edgeConfigDialogOpen} setEdgeConfigDialogOpen={setEdgeConfigDialogOpen}
        editingEdge={editingEdge} setEditingEdge={setEditingEdge} saveEdgeConfig={saveEdgeConfig}
        wfPropsOpen={wfPropsOpen} setWfPropsOpen={setWfPropsOpen} wfPropsTab={wfPropsTab} setWfPropsTab={setWfPropsTab}
        wfProperties={wfProperties} setWfProperties={setWfProperties} saveCurrentFlow={saveCurrentFlow}
        leaveConfirmOpen={leaveConfirmOpen} setLeaveConfirmOpen={setLeaveConfirmOpen}
        showLeaveDiff={showLeaveDiff} setShowLeaveDiff={setShowLeaveDiff} pendingLeaveActionRef={pendingLeaveActionRef}
        saveConfirmOpen={saveConfirmOpen} setSaveConfirmOpen={setSaveConfirmOpen}
        showSaveDiff={showSaveDiff} setShowSaveDiff={setShowSaveDiff} getUnsavedChangesList={getUnsavedChangesList}
      />
      <Dialog open={saveFolderDialogOpen} onClose={() => setSaveFolderDialogOpen(false)} maxWidth="sm" fullWidth
        PaperProps={{ sx: { background: 'linear-gradient(180deg, #1b1b32 0%, #131326 100%)', color: '#f8fafc', border: '1px solid rgba(129, 140, 248, 0.35)', borderRadius: 3, boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)', overflow: 'hidden' } }}>
        <Box sx={{ px: 3, pt: 2.5, pb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid rgba(148, 163, 184, 0.14)', background: 'rgba(99, 102, 241, 0.06)' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ width: 40, height: 40, borderRadius: 2, background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(245, 158, 11, 0.3)' }}>
              <FolderOpen sx={{ color: '#fff', fontSize: 22 }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 16.5, fontWeight: 800, color: '#f8fafc' }}>Choose Destination Folder</Typography>
              <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>
                Organize <Box component="span" sx={{ color: '#c4b5fd', fontWeight: 600 }}>"{(selectedFlow?.flow_name || newFlowName || 'New Workflow').trim()}"</Box> inside a project folder
              </Typography>
            </Box>
          </Box>
          <IconButton size="small" onClick={() => setSaveFolderDialogOpen(false)} sx={{ color: '#94a3b8', bgcolor: 'rgba(255,255,255,0.04)' }}><Close fontSize="small" /></IconButton>
        </Box>
        <DialogContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
          {(() => {
            const allFolders = Array.from(new Set([...projectFolders, ...flows.map((f: any) => String(f.folder_name || '').trim()).filter(Boolean)])).sort((a, b) => a.localeCompare(b));
            return (
              <>
                {allFolders.length > 0 && (
                  <Box>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.7, color: '#94a3b8', mb: 1 }}>
                      Project Folders ({allFolders.length})
                    </Typography>
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1, maxHeight: 210, overflowY: 'auto', pr: 0.5 }}>
                      {allFolders.map((fn) => {
                        const count = flows.filter((f: any) => String(f.folder_name || '').trim() === fn).length;
                        const active = !inlineNewFolder.trim() && selectedFolder === fn;
                        return (
                          <Box key={fn} onClick={() => { setSelectedFolder(fn); setInlineNewFolder(''); }}
                            sx={{ p: 1.35, borderRadius: 2, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1.25, transition: 'all 0.15s ease',
                              bgcolor: active ? 'rgba(99, 102, 241, 0.22)' : 'rgba(255, 255, 255, 0.03)',
                              border: active ? '1.5px solid #818cf8' : '1px solid rgba(148, 163, 184, 0.16)',
                              '&:hover': { bgcolor: active ? 'rgba(99, 102, 241, 0.26)' : 'rgba(255, 255, 255, 0.06)', borderColor: '#818cf8' } }}>
                            <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: 'rgba(245, 158, 11, 0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              {active ? <FolderOpen sx={{ fontSize: 18, color: '#fbbf24' }} /> : <Folder sx={{ fontSize: 18, color: '#f59e0b' }} />}
                            </Box>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fn}</Typography>
                              <Typography sx={{ fontSize: 11, color: '#94a3b8' }}>{count} {count === 1 ? 'workflow' : 'workflows'}</Typography>
                            </Box>
                            {active && <CheckCircle sx={{ fontSize: 18, color: '#818cf8', flexShrink: 0 }} />}
                          </Box>
                        );
                      })}
                    </Box>
                  </Box>
                )}
                <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: 'rgba(15, 23, 42, 0.55)', border: inlineNewFolder.trim() ? '1.5px solid #34d399' : '1px dashed rgba(148, 163, 184, 0.28)' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.85, mb: 1 }}>
                    <CreateNewFolder sx={{ fontSize: 17, color: '#34d399' }} />
                    <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#e2e8f0' }}>{allFolders.length > 0 ? 'Or Create a New Folder' : 'Create Your First Project Folder'}</Typography>
                  </Box>
                  <TextField size="small" fullWidth placeholder="Enter new folder name (e.g. ETL Pipelines, Production)..." value={inlineNewFolder}
                    onChange={(e) => { setInlineNewFolder(e.target.value); if (e.target.value.trim()) setSelectedFolder(''); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (inlineNewFolder.trim() || selectedFolder.trim())) { e.preventDefault(); document.getElementById('confirm-save-folder-btn')?.click(); } }}
                    sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0f0f1e', color: '#f8fafc', fontSize: 13, borderRadius: 1.5 } }} />
                </Box>
              </>
            );
          })()}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid rgba(148, 163, 184, 0.14)', bgcolor: 'rgba(15, 15, 30, 0.6)', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>
            {inlineNewFolder.trim() ? <>New folder: <strong style={{ color: '#34d399' }}>{inlineNewFolder.trim()}</strong></> : selectedFolder ? <>Selected: <strong style={{ color: '#a5b4fc' }}>{selectedFolder}</strong></> : 'Select or create a folder to continue'}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button onClick={() => setSaveFolderDialogOpen(false)} sx={{ color: '#94a3b8', textTransform: 'none', fontWeight: 600 }}>Cancel</Button>
            <Button id="confirm-save-folder-btn" variant="contained" startIcon={<Save sx={{ fontSize: 16 }} />} disabled={!inlineNewFolder.trim() && !selectedFolder.trim()}
              onClick={async () => {
                const chosen = (inlineNewFolder.trim() || selectedFolder.trim());
                if (!chosen) return;
                if (inlineNewFolder.trim()) {
                  await fetch(`${API_BASE_URL}/state-flows/folders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: chosen }) });
                  await fetchProjectFolders();
                }
                setSelectedFolder(chosen);
                if (selectedFlow) setSelectedFlow({ ...selectedFlow, folder_name: chosen } as any);
                setSaveFolderDialogOpen(false);
                if ((selectedFlow?.flow_name || newFlowName).trim()) setTimeout(() => saveCurrentFlow(true), 50);
              }}
              sx={{ background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', textTransform: 'none', fontWeight: 700, px: 2.5, borderRadius: 1.5 }}>
              Save to Folder
            </Button>
          </Box>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
