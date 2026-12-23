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

function buildExecHeaders(): Record<string, string> {
  const token = localStorage.getItem('loadai_access_token') || localStorage.getItem('loadai_token') || '';
  const pid = localStorage.getItem('loadai_project_id') || '';
  const oid = localStorage.getItem('loadai_org_id') || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(oid ? { 'X-Org-Id': oid } : {}),
    ...(pid ? { 'X-Project-Id': pid } : {}),
  };
}

const EXTRA_EXEC_TYPES = new Set([
  'api-request', 'slack', 'slack-source', 'slack-target', 'airtable', 'airtable-source',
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
          headers: buildExecHeaders(),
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
      await new Promise((r) => setTimeout(r, 200));
    }

    const elapsed = Date.now() - t0;
    trace.push({ node_id: node.id, node_type: node.type, name: compName, status: st.cancelRequested ? 'error' : 'completed', duration_ms: elapsed });
    if (elapsed < 400 && !st.cancelRequested) await new Promise((r) => setTimeout(r, 400 - elapsed));
    st.runningNodeIds = st.runningNodeIds.filter((id) => id !== nodeId);
    emit();
  };

  const consumedByLoop = new Set<string>();
  for (let i = 0; i < order.length; i++) {
    if (st.cancelRequested) break;
    const nid = order[i];
    if (consumedByLoop.has(nid)) continue;
    const node = nodes.find((n) => n.id === nid);
    if (node?.type === 'loop') {
      const endIdx = order.findIndex((candId, idx) => {
        if (idx <= i) return false;
        const cand = nodes.find((n) => n.id === candId);
        return cand?.type === 'loop_end' && (!cand.config?.paired_loop_id || cand.config.paired_loop_id === nid);
      });
      if (endIdx > i) {
        const endNid = order[endIdx];
        const bodyIds = order.slice(i + 1, endIdx);
        bodyIds.forEach((b) => consumedByLoop.add(b));
        consumedByLoop.add(endNid);

        const cfg = node.config || {};
        const loopMode = String(cfg.loop_mode || 'For Each (Container)');
        const isForEach = loopMode.startsWith('For Each');
        const maxIter = Math.max(1, Number(cfg.max_iterations ?? 1000) || 1000);
        const loopLabel = cfg.node_name?.trim() || cfg.loop_name?.trim() || 'Loop Start';

        const inSrcs = edges.filter((e) => e.target === nid).map((e) => e.source).filter((sid) => nodeOutputs[sid] !== undefined);
        const srcData = inSrcs.length === 1 ? nodeOutputs[inSrcs[0]] : lastOutput;
        const rawList = Array.isArray(srcData)
          ? srcData
          : Array.isArray(srcData?.records)
            ? srcData.records
            : Array.isArray(srcData?.items)
              ? srcData.items
              : [];

        let iterItems: any[] = [];
        if (isForEach) {
          iterItems = rawList.slice(0, maxIter);
        } else {
          const stVal = Number(cfg.range_start ?? 0);
          const enVal = Number(cfg.range_end ?? 10);
          const spVal = Number(cfg.range_step ?? 1) || 1;
          const inc = Boolean(cfg.range_inclusive);
          for (let v = stVal; (spVal >= 0 ? (inc ? v <= enVal : v < enVal) : (inc ? v >= enVal : v > enVal)) && iterItems.length < maxIter; v += spVal) {
            iterItems.push({ index: v });
          }
        }

        const execMode = String(cfg.execution_mode || 'Sequential').trim();
        const isParallel = execMode.toLowerCase() === 'parallel';
        const isBatch = execMode.toLowerCase().includes('batch');
        const batchSize = Math.max(1, Number(cfg.batch_size ?? 10) || 10);

        const runIsolatedBody = async (iterRecords: any[], iterIndex: number, totalCount: number, labelPrefix: string): Promise<any[]> => {
          const localOutputs: Record<string, any> = { ...nodeOutputs };
          let localLast: Record<string, any> = {
            records: iterRecords,
            items: iterRecords,
            current_item: iterRecords[0],
            current_index: iterIndex,
            iteration: iterIndex + 1,
            total_iterations: totalCount,
          };
          localOutputs[nid] = localLast;
          pushMsg('bot', `${labelPrefix} ${loopLabel}`);
          for (const bId of bodyIds) {
            if (st.cancelRequested) break;
            const bNode = nodes.find((n) => n.id === bId);
            if (!bNode) continue;
            const bName = bNode.config?.node_name?.trim() || bNode.config?.template_name || bNode.type;
            st.runningNodeIds = Array.from(new Set([...st.runningNodeIds, bId]));
            emit();
            pushMsg('bot', `${labelPrefix} Running: ${bName}`);
            const bt0 = Date.now();
            if (VECTOR_NODE_TYPES.has(bNode.type) || EXTRA_EXEC_TYPES.has(bNode.type)) {
              const bInSrcs = edges.filter((e) => e.target === bNode.id).map((e) => e.source).filter((sid) => localOutputs[sid] !== undefined);
              const bInputsPayload = bInSrcs.length === 1
                ? (Array.isArray(localOutputs[bInSrcs[0]]) ? { records: localOutputs[bInSrcs[0]], items: localOutputs[bInSrcs[0]] } : (localOutputs[bInSrcs[0]] || {}))
                : localLast;
              try {
                const res = await fetch(`${API_BASE_URL}/workflow-components/${bNode.type}/execute`, {
                  method: 'POST',
                  headers: buildExecHeaders(),
                  body: JSON.stringify({
                    component_type: bNode.type,
                    inputs: { ...bInputsPayload, _flow_variables: Object.fromEntries(varsCopy.map((v) => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])) },
                    config: bNode.config || {},
                  }),
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                  pushMsg('system', `${labelPrefix} Error in ${bName}: ${data.error || res.statusText}`);
                  st.cancelRequested = true;
                } else {
                  localLast = Array.isArray(data.data) ? { records: data.data, items: data.data } : (data.data || {});
                  localOutputs[bNode.id] = data.data || {};
                  const logs = Array.isArray(data.logs) ? data.logs.join('\n') : '';
                  pushMsg('bot', `${labelPrefix} Completed: ${bName}${logs ? '\n' + logs : ''}`);
                }
              } catch (err: any) {
                pushMsg('system', `${labelPrefix} Error in ${bName}: ${err?.message || String(err)}`);
                st.cancelRequested = true;
              }
            } else {
              await new Promise((r) => setTimeout(r, 150));
            }
            trace.push({ node_id: bNode.id, node_type: bNode.type, name: `${labelPrefix} ${bName}`, status: st.cancelRequested ? 'error' : 'completed', duration_ms: Date.now() - bt0 });
            st.runningNodeIds = st.runningNodeIds.filter((id) => id !== bId);
            emit();
          }
          return Array.isArray(localLast?.records) ? localLast.records : iterRecords;
        };

        const aggregated: any[] = [];
        if (isParallel) {
          pushMsg('bot', `Loop Start (${loopLabel}): ${iterItems.length} parallel iteration(s)`);
          st.runningNodeIds = Array.from(new Set([nid, ...bodyIds]));
          emit();
          const parallelResults = await Promise.all(
            iterItems.map((curItem, idx) => {
              const iterRec = curItem && typeof curItem === 'object' ? curItem : { value: curItem };
              return runIsolatedBody([iterRec], idx, iterItems.length, `[Parallel ${idx + 1}/${iterItems.length}]`);
            })
          );
          st.runningNodeIds = [];
          emit();
          parallelResults.forEach((recs) => aggregated.push(...recs));
        } else if (isBatch) {
          const chunks: any[][] = [];
          for (let c = 0; c < iterItems.length; c += batchSize) {
            chunks.push(iterItems.slice(c, c + batchSize).map((it) => (it && typeof it === 'object' ? it : { value: it })));
          }
          pushMsg('bot', `Loop Start (${loopLabel}): ${chunks.length} batch(es) of up to ${batchSize} record(s)`);
          for (let bIdx = 0; bIdx < chunks.length; bIdx++) {
            if (st.cancelRequested) break;
            const outRecs = await runIsolatedBody(chunks[bIdx], bIdx, chunks.length, `[Batch ${bIdx + 1}/${chunks.length}]`);
            aggregated.push(...outRecs);
          }
        } else {
          pushMsg('bot', `Loop Start (${loopLabel}): ${iterItems.length} sequential iteration(s)`);
          for (let idx = 0; idx < iterItems.length; idx++) {
            if (st.cancelRequested) break;
            const curItem = iterItems[idx];
            const iterRec = curItem && typeof curItem === 'object' ? curItem : { value: curItem };
            const outRecs = await runIsolatedBody([iterRec], idx, iterItems.length, `[Iter ${idx + 1}/${iterItems.length}]`);
            aggregated.push(...outRecs);
          }
        }
        const finalOut = { records: aggregated, items: aggregated, iterations_completed: iterItems.length, loop_completed: true };
        nodeOutputs[endNid] = finalOut;
        lastOutput = finalOut;
        pushMsg('bot', `Completed: Loop End (${iterItems.length} iterations, ${aggregated.length} records)`);
        continue;
      }
    }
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
