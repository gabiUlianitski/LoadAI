import { API_BASE_URL } from '../config';
import { getComponentValidation, isComponentValid } from '../components/workflow/componentValidation';

export interface RunnerChatMessage {
  id: string;
  sender: 'bot' | 'user' | 'system';
  text: string;
  timestamp: Date;
  durationMs?: number;
  interactiveType?: 'buttons' | 'dropdown' | 'date';
  options?: { label: string; value: string }[];
  outputVariable?: string;
}

export interface TabRunState {
  tabKey: string;
  flowId?: number;
  flowName: string;
  isRunning: boolean;
  runningNodeIds: string[];
  chatMessages: RunnerChatMessage[];
  cancelRequested: boolean;
}

type Listener = () => void;
const runStates = new Map<string, TabRunState>();
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((fn) => { try { fn(); } catch {} });
}

export function subscribeWorkflowRunner(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function getTabRunState(tabKey: string | null): TabRunState | undefined {
  return tabKey ? runStates.get(tabKey) : undefined;
}

export function getAllRunningTabKeys(): string[] {
  const keys: string[] = [];
  runStates.forEach((st, k) => { if (st.isRunning) keys.push(k); });
  return keys;
}

export function clearTabChat(tabKey: string) {
  const st = runStates.get(tabKey);
  if (st) { st.chatMessages = []; emit(); }
}

export function stopWorkflowRun(tabKey: string) {
  const st = runStates.get(tabKey);
  if (!st || !st.isRunning) return;
  st.cancelRequested = true;
  st.isRunning = false;
  st.runningNodeIds = [];
  st.chatMessages = [
    ...st.chatMessages,
    { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: 'Run stopped.', timestamp: new Date() },
  ];
  emit();
}

const VECTOR_NODE_TYPES = new Set([
  'file-source', 'file-target', 'rdb-source', 'rdb-target', 'data-transform',
  'vector-source', 'document-embedder', 'vectorvault-projector', 'vector-target',
  'vectorvault-trainer', 'vectorvault-model-target', 'firecrawl', 'searchapi',
]);

const EXTRA_EXEC_TYPES = new Set([
  'slack', 'slack-source', 'slack-target', 'airtable', 'airtable-source',
  'airtable-target', 'google-sheets', 'google-sheets-source', 'google-sheets-target',
  'gmail', 'gmail-source', 'pipedream', 'mcp-source',
]);

export async function startBackgroundWorkflowRun(params: {
  tabKey: string;
  flowId?: number;
  flowName: string;
  nodes: any[];
  edges: any[];
  flowVariables: any[];
  wfProperties: any;
  onUpdateVariables?: (updater: (prev: any[]) => any[]) => void;
}) {
  const { tabKey, flowId, flowName, nodes, edges, wfProperties, onUpdateVariables } = params;
  const varsCopy = Array.isArray(params.flowVariables) ? params.flowVariables.map((v) => ({ ...v })) : [];

  const st: TabRunState = {
    tabKey, flowId, flowName, isRunning: true, runningNodeIds: [],
    chatMessages: [
      ...(runStates.get(tabKey)?.chatMessages || []),
      { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: `Running flow "${flowName || 'Unnamed'}"...`, timestamp: new Date() },
    ],
    cancelRequested: false,
  };
  runStates.set(tabKey, st);
  emit();

  const pushMsg = (sender: RunnerChatMessage['sender'], text: string, durationMs?: number) => {
    st.chatMessages = [...st.chatMessages, { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender, text, timestamp: new Date(), durationMs }];
    emit();
  };

  const manualTrigger = nodes.find((n) => n.type === 'trigger-manual');
  if (!manualTrigger || !edges.some((e) => e.source === manualTrigger.id)) {
    pushMsg('system', 'Cannot execute workflow: Connect a Start node to your first step.');
    st.isRunning = false; emit(); return;
  }

  const invalid = nodes.filter((n) => !isComponentValid(n));
  if (invalid.length > 0) {
    pushMsg('system', `Cannot execute: ${invalid.length} component(s) have invalid configuration.`);
    st.isRunning = false; emit(); return;
  }

  const tStart = Date.now();
  const trace: any[] = [];
  let executionLogId: number | null = null;
  const shouldLogDb = Boolean(flowId && wfProperties?.logging?.storage_target !== 'none');
  const activeProjId = localStorage.getItem('loadai_active_project_id') || '';

  if (shouldLogDb) {
    try {
      const initRes = await fetch(`${API_BASE_URL}/state-flows/${flowId}/logs`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(activeProjId ? { 'X-Project-Id': activeProjId } : {}) },
        body: JSON.stringify({
          status: 'running',
          payload: { trigger_source: 'manual', steps_executed: 0, steps: [] },
        }),
      });
      if (initRes.ok) {
        const initData = await initRes.json();
        if (typeof initData?.id === 'number') executionLogId = initData.id;
      }
    } catch {}
  }
  const nodeOutputs: Record<string, any> = {};
  let lastOutput: Record<string, any> | null = null;

  const visited = new Set<string>();
  const order: string[] = [];
  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    edges.filter((e) => e.source === id).forEach((e) => visit(e.target));
    order.push(id);
  };
  visit(manualTrigger.id);
  order.reverse();

  const runNode = async (nodeId: string) => {
    if (st.cancelRequested) return;
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    st.runningNodeIds = Array.from(new Set([...st.runningNodeIds, nodeId]));
    emit();

    const compName = node.config?.node_name?.trim() || node.config?.template_name || node.type;
    pushMsg('bot', `Running: ${compName}`);
    const t0 = Date.now();

    if (VECTOR_NODE_TYPES.has(node.type) || EXTRA_EXEC_TYPES.has(node.type)) {
      const inSrcs = edges.filter((e) => e.target === node.id).map((e) => e.source).filter((sid) => nodeOutputs[sid] !== undefined);
      const inputsPayload = inSrcs.length === 1
        ? (Array.isArray(nodeOutputs[inSrcs[0]]) ? { records: nodeOutputs[inSrcs[0]], items: nodeOutputs[inSrcs[0]] } : (nodeOutputs[inSrcs[0]] || {}))
        : (lastOutput || {});
      try {
        const res = await fetch(`${API_BASE_URL}/workflow-components/${node.type}/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            component_type: node.type,
            inputs: { ...inputsPayload, _flow_variables: Object.fromEntries(varsCopy.map((v) => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])) },
            config: node.config || {},
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          pushMsg('system', `Error in ${compName}: ${data.error || res.statusText}`);
          st.cancelRequested = true;
        } else {
          lastOutput = Array.isArray(data.data) ? { records: data.data, items: data.data } : (data.data || {});
          nodeOutputs[node.id] = data.data || {};
          const logs = Array.isArray(data.logs) ? data.logs.join('\n') : '';
          pushMsg('bot', `Completed: ${compName}${logs ? '\n' + logs : ''}`);
        }
      } catch (err: any) {
        pushMsg('system', `Error in ${compName}: ${err?.message || String(err)}`);
        st.cancelRequested = true;
      }
    } else {
      await new Promise((r) => setTimeout(r, 300));
    }

    const elapsed = Date.now() - t0;
    trace.push({ node_id: node.id, node_type: node.type, name: compName, status: st.cancelRequested ? 'error' : 'completed', duration_ms: elapsed });
    if (elapsed < 800 && !st.cancelRequested) await new Promise((r) => setTimeout(r, 800 - elapsed));
    st.runningNodeIds = st.runningNodeIds.filter((id) => id !== nodeId);
    emit();
  };

  for (const nid of order) {
    if (st.cancelRequested) break;
    await runNode(nid);
  }

  const finalStatus = st.cancelRequested ? 'failed' : 'completed';
  if (!st.cancelRequested) {
    pushMsg('system', 'Workflow finished successfully!', Date.now() - tStart);
  }
  if (shouldLogDb) {
    const finalPayload = {
      trigger_source: 'manual',
      total_duration_ms: Date.now() - tStart,
      steps_executed: trace.length,
      steps: trace,
    };
    const url = executionLogId
      ? `${API_BASE_URL}/state-flows/${flowId}/logs/${executionLogId}`
      : `${API_BASE_URL}/state-flows/${flowId}/logs`;
    fetch(url, {
      method: executionLogId ? 'PUT' : 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(activeProjId ? { 'X-Project-Id': activeProjId } : {}) },
      body: JSON.stringify({ status: finalStatus, payload: finalPayload }),
    }).catch(() => {});
  }

  if (onUpdateVariables) onUpdateVariables(() => varsCopy);
  st.isRunning = false;
  st.runningNodeIds = [];
  emit();
}
