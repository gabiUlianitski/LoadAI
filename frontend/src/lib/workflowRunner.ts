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
  executionLogId?: number | null;
  activeProjId?: string;
  abortController?: AbortController | null;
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
  try { st.abortController?.abort(); } catch {}
  if (st.executionLogId) {
    fetch(`${API_BASE_URL}/state-flows/executions/${st.executionLogId}/kill`, {
      method: 'POST',
      credentials: 'include',
      headers: { ...(st.activeProjId ? { 'X-Project-Id': st.activeProjId } : {}) },
    }).catch(() => {});
  }
  st.chatMessages = [
    ...st.chatMessages,
    { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, sender: 'system', text: 'Run stopped (Killed).', timestamp: new Date() },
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
  'gmail', 'gmail-source', 'pipedream', 'mcp-source', 'merge',
]);

/** Rows carried by a step output, or null when it has no row list. */
function outputRecords(out: any): any[] | null {
  if (Array.isArray(out)) return out;
  for (const key of ['records', 'items', 'data']) {
    if (Array.isArray(out?.[key])) return out[key];
  }
  return null;
}

/**
 * Inputs of a step: the rows of all connected steps, in connection order.
 * Keep in line with _combine_outputs / _merge_sources in backend/services/flow_executor.py.
 */
function buildNodeInputs(node: any, edges: any[], outputs: Record<string, any>, fallback: Record<string, any> | null): Record<string, any> {
  const srcIds: string[] = Array.from(new Set<string>(edges.filter((e) => e.target === node.id).map((e) => e.source)))
    .filter((id) => outputs[id] !== undefined);
  if (srcIds.length === 0) return fallback || {};

  if (node.type === 'merge') {
    const chosen = new Map<number, string>();
    for (const [key, val] of Object.entries(node.config || {})) {
      const num = /^source(\d+)$/.exec(key);
      const ref = /^\{\{([^.}]+)\.output\}\}$/.exec(String(val ?? '').trim());
      if (num && ref && outputs[ref[1]] !== undefined) chosen.set(Number(num[1]), ref[1]);
    }
    for (const id of srcIds) {
      if (Array.from(chosen.values()).includes(id)) continue;
      let free = 1;
      while (chosen.has(free)) free += 1;
      chosen.set(free, id);
    }
    const sources: Record<string, any> = { records: srcIds.flatMap((id) => outputRecords(outputs[id]) || []) };
    chosen.forEach((id, num) => { sources[`source${num}`] = outputRecords(outputs[id]) ?? outputs[id]; });
    return sources;
  }

  if (srcIds.length === 1) {
    const out = outputs[srcIds[0]];
    return Array.isArray(out) ? { records: out, items: out } : (out || {});
  }
  const merged: Record<string, any> = {};
  const rowLists: any[][] = [];
  for (const id of srcIds) {
    const out = outputs[id];
    if (out && !Array.isArray(out)) Object.assign(merged, out);
    const rows = outputRecords(out);
    if (rows) rowLists.push(rows);
  }
  if (rowLists.length > 0) {
    merged.records = rowLists.flat();
    merged.items = merged.records;
  }
  return merged;
}

export async function startBackgroundWorkflowRun(params: {
  tabKey: string;
  flowId?: number;
  flowName: string;
  nodes: any[];
  edges: any[];
  flowVariables: any[];
  wfProperties: any;
  targetWorker?: string;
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

  if (flowId) {
    const activeProjId = (() => { try { return localStorage.getItem('loadai_active_project_id') || ''; } catch { return ''; } })();
    const hdrs: Record<string, string> = { 'Content-Type': 'application/json', ...(activeProjId ? { 'X-Project-Id': activeProjId } : {}) };
    st.activeProjId = activeProjId;
    try {
      const enqRes = await fetch(`${API_BASE_URL}/state-flows/${flowId}/enqueue`, {
        method: 'POST',
        credentials: 'include',
        headers: hdrs,
        body: JSON.stringify({
          target_worker: params.targetWorker || 'auto',
          input_payload: { _flow_variables: Object.fromEntries(varsCopy.map((v) => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])) },
        }),
      });
      if (!enqRes.ok) throw new Error(await enqRes.text());
      const enq = await enqRes.json();
      pushMsg('system', `Queued on server (Job #${enq.queue_id} | target: ${enq.target_worker || 'auto'})...`);

      const seenLogs = new Set<string>();
      const startTs = Date.now();
      while (!st.cancelRequested && Date.now() - startTs < 3600000) {
        await new Promise((r) => setTimeout(r, 1200));
        if (st.cancelRequested) break;
        const listRes = await fetch(`${API_BASE_URL}/state-flows/executions?flow_id=${flowId}&limit=5`, { credentials: 'include', headers: hdrs });
        if (!listRes.ok) continue;
        const listData = await listRes.json();
        const latest = (listData.executions || [])[0];
        if (!latest || (latest.created_at && new Date(latest.created_at).getTime() < startTs - 5000)) continue;
        st.executionLogId = latest.id;
        const detRes = await fetch(`${API_BASE_URL}/state-flows/executions/${latest.id}`, { credentials: 'include', headers: hdrs });
        if (detRes.ok) {
          const det = await detRes.json();
          const steps: any[] = Array.isArray(det.payload?.steps) ? det.payload.steps : [];
          st.runningNodeIds = steps.filter((s) => s.status === 'running').map((s) => s.node_id);
          for (const s of steps) {
            const line = Array.isArray(s.logs) && s.logs.length ? s.logs[s.logs.length - 1] : '';
            const key = `${s.node_id}:${s.status}:${line}`;
            if (line && !seenLogs.has(key)) {
              seenLogs.add(key);
              pushMsg('bot', line);
            }
          }
          emit();
        }
        const curSt = String(latest.status || '').toLowerCase();
        if (['completed', 'success', 'failed', 'error', 'killed'].includes(curSt)) {
          st.isRunning = false;
          st.runningNodeIds = [];
          pushMsg('system', curSt === 'killed' ? `Run #${latest.id} killed.` : curSt === 'failed' || curSt === 'error' ? `Run #${latest.id} failed: ${latest.error || 'Error'}` : `Workflow completed on server (Run #${latest.id}, ${latest.duration_ms ?? 0}ms).`);
          emit();
          return;
        }
      }
      st.isRunning = false; st.runningNodeIds = []; emit(); return;
    } catch (err: any) {
      pushMsg('system', `Server enqueue error: ${err?.message || String(err)}`);
      st.isRunning = false; st.runningNodeIds = []; emit(); return;
    }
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
        if (typeof initData?.id === 'number') { executionLogId = initData.id; st.executionLogId = executionLogId; st.activeProjId = activeProjId; }
      }
    } catch {}
  }

  const syncLiveTrace = async (liveSteps: any[]) => {
    if (!shouldLogDb || !executionLogId) return;
    try {
      await fetch(`${API_BASE_URL}/state-flows/${flowId}/logs/${executionLogId}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(activeProjId ? { 'X-Project-Id': activeProjId } : {}) },
        body: JSON.stringify({
          status: 'running',
          payload: {
            trigger_source: 'manual',
            total_duration_ms: Date.now() - tStart,
            steps_executed: liveSteps.length,
            steps: liveSteps,
          },
        }),
      });
    } catch {}
  };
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

  const runNode = async (nodeId: string, overrideConfig?: Record<string, any>, fileBanner?: string) => {
    if (st.cancelRequested) return;
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return;
    st.runningNodeIds = Array.from(new Set([...st.runningNodeIds, nodeId]));
    emit();

    const effConfig = overrideConfig ? { ...(node.config || {}), ...overrideConfig } : (node.config || {});
    const baseName = effConfig?.node_name?.trim() || effConfig?.template_name || node.type;
    const compName = fileBanner ? `${baseName} ${fileBanner}` : baseName;
    pushMsg('bot', `Running: ${compName}`);
    const t0 = Date.now();
    const inputsPayload = buildNodeInputs(node, edges, nodeOutputs, lastOutput);
    const inCount = Array.isArray(inputsPayload?.records) ? inputsPayload.records.length : (Array.isArray(inputsPayload?.items) ? inputsPayload.items.length : 0);
    let outCount: number | null = null;
    let stepLogs: string[] = [`Running: ${compName}${inCount > 0 ? ` (${inCount.toLocaleString()} input records)` : ''}`];
    let stepErr = '';

    const runningStep = {
      node_id: node.id,
      node_type: node.type,
      name: compName,
      status: 'running',
      records_in: inCount,
      logs: stepLogs,
    };
    await syncLiveTrace([...trace, runningStep]);

    if (VECTOR_NODE_TYPES.has(node.type) || EXTRA_EXEC_TYPES.has(node.type)) {
      try {
        const ac = new AbortController(); st.abortController = ac;
        const res = await fetch(`${API_BASE_URL}/workflow-components/${node.type}/execute`, {
          signal: ac.signal,
          method: 'POST',
          headers: buildExecHeaders(),
          body: JSON.stringify({
            component_type: node.type,
            inputs: { ...inputsPayload, _flow_variables: Object.fromEntries(varsCopy.map((v) => [v.name, v.currentValue !== '' ? v.currentValue : v.defaultValue])) },
            config: { ...effConfig, _execution_log_id: executionLogId, _step_index: trace.length },
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          stepErr = data.error || res.statusText || 'Execution failed';
          stepLogs = Array.isArray(data.logs) && data.logs.length > 0 ? data.logs : [stepErr];
          pushMsg('system', `Error in ${compName}: ${stepErr}`);
          st.cancelRequested = true;
        } else {
          lastOutput = Array.isArray(data.data) ? { records: data.data, items: data.data } : (data.data || {});
          nodeOutputs[node.id] = data.data || {};
          const outRecs = Array.isArray(data.data) ? data.data : (Array.isArray(data.data?.records) ? data.data.records : []);
          outCount = typeof data.data?.rows_written === 'number' ? data.data.rows_written : outRecs.length;
          stepLogs = (Array.isArray(data.logs) ? data.logs : []).map((lg: string) => (fileBanner ? `${fileBanner} ${lg}` : lg));
          const logs = stepLogs.join('\n');
          pushMsg('bot', `Completed: ${compName}${logs ? '\n' + logs : ''}`);
        }
      } catch (err: any) {
        stepErr = err?.message || String(err);
        stepLogs = [stepErr];
        pushMsg('system', `Error in ${compName}: ${stepErr}`);
        st.cancelRequested = true;
      }
    } else {
      await new Promise((r) => setTimeout(r, 200));
      stepLogs = [`Triggered ${compName}`];
    }

    const elapsed = Date.now() - t0;
    trace.push({
      node_id: node.id,
      node_type: node.type,
      name: compName,
      status: st.cancelRequested ? 'error' : 'completed',
      records_in: inCount,
      ...(outCount !== null ? { records_out: outCount } : {}),
      logs: stepLogs,
      ...(stepErr ? { error: stepErr } : {}),
      duration_ms: elapsed,
    });
    await syncLiveTrace(trace);
    if (elapsed < 400 && !st.cancelRequested) await new Promise((r) => setTimeout(r, 400 - elapsed));
    st.runningNodeIds = st.runningNodeIds.filter((id) => id !== nodeId);
    emit();
  };

  const consumedByLoop = new Set<string>();
  for (let i = 0; i < order.length; i++) {
    if (st.cancelRequested) break;
    const nid = order[i];
    if (consumedByLoop.has(nid)) continue;
    const curNode = nodes.find((n) => n.id === nid);
    if (curNode && (curNode.type === 'file-source' || curNode.type === 'storage-source') && curNode.config?.multi_file_mode === 'one_by_one') {
      const cId = String(curNode.config?.connector_id || curNode.config?.connectorId || '').trim();
      const pat = String(curNode.config?.source_file || curNode.config?.filename || curNode.config?.file_name || '').trim();
      if (cId && pat) {
        try {
          const fRes = await fetch(`${API_BASE_URL}/filesystem/connector-files/${encodeURIComponent(cId)}`, { headers: buildExecHeaders(), credentials: 'include' });
          const fData = fRes.ok ? await fRes.json() : null;
          const rawList: string[] = Array.isArray(fData?.files) ? fData.files : [];
          let matchedFiles = rawList;
          if (/^re:/i.test(pat)) {
            const rx = new RegExp(pat.slice(3), 'i');
            matchedFiles = rawList.filter((fn) => rx.test(fn));
          } else if (/[*?[\]]/.test(pat)) {
            const globRx = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
            matchedFiles = rawList.filter((fn) => globRx.test(fn));
          } else {
            matchedFiles = rawList.filter((fn) => fn.toLowerCase() === pat.toLowerCase());
          }
          if (matchedFiles.length > 0) {
            const reach = new Set<string>();
            const bfs = edges.filter((e) => e.source === nid).map((e) => e.target);
            while (bfs.length > 0) {
              const dId = bfs.shift()!;
              if (!reach.has(dId)) {
                reach.add(dId);
                edges.filter((e) => e.source === dId).forEach((e) => bfs.push(e.target));
              }
            }
            const downIds = order.filter((id) => reach.has(id));
            downIds.forEach((id) => consumedByLoop.add(id));
            for (let fIdx = 0; fIdx < matchedFiles.length; fIdx++) {
              if (st.cancelRequested) break;
              const fname = matchedFiles[fIdx];
              const banner = `[File ${fIdx + 1}/${matchedFiles.length}: ${fname}]`;
              await runNode(nid, { source_file: fname, multi_file_mode: 'merged' }, banner);
              for (const dId of downIds) {
                if (st.cancelRequested) break;
                await runNode(dId, undefined, banner);
              }
            }
            continue;
          }
        } catch {}
      }
    }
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

        const rawList = outputRecords(buildNodeInputs(node, edges, nodeOutputs, lastOutput)) || [];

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
              const bInputsPayload = buildNodeInputs(bNode, edges, localOutputs, localLast);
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

  const finalStatus = st.cancelRequested ? 'killed' : 'completed';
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
