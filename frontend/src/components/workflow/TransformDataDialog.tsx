import { runComponentValidation } from './componentValidation';
import React, { useEffect, useState } from 'react';
import { connectorsApi } from '../../lib/connectors';
import ConnectorSelect from './ConnectorSelect';
import { API_BASE_URL } from '../../config';
import {
  Box,
  Typography,
  TextField,
  Button,
  IconButton,
  Tabs,
  Tab,
  Select,
  MenuItem,
  FormControl,
  Chip,
  CircularProgress,
  Tooltip,
  InputLabel,
} from '@mui/material';
import { 
  Delete, Save, Close, Refresh, Add, DataObject, FolderOpen, 
  Code, ViewModule, Storage, Message, InsertDriveFile, ChevronRight, 
  Functions, Input, Output, LocationOn, Download, Upload 
} from '@mui/icons-material';
import jsFunctionsConfig from '../../config/jsFunctionsConfig.json';

// Interfaces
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

interface ParsedField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  sample?: string;
}

interface TransformBlock {
  id: string;
  type: 'condition' | 'set_value' | 'transform' | 'loop';
  config: Record<string, any>;
}

interface TransformDataDialogProps {
  node: WorkflowNode;
  mode?: 'transform' | 'source';
  upstreamNode?: WorkflowNode;
  component: any;
  flowVariables?: FlowVariable[];
  globalVariables?: FlowVariable[];
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export default function TransformDataDialog({ 
  node,
  mode = 'transform',
  upstreamNode, 
  component, 
  flowVariables = [],
  globalVariables = [],
  onSave, 
  onClose,
  isMaximized,
  onToggleMaximize
}: TransformDataDialogProps) {
  const [activeTab, setActiveTab] = useState(0);
  const [locationSubTab, setLocationSubTab] = useState(0); // 0 = Input Location, 1 = Output Location
  const [config, setConfig] = useState<Record<string, any>>(() => {
    const base = { ...(node.config || {}) };
    const uCfg = upstreamNode?.config;
    let resolvedParsed: ParsedField[] = Array.isArray(base.parsed_fields) ? base.parsed_fields : [];
    let resolvedSelected: string[] = Array.isArray(base.selected_fields) ? base.selected_fields : [];

    if (mode === 'transform' && uCfg) {
      const uParsedList: ParsedField[] = Array.isArray(uCfg.parsed_fields) ? uCfg.parsed_fields : [];
      const uMetaByName = new Map<string, ParsedField>(
        uParsedList.map((f: any) => {
          const name = typeof f === 'string' ? f : String(f?.name || '');
          return [name, typeof f === 'object' && f ? f : { name, type: 'string', sample: '' }];
        }),
      );
      const uOutNames: string[] = Array.isArray(uCfg.output_fields) && uCfg.output_fields.length > 0
        ? uCfg.output_fields.map((f: any) => (typeof f === 'string' ? f : String(f?.name || f?.field || ''))).filter(Boolean)
        : Array.isArray(uCfg.selected_fields) && uCfg.selected_fields.length > 0
          ? uCfg.selected_fields.map((f: any) => String(f)).filter(Boolean)
          : uParsedList.map((f: any) => (typeof f === 'string' ? f : String(f?.name || ''))).filter(Boolean);

      if (uOutNames.length > 0) {
        resolvedParsed = uOutNames.map((name) => uMetaByName.get(name) || { name, type: 'string', sample: '' });
        const allowedSet = new Set(uOutNames);
        const kept = resolvedSelected.filter((name) => allowedSet.has(String(name)));
        resolvedSelected = kept.length > 0 ? kept : uOutNames;
      }
    }

    return {
      ...base,
      input_source: base.input_source || 'message',
      input_format: base.input_format || 'json',
      input_delimiter: base.input_delimiter || ',',
      input_sample: base.input_sample || '',
      input_file_path: base.input_file_path || '',
      input_path_prefix: base.input_path_prefix || 'C:\\',
      sample_records: base.sample_records || 10,
      has_header: base.has_header !== false,
      parsed_fields: resolvedParsed,
      selected_fields: resolvedSelected,
      transformation_mode: base.transformation_mode || 'blocks',
      transformation_blocks: base.transformation_blocks || [],
      transformation_code: base.transformation_code || '',
      output_format: base.output_format || 'json',
      output_delimiter: base.output_delimiter || ',',
      output_destination: base.output_destination || 'variable',
      output_file_path: base.output_file_path || '',
      output_path_prefix: base.output_path_prefix || 'C:\\',
      output_variable_name: base.output_variable_name || 'TransformResult',
      output_mappings: base.output_mappings || [],
      output_fields: base.output_fields || [],
    };
  });
  const [connectorMeta, setConnectorMeta] = useState<any>(null);
  useEffect(() => {
    if (mode !== 'source' || !config.connector_id) { setConnectorMeta(null); return; }
    fetch(`${API_BASE_URL}/api/connectors/${encodeURIComponent(config.connector_id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => {
        if (!c) return;
        setConnectorMeta(c);
        const cat = String(c.category || '').toLowerCase();
        const cc = c.config || {};
        const nextSrc = (cat === 'file' || cat === 'storage') ? 'file' : (cat === 'rdb' || cat === 'db') ? 'db' : 'message';
        const fmtRaw = String(cc.file_format || (c.provider === 'csv' ? 'csv' : 'json')).toLowerCase();
        const nextFmt = fmtRaw === 'csv' ? 'delimited' : 'json';
        setConfig((prev) => ({
          ...prev,
          input_source: nextSrc,
          input_format: nextFmt,
          input_delimiter: cc.delimiter || prev.input_delimiter || ',',
          encoding: cc.encoding || prev.encoding || 'utf-8-sig',
          root_path: cc.root_path ?? prev.root_path ?? '',
        }));
      })
      .catch(() => {});
  }, [mode, config.connector_id]);

  const [parseError, setParseError] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [sampleViewMode, setSampleViewMode] = useState<'raw' | 'tree'>('tree');
  const [expandedJsonNodes, setExpandedJsonNodes] = useState<Set<string>>(new Set());
  const [matchedFiles, setMatchedFiles] = useState<string[]>([]);
  const [selectedSampleFile, setSelectedSampleFile] = useState<string>('');
  const [resolvedFolder, setResolvedFolder] = useState<string>('');

  const loadSampleFromConnector = async (connId: string, chosenFile?: string) => {
    setIsLoadingFile(true);
    setParseError(null);
    try {
      const conn = (await connectorsApi.list()).find((c) => c.id === connId);
      if (!conn) return;
      const qs = new URLSearchParams({ limit: String(config.sample_records || 10) });
      if (chosenFile) qs.set('file_name', chosenFile);
      const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connId)}?${qs.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setParseError(err.detail || 'No matching sample files found in source folder');
        return;
      }
      const preview = await res.json();
      const rows = preview?.rows || preview?.records || preview?.sample || [];
      const folderStr = String(preview?.folder_path || conn.config?.folder_path || conn.config?.directory || '');
      const filesList: string[] = Array.isArray(preview?.matched_files) ? preview.matched_files : [];
      const activeFile = String(preview?.file_name || filesList[0] || '');
      const fullPath = folderStr && activeFile ? `${folderStr.replace(/[\\/]+$/, '')}\\${activeFile}` : String(conn.config?.file_path || folderStr);
      const lowerPath = (fullPath + ' ' + String(conn.config?.file_pattern || '')).toLowerCase();
      const isDb = conn.category === 'rdb' || conn.category === 'db';
      const detectedSource = isDb ? 'db' : 'file';
      const detectedFormat = lowerPath.includes('.csv') ? 'delimited' : 'json';
      const sampleText = Array.isArray(rows) && rows.length > 0 ? JSON.stringify(rows, null, 2) : config.input_sample;

      setResolvedFolder(folderStr);
      setMatchedFiles(filesList);
      setSelectedSampleFile(activeFile);

      const flattenFields = (obj: any, prefix = ''): ParsedField[] => {
        const out: ParsedField[] = [];
        if (Array.isArray(obj)) {
          if (obj.length > 0) out.push(...flattenFields(obj[0], prefix));
        } else if (obj && typeof obj === 'object') {
          for (const key of Object.keys(obj)) {
            const path = prefix ? `${prefix}.${key}` : key;
            const val = obj[key];
            const ftype = Array.isArray(val) ? 'array' : (typeof val as ParsedField['type']);
            out.push({ name: path, type: ftype, sample: String(val ?? '').substring(0, 50) });
            if (val && typeof val === 'object') out.push(...flattenFields(val, path));
          }
        }
        return out;
      };

      const seen = new Set<string>();
      const autoFields: ParsedField[] = [];
      for (const f of flattenFields(rows)) {
        if (!seen.has(f.name)) {
          seen.add(f.name);
          autoFields.push(f);
        }
      }

      setConfig(prev => {
        const nextParsed = autoFields.length > 0 ? autoFields : prev.parsed_fields;
        const validSet = new Set(nextParsed.map((f: ParsedField) => f.name));
        const pruned = (prev.selected_fields || []).filter((n: string) => validSet.has(n));
        return {
          ...prev,
          input_source: (node.config || {}).input_source || detectedSource,
          input_format: (node.config || {}).input_format || detectedFormat,
          input_file_path: fullPath || prev.input_file_path,
          input_sample: sampleText || prev.input_sample,
          parsed_fields: nextParsed,
          selected_fields: pruned.length > 0 ? pruned : nextParsed.map((f: ParsedField) => f.name),
        };
      });
    } catch (err: any) {
      setParseError(err?.message || 'Failed to check source folder for sample files');
    } finally {
      setIsLoadingFile(false);
    }
  };

  const syncFromBlocks = (blocks: TransformBlock[], prevConfig: Record<string, any>) => {
    const code = blocksToCode(blocks);
    const topAssignments = (blocks || []).filter((b) => b.type === 'set_value' && b.config?.target);
    const nextMappings = topAssignments.length > 0
      ? topAssignments.map((b) => {
          const expr = String(b.config?.expression || (b.config?.source ? `input.${b.config.source}` : '')).trim();
          const srcMatch = expr.match(/^input\.([A-Za-z0-9_.]+)$/);
          return {
            source: b.config?.source || (srcMatch ? srcMatch[1] : ''),
            target: String(b.config.target).trim(),
          };
        })
      : (prevConfig.output_mappings || []);
    const nextOutFields = topAssignments.length > 0
      ? topAssignments.map((b) => String(b.config.target).trim())
      : (prevConfig.output_fields || []);
    return {
      transformation_blocks: blocks,
      transformation_code: code,
      _auto_mapping_code: code,
      output_mappings: nextMappings,
      output_fields: nextOutFields,
    };
  };

  const buildTransformFromMappings = (mappings: Array<{ source: string; target: string }>, prevConfig: Record<string, any>) => {
    const valid = (mappings || []).filter((m) => m?.source?.trim() && m?.target?.trim());
    const manualBlocks = (prevConfig.transformation_blocks || []).filter(
      (b: TransformBlock) => !String(b.id || '').startsWith('map-block-') && !String(b.id || '').startsWith('code-block-')
    );
    const mappedBlocks: TransformBlock[] = valid.map((m, idx) => ({
      id: `map-block-${idx}-${m.source}-${m.target}`,
      type: 'set_value',
      config: { source: m.source.trim(), target: m.target.trim(), autoMapped: true },
    }));
    const nextBlocks = [...mappedBlocks, ...manualBlocks];
    const generatedCode = blocksToCode(nextBlocks);
    return {
      output_fields: valid.map((m) => m.target.trim()),
      transformation_blocks: nextBlocks,
      transformation_code: generatedCode,
      _auto_mapping_code: generatedCode,
    };
  };

  const blocksToCode = (blocks: TransformBlock[], indent = ''): string => {
    const out: string[] = [];
    for (const b of blocks || []) {
      const c = b.config || {};
      if (b.type === 'set_value' && c.target) {
        const rhs = c.expression || (c.source ? `input.${c.source}` : '');
        if (rhs) out.push(`${indent}output.${c.target} = ${rhs};`);
      } else if (b.type === 'condition' && c.condition) {
        const children: TransformBlock[] = Array.isArray(c.children) ? c.children : [];
        const inner = children.length > 0
          ? blocksToCode(children, indent + '  ')
          : String(c.then_code || '').trim().split(/\r?\n/).filter(Boolean).map(l => `${indent}  ${l.trim().replace(/;$/, '')};`).join('\n');
        out.push(inner ? `${indent}if (${c.condition}) {\n${inner}\n${indent}}` : `${indent}// if (${c.condition})`);
      } else if (b.type === 'transform' && (c.target || c.code)) {
        if (c.target && c.expression) out.push(`${indent}output.${c.target} = ${c.expression};`);
        else if (c.code) out.push(String(c.code).trim().split(/\r?\n/).map(l => `${indent}${l}`).join('\n'));
      } else if (b.type === 'loop' && c.code) {
        out.push(String(c.code).trim().split(/\r?\n/).map(l => `${indent}${l}`).join('\n'));
      }
    }
    return out.join('\n');
  };

  const parseCodeToBlocks = (codeStr: string, existing: TransformBlock[] = []): TransformBlock[] => {
    const lines = String(codeStr || '').split(/\r?\n/);
    const parseRange = (start: number, end: number, pfx: string): TransformBlock[] => {
      const res: TransformBlock[] = [];
      let i = start;
      while (i < end) {
        const line = lines[i].trim();
        if (!line) { i++; continue; }
        const ifM = line.match(/^(?:\/\/\s*)?if\s*\((.+)\)\s*\{?$/);
        if (ifM) {
          let bodyStart = i + 1, bodyEnd = i + 1;
          if (line.endsWith('{')) {
            let depth = 1;
            while (bodyEnd < end && depth > 0) {
              const t = lines[bodyEnd].trim();
              if (t.endsWith('{')) depth++;
              else if (t === '}') depth--;
              bodyEnd++;
            }
            const children = parseRange(bodyStart, bodyEnd - 1, `${pfx}-${res.length}`);
            res.push({ id: `code-block${pfx}-${res.length}-cond`, type: 'condition', config: { condition: ifM[1].trim(), children } });
            i = bodyEnd;
            continue;
          }
          res.push({ id: `code-block${pfx}-${res.length}-cond`, type: 'condition', config: { condition: ifM[1].trim(), children: [] } });
          i++;
          continue;
        }
        const m = line.replace(/;$/, '').match(/^(?:output\.)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
        if (m) res.push({ id: `code-block${pfx}-${res.length}-${m[1]}`, type: 'set_value', config: { target: m[1].trim(), expression: m[2].trim() } });
        i++;
      }
      return res;
    };
    const parsed = parseRange(0, lines.length, '');
    return parsed.length > 0 ? parsed : (existing || []);
  };

  useEffect(() => {
    if (Array.isArray(config.output_mappings) && config.output_mappings.some((m: any) => m?.source && m?.target)) {
      setConfig((prev) => ({
        ...prev,
        ...buildTransformFromMappings(prev.output_mappings, prev),
      }));
    } else if (config.transformation_code && config.transformation_code.trim()) {
      setConfig((prev) => ({
        ...prev,
        transformation_blocks: parseCodeToBlocks(prev.transformation_code, prev.transformation_blocks),
      }));
    }
  }, []);

  useEffect(() => {
    if (upstreamNode?.type === 'api-request') {
      const apiCfg = upstreamNode.config || {};
      const sampleData = apiCfg.external_api_sample;
      const apiFieldsList: string[] = Array.isArray(apiCfg.external_api_fields) ? apiCfg.external_api_fields : [];

      const flattenApi = (obj: any, prefix = ''): ParsedField[] => {
        const out: ParsedField[] = [];
        if (Array.isArray(obj)) {
          if (obj.length > 0) out.push(...flattenApi(obj[0], prefix));
        } else if (obj && typeof obj === 'object') {
          for (const key of Object.keys(obj)) {
            const path = prefix ? `${prefix}.${key}` : key;
            const val = obj[key];
            const ftype = Array.isArray(val) ? 'array' : (typeof val as ParsedField['type']);
            out.push({ name: path, type: ftype, sample: String(val ?? '').substring(0, 50) });
            if (val && typeof val === 'object') out.push(...flattenApi(val, path));
          }
        }
        return out;
      };

      const seen = new Set<string>();
      const parsedFromSample: ParsedField[] = [];
      if (sampleData !== undefined && sampleData !== null) {
        for (const f of flattenApi(sampleData)) {
          if (!seen.has(f.name)) {
            seen.add(f.name);
            parsedFromSample.push(f);
          }
        }
      }

      const fallbackFields: ParsedField[] = apiFieldsList
        .map((raw) => raw.replace(/^\[\]\.?/, '').replace(/\[\]/g, ''))
        .filter((name, i, arr) => name && arr.indexOf(name) === i)
        .map((name) => ({ name, type: 'string' as ParsedField['type'], sample: '' }));

      const nextParsed = parsedFromSample.length > 0 ? parsedFromSample : fallbackFields;
      const sampleText = sampleData !== undefined && sampleData !== null
        ? JSON.stringify(Array.isArray(sampleData) ? sampleData.slice(0, 5) : sampleData, null, 2)
        : (fallbackFields.length > 0
            ? JSON.stringify([Object.fromEntries(fallbackFields.filter((f) => !f.name.includes('.')).map((f) => [f.name, '']))], null, 2)
            : '');

      if (nextParsed.length > 0 || sampleText) {
        setConfig((prev) => {
          const validSet = new Set(nextParsed.map((f) => f.name));
          const pruned = (prev.selected_fields || []).filter((n: string) => validSet.has(n));
          return {
            ...prev,
            input_source: 'message',
            input_format: 'json',
            input_sample: sampleText || prev.input_sample,
            parsed_fields: nextParsed.length > 0 ? nextParsed : prev.parsed_fields,
            selected_fields: pruned.length > 0 ? pruned : nextParsed.map((f) => f.name),
          };
        });
      }
      return;
    }

    const uCfg = upstreamNode?.config || {};
    const hasUpstreamSchema =
      (Array.isArray(uCfg.parsed_fields) && uCfg.parsed_fields.length > 0) ||
      (Array.isArray(uCfg.output_fields) && uCfg.output_fields.length > 0) ||
      (Array.isArray(uCfg.selected_fields) && uCfg.selected_fields.length > 0);
    if (hasUpstreamSchema) return;
    const connId = uCfg.connector_id;
    if (!connId) return;
    loadSampleFromConnector(connId, uCfg.source_file || undefined);
  }, [upstreamNode?.id, upstreamNode?.type, upstreamNode?.config?.connector_id, upstreamNode?.config?.external_api_sample, upstreamNode?.config?.external_api_fields]);

  const toggleNode = (path: string) => {
    setExpandedNodes(prev => ({ ...prev, [path]: !prev[path] }));
  };

  const expandAll = () => {
    const allPaths: Record<string, boolean> = {};
    config.parsed_fields.forEach((f: ParsedField) => {
      const parts = f.name.split('.');
      let path = '';
      parts.forEach((part, idx) => {
        path = path ? `${path}.${part}` : part;
        if (idx < parts.length - 1) allPaths[path] = true;
      });
    });
    setExpandedNodes(allPaths);
  };

  const collapseAll = () => {
    setExpandedNodes({});
  };

  // JSON Tree View functions
  const toggleJsonNode = (path: string) => {
    setExpandedJsonNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(path)) {
        newSet.delete(path);
      } else {
        newSet.add(path);
      }
      return newSet;
    });
  };

  const parseJsonOrJsonl = (raw: string): any => {
    const trimmed = raw.trim();
    try {
      return JSON.parse(trimmed);
    } catch (firstErr) {
      const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length > 1) {
        return lines.map((line) => JSON.parse(line));
      }
      throw firstErr;
    }
  };

  const expandAllJson = () => {
    try {
      const parsed = parseJsonOrJsonl(config.input_sample);
      const allPaths = new Set<string>();
      const collectPaths = (obj: any, prefix = '') => {
        if (Array.isArray(obj)) {
          allPaths.add(prefix || 'root');
          obj.forEach((item, idx) => {
            if (typeof item === 'object' && item !== null) {
              collectPaths(item, `${prefix}[${idx}]`);
            }
          });
        } else if (obj && typeof obj === 'object') {
          if (prefix) allPaths.add(prefix);
          else allPaths.add('root');
          Object.keys(obj).forEach(key => {
            const path = prefix ? `${prefix}.${key}` : key;
            if (typeof obj[key] === 'object' && obj[key] !== null) {
              collectPaths(obj[key], path);
            }
          });
        }
      };
      collectPaths(parsed);
      setExpandedJsonNodes(allPaths);
    } catch {
      // Invalid JSON
    }
  };

  const collapseAllJson = () => {
    setExpandedJsonNodes(new Set());
  };

  // Render JSON Tree
  const renderJsonTree = (data: any, path = '', depth = 0): React.ReactNode => {
    if (data === null) return <span style={{ color: '#f59e0b' }}>null</span>;
    if (typeof data === 'boolean') return <span style={{ color: '#f59e0b' }}>{data ? 'true' : 'false'}</span>;
    if (typeof data === 'number') return <span style={{ color: '#3b82f6' }}>{data}</span>;
    if (typeof data === 'string') return <span style={{ color: '#22c55e' }}>"{data}"</span>;

    const isArray = Array.isArray(data);
    const entries = isArray ? data.map((v, i) => [i, v]) : Object.entries(data);
    const nodePath = path || 'root';
    const isExpanded = expandedJsonNodes.has(nodePath);
    const isEmpty = entries.length === 0;

    return (
      <Box sx={{ fontFamily: 'monospace', fontSize: 11 }}>
        <Box 
          onClick={() => !isEmpty && toggleJsonNode(nodePath)}
          sx={{ 
            display: 'inline-flex', 
            alignItems: 'center', 
            cursor: isEmpty ? 'default' : 'pointer',
            '&:hover': isEmpty ? {} : { bgcolor: 'rgba(139, 92, 246, 0.1)' },
            borderRadius: 0.5,
            px: 0.5,
          }}
        >
          {!isEmpty && (
            <ChevronRight sx={{ 
              fontSize: 13.5, 
              color: '#8b5cf6', 
              transform: isExpanded ? 'rotate(90deg)' : 'none',
              transition: 'transform 0.2s',
              mr: 0.25,
            }} />
          )}
          <span style={{ color: '#8b5cf6' }}>{isArray ? '[' : '{'}</span>
          {!isExpanded && !isEmpty && (
            <span style={{ color: '#6070a0', marginLeft: 4, marginRight: 4 }}>
              {isArray ? `${entries.length} items` : `${entries.length} keys`}
            </span>
          )}
          {!isExpanded && <span style={{ color: '#8b5cf6' }}>{isArray ? ']' : '}'}</span>}
        </Box>
        {isExpanded && (
          <>
            {entries.map(([key, value], idx) => {
              const childPath = isArray ? `${path}[${key}]` : (path ? `${path}.${key}` : String(key));
              return (
                <Box key={idx} sx={{ pl: 2.5, borderLeft: '1px solid #3a3a5a', ml: 0.75 }}>
                  {isArray ? (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                      <span style={{ color: '#cbd5e1', marginRight: 4 }}>{key}:</span>
                      {renderJsonTree(value, childPath, depth + 1)}
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                      <span style={{ color: '#f8fafc', marginRight: 4 }}>"{key}":</span>
                      {renderJsonTree(value, childPath, depth + 1)}
                    </Box>
                  )}
                </Box>
              );
            })}
            <Box sx={{ pl: depth > 0 ? 0.5 : 0 }}>
              <span style={{ color: '#8b5cf6' }}>{isArray ? ']' : '}'}</span>
            </Box>
          </>
        )}
      </Box>
    );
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
      '&::placeholder': { color: '#e2e8f0', opacity: 1 },
    },
    '& .MuiSelect-icon': { color: '#f1f5f9' },
    '& .MuiInputLabel-root': { color: '#e2e8f0' },
  };

    useEffect(() => {
    if (mode !== 'transform' || !upstreamNode) return;
    const uc = upstreamNode.config || {};
    const rawUp: ParsedField[] = Array.isArray(uc.parsed_fields) && uc.parsed_fields.length > 0 ? uc.parsed_fields
      : Array.isArray(uc.output_fields) && uc.output_fields.length > 0 ? uc.output_fields.map((n: any) => ({ name: typeof n === 'string' ? n : String(n?.name || ''), type: 'string' as const }))
      : Array.isArray(uc.selected_fields) && uc.selected_fields.length > 0 ? uc.selected_fields.map((n: string) => ({ name: n, type: 'string' as const }))
      : Array.isArray(uc.external_api_fields) ? uc.external_api_fields.map((n: string) => ({ name: n, type: 'string' as const })) : [];
    const allowedOut: string[] = Array.isArray(uc.output_fields) && uc.output_fields.length > 0
      ? uc.output_fields.map((f: any) => (typeof f === 'string' ? f : String(f?.name || f?.field || ''))).filter(Boolean)
      : Array.isArray(uc.selected_fields) && uc.selected_fields.length > 0
        ? uc.selected_fields.map((f: any) => String(f)).filter(Boolean)
        : rawUp.map((f) => f.name);
    const allowedSet = new Set(allowedOut);
    const up = allowedOut.length > 0 ? rawUp.filter((f) => allowedSet.has(f.name)) : rawUp;
    const finalUp = up.length > 0 ? up : allowedOut.map((n) => ({ name: n, type: 'string' as const }));
    if (finalUp.length > 0) {
      const validSet = new Set(finalUp.map((f) => f.name));
      setConfig((prev) => {
        const kept = (prev.selected_fields || []).filter((n: string) => validSet.has(n));
        return {
          ...prev,
          parsed_fields: finalUp,
          selected_fields: kept.length > 0 ? kept : finalUp.map((f) => f.name),
        };
      });
    }
  }, [mode, upstreamNode]);

  const parseSample = () => {
    const sample = config.input_sample.trim();
    if (!sample) {
      setParseError('Please enter a sample message');
      return;
    }

    setParseError(null);
    const fields: ParsedField[] = [];

    try {
      if (config.input_format === 'json') {
        const parsed = parseJsonOrJsonl(sample);
        const extractFields = (obj: any, prefix = ''): ParsedField[] => {
          const result: ParsedField[] = [];
          if (Array.isArray(obj)) {
            if (obj.length > 0) {
              result.push(...extractFields(obj[0], prefix));
            }
          } else if (obj && typeof obj === 'object') {
            for (const key of Object.keys(obj)) {
              const path = prefix ? `${prefix}.${key}` : key;
              const value = obj[key];
              const type = Array.isArray(value) ? 'array' : typeof value as ParsedField['type'];
              result.push({ name: path, type, sample: String(value).substring(0, 50) });
              if (typeof value === 'object' && value !== null) {
                result.push(...extractFields(value, path));
              }
            }
          }
          return result;
        };
        const extractedFields = extractFields(parsed);
        const seenNames = new Set<string>();
        for (const field of extractedFields) {
          if (!seenNames.has(field.name)) {
            seenNames.add(field.name);
            fields.push(field);
          }
        }
      } else {
        const delimiter = config.input_delimiter || ',';
        const lines = sample.split('\n').filter(l => l.trim());
        if (lines.length > 0) {
          const firstLine = lines[0];
          const firstLineValues = firstLine.split(delimiter).map(h => h.trim());
          
          if (config.has_header) {
            const dataLine = lines.length > 1 ? lines[1].split(delimiter) : [];
            firstLineValues.forEach((header, idx) => {
              if (header) {
                const sampleValue = dataLine[idx]?.trim() || '';
                const type = !isNaN(Number(sampleValue)) && sampleValue ? 'number' : 'string';
                fields.push({ name: header, type, sample: sampleValue });
              }
            });
          } else {
            firstLineValues.forEach((value, idx) => {
              const trimmedValue = value.trim();
              const type = !isNaN(Number(trimmedValue)) && trimmedValue ? 'number' : 'string';
              fields.push({ name: `Field${idx + 1}`, type, sample: trimmedValue });
            });
          }
        }
      }

      const validNames = new Set(fields.map((f) => f.name));
      const keptSelected = (config.selected_fields || []).filter((n: string) => validNames.has(n));
      setConfig({
        ...config,
        parsed_fields: fields,
        selected_fields: keptSelected.length > 0 ? keptSelected : fields.map((f) => f.name),
      });
    } catch (err: any) {
      setParseError(`Parse error: ${err.message}`);
    }
  };

  const addOutputMapping = () => {
    setConfig({
      ...config,
      output_mappings: [...config.output_mappings, { source: '', target: '' }],
    });
  };

  const removeOutputMapping = (index: number) => {
    const updated = config.output_mappings.filter((_: any, i: number) => i !== index);
    setConfig({ ...config, output_mappings: updated, ...buildTransformFromMappings(updated, config) });
  };

  const updateOutputMapping = (index: number, key: string, value: string) => {
    const updated = [...config.output_mappings];
    updated[index] = { ...updated[index], [key]: value };
    setConfig({ ...config, output_mappings: updated, ...buildTransformFromMappings(updated, config) });
  };

  const addBlock = (type: TransformBlock['type']) => {
    const cfg = type === 'condition' ? { condition: 'vars.index >= 0', then_code: 'output.OutIndex = vars.index' } : type === 'set_value' ? { target: 'OutIndex', expression: 'vars.index' } : { code: '' };
    const next = [...config.transformation_blocks, { id: `block-${Date.now()}`, type, config: cfg }];
    setConfig({ ...config, ...syncFromBlocks(next, config) });
  };
  const updateBlock = (id: string, patch: Record<string, any>) => {
    const next = config.transformation_blocks.map((b: TransformBlock) => b.id === id ? { ...b, config: { ...(b.config || {}), ...patch } } : b);
    setConfig({ ...config, ...syncFromBlocks(next, config) });
  };
  const removeBlock = (id: string) => {
    const next = config.transformation_blocks.filter((b: TransformBlock) => b.id !== id);
    setConfig({ ...config, ...syncFromBlocks(next, config) });
  };

  const handleSave = () => {
    if (mode === 'source') {
      const sel = Array.isArray(config.selected_fields) ? config.selected_fields : [];
      {
      const nextCfg = { ...config, parsed_fields: config.parsed_fields || [], output_fields: sel };
      const vRes = runComponentValidation(node.type, nextCfg);
      onSave({ ...nextCfg, is_valid: vRes.valid, validation_errors: vRes.errors });
    }
    } else {
      onSave(config);
    }
  };

  // Build tree structure from flat fields
  interface TreeNode {
    _field: ParsedField | null;
    _children: Record<string, TreeNode>;
  }
  
  const buildTree = (fields: ParsedField[]): Record<string, TreeNode> => {
    const tree: Record<string, TreeNode> = {};
    const sortedFields = [...fields].sort((a, b) => 
      a.name.split('.').length - b.name.split('.').length
    );
    
    sortedFields.forEach(field => {
      const parts = field.name.split('.');
      let current = tree;
      
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;
        
        if (!current[part]) {
          current[part] = { _field: null, _children: {} };
        }
        
        if (isLast) {
          current[part]._field = field;
        }
        
        current = current[part]._children;
      }
    });
    
    return tree;
  };

  const renderTree = (node: Record<string, TreeNode>, depth = 0, parentPath = ''): React.ReactNode[] => {
    return Object.keys(node).map(key => {
      const item = node[key];
      const fullPath = parentPath ? `${parentPath}.${key}` : key;
      const field = item._field;
      const hasChildren = Object.keys(item._children).length > 0;
      const isSelected = config.selected_fields?.includes(field?.name);
      const indentPx = depth * 20;

      return (
        <Box key={fullPath}>
          <Box 
            sx={{ 
              display: 'flex', alignItems: 'center', gap: 0.5,
              py: 0.35, pr: 0.5, cursor: field ? 'pointer' : 'default',
              borderRadius: 0.5,
              bgcolor: isSelected ? 'rgba(139, 92, 246, 0.15)' : 'transparent',
              '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.08)' },
              paddingRight: `${indentPx + 4}px`,
            }}
            onClick={() => {
              if (field) {
                const selected: string[] = config.selected_fields || [];
                const prefix1 = `${field.name}.`;
                const prefix2 = `${fullPath}.`;
                const isTargetOrDescendant = (name: string) =>
                  name === field.name || name.startsWith(prefix1) || name.startsWith(prefix2);

                if (isSelected) {
                  setConfig({
                    ...config,
                    selected_fields: selected.filter((n: string) => !isTargetOrDescendant(n)),
                  });
                } else {
                  const descendants = (config.parsed_fields || [])
                    .map((f: ParsedField) => f.name)
                    .filter((n: string) => isTargetOrDescendant(n));
                  const merged = Array.from(new Set([...selected, field.name, ...descendants]));
                  setConfig({ ...config, selected_fields: merged });
                }
              }
            }}
          >
            {depth > 0 && (
              <Box sx={{ display: 'flex', alignItems: 'center', color: '#5a5a7a', fontSize: 11.5, fontFamily: 'monospace', userSelect: 'none' }}>
                {'│  '.repeat(depth - 1)}├─
              </Box>
            )}
            
            {field && (
              <Box sx={{ 
                width: 14, height: 14, borderRadius: 0.5, 
                border: '1.5px solid', borderColor: isSelected ? '#8b5cf6' : '#5a5a7a',
                bgcolor: isSelected ? '#8b5cf6' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                {isSelected && <Typography sx={{ fontSize: 11.5, color: '#fff', lineHeight: 1 }}>✓</Typography>}
              </Box>
            )}
            
            {hasChildren && (
              <Box 
                onClick={(e) => { e.stopPropagation(); toggleNode(fullPath); }}
                sx={{ cursor: 'pointer', display: 'flex', alignItems: 'center', px: 0.25, '&:hover': { color: '#8b5cf6' } }}
              >
                <Typography sx={{ fontSize: 13.5, color: '#6366f1' }}>
                  {expandedNodes[fullPath] ? '📂' : '📁'}
                </Typography>
              </Box>
            )}
            
            <Typography 
              onClick={(e) => { if (hasChildren) { e.stopPropagation(); toggleNode(fullPath); } }}
              sx={{ 
                fontSize: 13.5, color: field ? (isSelected ? '#fff' : '#c0c0e0') : '#cbd5e1',
                fontWeight: hasChildren ? 600 : 400, cursor: hasChildren ? 'pointer' : 'default',
                '&:hover': hasChildren ? { color: '#8b5cf6' } : {},
              }}
            >
              {key}
            </Typography>
            
            {field && (
              <Chip
                label={field.type}
                size="small"
                sx={{
                  height: 14,
                  bgcolor: field.type === 'number' ? 'rgba(59, 130, 246, 0.2)' : 
                           field.type === 'boolean' ? 'rgba(245, 158, 11, 0.2)' :
                           field.type === 'array' ? 'rgba(139, 92, 246, 0.2)' :
                           field.type === 'object' ? 'rgba(34, 197, 94, 0.2)' :
                           'rgba(100, 100, 140, 0.2)',
                  color: field.type === 'number' ? '#3b82f6' : 
                         field.type === 'boolean' ? '#f59e0b' :
                         field.type === 'array' ? '#8b5cf6' :
                         field.type === 'object' ? '#22c55e' : '#e2e8f0',
                  fontSize: 12.5, '& .MuiChip-label': { px: 0.5, py: 0 },
                }}
              />
            )}
          </Box>
          
          {hasChildren && expandedNodes[fullPath] && renderTree(item._children, depth + 1, fullPath)}
        </Box>
      );
    });
  };

  return (
    <Box sx={{ 
      display: 'flex', flexDirection: 'column', 
      height: isMaximized ? '100%' : '80vh', 
      maxHeight: isMaximized ? '100%' : 700,
      transition: 'all 0.3s ease'
    }}>
      {/* Header - Compact */}
      <Box sx={{ 
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        px: 2, py: 1, borderBottom: '1px solid #3a3a5a', 
        background: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)',
        flexShrink: 0,
      }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{
            width: 32, height: 32, borderRadius: 1.5,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16,
            boxShadow: '0 2px 8px rgba(99, 102, 241, 0.3)',
          }}>
            🔄
          </Box>
          <Box>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Configure {component?.name || 'Transform Data'}</Typography>
            <Typography sx={{ fontSize: 12.5, color: '#cbd5e1' }}>{component?.description || 'Configure node input and output'}</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Button
            size="small"
            onClick={() => setConfig({ ...config, log_level: (config.log_level || 'normal') === 'verbose' ? 'normal' : 'verbose' })}
            sx={{
              fontSize: 13.5,
              textTransform: 'none',
              py: 0.25,
              px: 1,
              borderRadius: 1,
              bgcolor: (config.log_level || 'normal') === 'verbose' ? 'rgba(34, 197, 94, 0.2)' : '#252540',
              color: (config.log_level || 'normal') === 'verbose' ? '#4ade80' : '#94a3b8',
              border: '1px solid',
              borderColor: (config.log_level || 'normal') === 'verbose' ? '#22c55e' : '#3a3a5a',
            }}
          >
            Log: {(config.log_level || 'normal') === 'verbose' ? 'Verbose' : 'Normal'}
          </Button>
          <IconButton size="small" onClick={onToggleMaximize} sx={{ color: '#e2e8f0', '&:hover': { color: '#6366f1' } }} title={isMaximized ? 'Minimize' : 'Maximize'}>
            {isMaximized ? <Box sx={{ fontSize: 14, fontWeight: 'bold' }}>⊟</Box> : <Box sx={{ fontSize: 14, fontWeight: 'bold' }}>⊞</Box>}
          </IconButton>
          <IconButton size="small" onClick={onClose} sx={{ color: '#e2e8f0', '&:hover': { color: '#ef4444' } }}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>
      </Box>

      {/* Tabs */}
      {mode === 'transform' && (
      <Box sx={{ borderBottom: '1px solid #3a3a5a', bgcolor: '#252540', px: 1 }}>
        <Tabs 
          value={activeTab} 
          onChange={(_, v) => {
            if (v === 2) {
              setConfig((prev) => ({
                ...prev,
                ...buildTransformFromMappings(prev.output_mappings || [], prev),
              }));
            }
            setActiveTab(v);
          }}
          variant="fullWidth"
          sx={{
            minHeight: 32,
            '& .MuiTab-root': { color: '#e2e8f0', fontWeight: 500, fontSize: 12.5, textTransform: 'none', minHeight: 32, py: 0.5, '&.Mui-selected': { color: '#fff' } },
            '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 2 },
          }}
        >
          <Tab icon={<Message sx={{ fontSize: 14 }} />} iconPosition="start" label="Input" sx={{ gap: 0.5 }} />
          <Tab icon={<DataObject sx={{ fontSize: 14 }} />} iconPosition="start" label="Output Fields" sx={{ gap: 0.5 }} />
          <Tab icon={<Code sx={{ fontSize: 14 }} />} iconPosition="start" label="Transformation" sx={{ gap: 0.5 }} />
        </Tabs>
      </Box>
      )}

      {/* Content */}
      <Box sx={{ p: 2, flex: 1, overflowY: 'auto', '&::-webkit-scrollbar': { width: 6 }, '&::-webkit-scrollbar-track': { bgcolor: '#1a1a2e' }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 3, '&:hover': { bgcolor: '#6366f1' } } }}>
        {/* INPUT TAB */}
        {activeTab === 0 && (
          mode === 'transform' ? (
            <Box sx={{ p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3a3a5a' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                <Box>
                  <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Input Fields from Connected Upstream Component</Typography>
                  <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>{upstreamNode ? `Source: ${upstreamNode.config?.template_name || upstreamNode.type}` : 'No upstream component connected yet.'}</Typography>
                </Box>
                <Typography sx={{ fontSize: 13.5, color: '#8b5cf6', fontWeight: 600 }}>Selected: {config.selected_fields?.length || 0} / {(config.parsed_fields || []).length}</Typography>
              </Box>
              {(config.parsed_fields || []).length > 0 ? (
                <>
                  <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
                    <Button size="small" onClick={() => setConfig({ ...config, selected_fields: config.parsed_fields.map((f: ParsedField) => f.name) })} sx={{ fontSize: 11.5, color: '#8b5cf6', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Select All</Button>
                    <Button size="small" onClick={() => setConfig({ ...config, selected_fields: [] })} sx={{ fontSize: 11.5, color: '#cbd5e1', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Clear All</Button>
                  </Box>
                  <Box sx={{ maxHeight: 340, overflowY: 'auto', bgcolor: '#1a1a2e', borderRadius: 1.5, p: 1.5, border: '1px solid #3a3a5a' }}>
                    {config.parsed_fields.map((f: ParsedField, idx: number) => {
                      const checked = (config.selected_fields || []).includes(f.name);
                      return (
                        <Box key={idx} onClick={() => { const cur = config.selected_fields || []; setConfig({ ...config, selected_fields: checked ? cur.filter((x: string) => x !== f.name) : [...cur, f.name] }); }}
                          sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.6, borderRadius: 1, cursor: 'pointer', '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.12)' } }}>
                          <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: checked ? '#8b5cf6' : 'transparent', border: '1px solid', borderColor: checked ? '#8b5cf6' : '#5a5a7a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {checked && <Typography sx={{ fontSize: 11.5, color: '#fff' }}>?</Typography>}
                          </Box>
                          <Typography sx={{ fontSize: 11.5, color: '#e2e8f0', fontFamily: 'monospace', fontWeight: 500 }}>{f.name}</Typography>
                          <Typography sx={{ fontSize: 9.5, color: '#cbd5e1', ml: 'auto' }}>{f.type}</Typography>
                        </Box>
                      );
                    })}
                  </Box>
                </>
              ) : (
                <Box sx={{ p: 3, textAlign: 'center', bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px dashed #3a3a5a' }}>
                  <Typography sx={{ fontSize: 13.5, color: '#94a3b8', mb: 0.5 }}>No input fields available yet.</Typography>
                  <Typography sx={{ fontSize: 13.5, color: '#64748b' }}>Open the connected upstream source component and click "Parse Fields" first.</Typography>
                </Box>
              )}
            </Box>
          ) : (
            <Box>
            <Box sx={{ p: 1.5, mb: 1.5, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #3a3a5a' }}>
              <Typography sx={{ fontSize: 12.5, color: '#f8fafc', mb: 0.5, fontWeight: 500 }}>Node Name (Display Label)</Typography>
              <TextField
                size="small"
                fullWidth
                placeholder={`e.g. ${component?.name || 'Source'} 1`}
                value={config.node_name || ''}
                onChange={(e) => setConfig({ ...config, node_name: e.target.value })}
                sx={{
                  '& .MuiOutlinedInput-root': {
                    bgcolor: '#252540',
                    color: '#fff',
                    fontSize: 13,
                    '& fieldset': { borderColor: '#3a3a5a' },
                    '&:hover fieldset': { borderColor: '#6366f1' },
                  },
                }}
              />
            </Box>
            <Box sx={{ p: 1.5, mb: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #3a3a5a', display: 'flex', gap: 1.5, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <Box sx={{ flex: 2, minWidth: 220 }}>
                <Typography sx={{ fontSize: 12.5, color: '#f8fafc', mb: 0.5, fontWeight: 500 }}>File / Storage Connector <span style={{ color: '#ef4444' }}>*</span></Typography>
                <ConnectorSelect value={config.connector_id || ''} categories={['file', 'storage']} onChange={(id) => setConfig({ ...config, connector_id: id })} sx={{ bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }} />
              </Box>
              <Box sx={{ flex: 1.4, minWidth: 200 }}>
                <Typography sx={{ fontSize: 12.5, color: '#f8fafc', mb: 0.5, fontWeight: 500 }}>File Name / Mask / Regex</Typography>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="e.g. customer_order.json, *.json, re:^order_.*\.json$"
                  value={config.source_file || ''}
                  onChange={(e) => setConfig({ ...config, source_file: e.target.value })}
                  sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }}
                />
              </Box>
              {(config.input_format === 'json' || connectorMeta?.config?.file_format === 'json' || connectorMeta?.config?.file_format === 'jsonl') && (() => {
                const parser = String(connectorMeta?.config?.json_parser || 'auto').toLowerCase();
                const label = parser === 'jsonata'
                  ? 'JSONata Query Expression (optional)'
                  : parser === 'ijson'
                    ? 'ijson Stream Prefix (optional)'
                    : 'JSON Root Path (optional)';
                const placeholder = parser === 'jsonata'
                  ? 'e.g. payload.orders[amount > 0]'
                  : parser === 'ijson'
                    ? 'e.g. records.item or item'
                    : 'e.g. records or payload.items';
                return (
                  <Box sx={{ flex: 1.2, minWidth: 190 }}>
                    <Typography sx={{ fontSize: 12.5, color: '#f8fafc', mb: 0.5, fontWeight: 500 }}>{label}</Typography>
                    <TextField
                      fullWidth
                      size="small"
                      placeholder={placeholder}
                      value={config.root_path || ''}
                      onChange={(e) => setConfig({ ...config, root_path: e.target.value })}
                      sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }}
                    />
                  </Box>
                );
              })()}
              <Box sx={{ flex: 1, minWidth: 130 }}>
                <Typography sx={{ fontSize: 12.5, color: '#f8fafc', mb: 0.5, fontWeight: 500 }}>Max Records (0 = all)</Typography>
                <TextField fullWidth size="small" type="number" value={config.max_records ?? 0} onChange={(e) => setConfig({ ...config, max_records: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            </Box>
            {/* Inherited Connector Context or Manual Source Switcher */}
            {mode === 'source' && connectorMeta ? (
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 2, px: 1.5, py: 1, bgcolor: 'rgba(99, 102, 241, 0.12)', borderRadius: 2, border: '1px solid rgba(139, 92, 246, 0.4)' }}>
                <Typography sx={{ fontSize: 12.5, color: '#e2e8f0', fontWeight: 500 }}>
                  Inherited from <strong>{connectorMeta.name}</strong> ({connectorMeta.provider_label || connectorMeta.provider})
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  {connectorMeta.config?.directory && <Chip size="small" label={`Folder: ${connectorMeta.config.directory}`} sx={{ bgcolor: '#252540', color: '#cbd5e1', fontSize: 11.5 }} />}
                  <Chip size="small" label={`Format: ${(connectorMeta.config?.file_format || (connectorMeta.provider === 'csv' ? 'CSV' : 'JSON')).toUpperCase()}`} sx={{ bgcolor: '#252540', color: '#a5b4fc', fontSize: 11.5 }} />
                  <Chip size="small" label={`Encoding: ${connectorMeta.config?.encoding || 'utf-8-sig'}`} sx={{ bgcolor: '#252540', color: '#cbd5e1', fontSize: 11.5 }} />
                  {connectorMeta.config?.json_parser && <Chip size="small" label={`Parser: ${connectorMeta.config.json_parser}`} sx={{ bgcolor: '#252540', color: '#c4b5fd', fontSize: 11.5 }} />}
                </Box>
              </Box>
            ) : (
            <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 2, p: 0.5, mb: 2, border: '1px solid #3a3a5a' }}>
              {[
                { value: 'message', label: 'Message', icon: <Message sx={{ fontSize: 14 }} /> },
                { value: 'file', label: 'File', icon: <InsertDriveFile sx={{ fontSize: 14 }} /> },
                { value: 'db', label: 'Database', icon: <Storage sx={{ fontSize: 14 }} /> },
              ].map((opt) => (
                <Box
                  key={opt.value}
                  onClick={() => setConfig({ ...config, input_source: opt.value })}
                  sx={{
                    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                    py: 0.75, px: 1, borderRadius: 1.5, cursor: 'pointer', transition: 'all 0.2s',
                    bgcolor: config.input_source === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                    background: config.input_source === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                    '&:hover': { bgcolor: config.input_source === opt.value ? undefined : 'rgba(99, 102, 241, 0.1)' },
                  }}
                >
                  <Box sx={{ color: config.input_source === opt.value ? '#fff' : '#cbd5e1', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                  <Typography sx={{ fontSize: 12.5, fontWeight: config.input_source === opt.value ? 600 : 400, color: config.input_source === opt.value ? '#fff' : '#e2e8f0' }}>{opt.label}</Typography>
                </Box>
              ))}
  
            </Box>
            )}

            {(config.input_source === 'message' || config.input_source === 'file') && (
              <>
                {/* Settings Row */}
                <Box sx={{ display: 'flex', gap: 1, mb: 2, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #3a3a5a' }}>
                  {/* Format */}
                  <Box sx={{ flex: 1, borderRight: '1px solid #3a3a5a', pr: 1.5 }}>
                    <Typography sx={{ fontSize: 13.5, color: '#cbd5e1', mb: 0.75, textAlign: 'center' }}>Format</Typography>
                    <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'center' }}>
                      {[{ value: 'json', label: 'JSON' }, { value: 'delimited', label: 'CSV' }].map(opt => (
                        <Box
                          key={opt.value}
                          onClick={() => setConfig({ ...config, input_format: opt.value, parsed_fields: [], selected_fields: [], input_sample: '' })}
                          sx={{
                            px: 1.5, py: 0.4, borderRadius: 1, cursor: 'pointer',
                            bgcolor: config.input_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                            background: config.input_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                            border: '1px solid', borderColor: config.input_format === opt.value ? '#8b5cf6' : '#3a3a5a',
                          }}
                        >
                          <Typography sx={{ fontSize: 13.5, fontWeight: config.input_format === opt.value ? 600 : 400, color: config.input_format === opt.value ? '#fff' : '#e2e8f0' }}>{opt.label}</Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>

                  {/* Records & Header */}
                  <Box sx={{ flex: 1, borderRight: '1px solid #3a3a5a', pr: 1.5 }}>
                    <Typography sx={{ fontSize: 13.5, color: '#cbd5e1', mb: 0.75, textAlign: 'center' }}>Sample Records</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'center' }}>
                      <TextField
                        size="small" type="number" value={config.sample_records || 10}
                        onChange={(e) => setConfig({ ...config, sample_records: parseInt(e.target.value) || 10 })}
                        sx={{ width: 50, '& .MuiOutlinedInput-root': { bgcolor: '#252540', '& input': { py: 0.4, px: 0.75, fontSize: 12.5, color: '#fff', textAlign: 'center' }, '& fieldset': { borderColor: '#3a3a5a' } } }}
                        inputProps={{ min: 1, max: 100 }}
                      />
                      <Box 
                        onClick={() => setConfig({ ...config, has_header: !config.has_header })}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', px: 1, py: 0.4, borderRadius: 1, bgcolor: config.has_header ? 'rgba(34, 197, 94, 0.15)' : '#252540', border: '1px solid', borderColor: config.has_header ? '#22c55e' : '#3a3a5a' }}
                      >
                        <Box sx={{ width: 12, height: 12, borderRadius: 0.5, bgcolor: config.has_header ? '#22c55e' : 'transparent', border: '1px solid', borderColor: config.has_header ? '#22c55e' : '#5a5a7a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {config.has_header && <Typography sx={{ fontSize: 12.5, color: '#fff' }}>✓</Typography>}
                        </Box>
                        <Typography sx={{ fontSize: 11.5, color: config.has_header ? '#22c55e' : '#e2e8f0' }}>Header</Typography>
                      </Box>
                    </Box>
                  </Box>

                  {/* Delimiter */}
                  <Box sx={{ flex: 1, opacity: config.input_format === 'delimited' ? 1 : 0.3 }}>
                    <Typography sx={{ fontSize: 13.5, color: '#cbd5e1', mb: 0.75, textAlign: 'center' }}>Delimiter</Typography>
                    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                      <FormControl size="small" sx={{ width: 90 }} disabled={config.input_format !== 'delimited'}>
                        <Select
                          value={config.input_delimiter || ','} onChange={(e) => setConfig({ ...config, input_delimiter: e.target.value })}
                          sx={{ bgcolor: '#252540', '& .MuiSelect-select': { py: 0.4, px: 1, fontSize: 13.5, color: '#fff' }, '& fieldset': { borderColor: '#3a3a5a' } }}
                          MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#f8fafc', fontSize: 10 } } } }}
                        >
                          <MenuItem value=",">, Comma</MenuItem>
                          <MenuItem value=";">; Semicolon</MenuItem>
                          <MenuItem value="\t">Tab</MenuItem>
                          <MenuItem value="|">| Pipe</MenuItem>
                        </Select>
                      </FormControl>
                    </Box>
                  </Box>
                </Box>

                {/* Sample Message Header */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography sx={{ fontSize: 13.5, color: '#f8fafc', fontWeight: 500 }}>Sample Message</Typography>
                    {config.input_format === 'json' && config.input_sample && (
                      <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 1, p: 0.25, border: '1px solid #3a3a5a' }}>
                        <Button size="small" onClick={() => setSampleViewMode('tree')}
                          sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: 11.5, color: sampleViewMode === 'tree' ? '#fff' : '#cbd5e1', bgcolor: sampleViewMode === 'tree' ? '#6366f1' : 'transparent', borderRadius: 0.5, textTransform: 'none' }}>
                          Tree
                        </Button>
                        <Button size="small" onClick={() => setSampleViewMode('raw')}
                          sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: 11.5, color: sampleViewMode === 'raw' ? '#fff' : '#cbd5e1', bgcolor: sampleViewMode === 'raw' ? '#6366f1' : 'transparent', borderRadius: 0.5, textTransform: 'none' }}>
                          Text
                        </Button>
                      </Box>
                    )}
                  </Box>
                  <Button component="label" size="small" disabled={isLoadingFile}
                    startIcon={isLoadingFile ? <CircularProgress size={12} sx={{ color: '#8b5cf6' }} /> : <FolderOpen sx={{ fontSize: 14 }} />}
                    sx={{ color: '#8b5cf6', fontSize: 13.5, textTransform: 'none' }}>
                    {isLoadingFile ? 'Loading...' : 'Import from file'}
                    <input type="file" hidden accept=".json,.jsonl,.csv,.txt,.tsv"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          if (file.size > 5 * 1024 * 1024) {
                            setParseError(`File too large. Maximum: 5MB`);
                            e.target.value = '';
                            return;
                          }
                          setIsLoadingFile(true);
                          setParseError(null);
                          const maxRecords = config.sample_records || 10;
                          
                          if (config.input_format === 'delimited') {
                            const blob = file.slice(0, 100 * 1024);
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const content = event.target?.result as string;
                              const lines = content.split('\n');
                              const linesToKeep = config.has_header ? maxRecords + 1 : maxRecords;
                              setConfig({ ...config, input_sample: lines.slice(0, linesToKeep).join('\n') });
                              setIsLoadingFile(false);
                            };
                            reader.readAsText(blob);
                          } else {
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const content = event.target?.result as string;
                              setTimeout(() => {
                                try {
                                  const parsed = parseJsonOrJsonl(content);
                                  let result = content;
                                  if (Array.isArray(parsed)) {
                                    result = JSON.stringify(parsed.slice(0, maxRecords), null, 2);
                                  }
                                  setConfig({ ...config, input_sample: result });
                                } catch {
                                  setConfig({ ...config, input_sample: content.slice(0, 50000) });
                                }
                                setIsLoadingFile(false);
                              }, 10);
                            };
                            reader.readAsText(file);
                          }
                        }
                        e.target.value = '';
                      }}
                    />
                  </Button>
                </Box>
                
                {/* Raw/Tree View */}
                {/* Show text input for: CSV always, or JSON when in raw mode, or JSON when no content yet */}
                {(sampleViewMode === 'raw' || config.input_format !== 'json' || !config.input_sample) && (
                  <TextField fullWidth multiline rows={5} value={config.input_sample}
                    onChange={(e) => setConfig({ ...config, input_sample: e.target.value })}
                    placeholder={config.input_format === 'json' ? '{\n  "name": "John",\n  "age": 30\n}' : 'name,age\nJohn,30'}
                    sx={{ ...inputSx, mb: 2, '& .MuiInputBase-input': { fontFamily: "'Cascadia Code', 'Consolas', monospace", fontSize: 13.5, letterSpacing: '0.015em', color: '#f8fafc' } }}
                  />
                )}
                
                {sampleViewMode === 'tree' && config.input_format === 'json' && config.input_sample && (
                  <Box sx={{ mb: 2 }}>
                    <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                      <Button size="small" onClick={expandAllJson} sx={{ fontSize: 11.5, color: '#22c55e', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Expand All</Button>
                      <Button size="small" onClick={collapseAllJson} sx={{ fontSize: 11.5, color: '#cbd5e1', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Collapse All</Button>
                    </Box>
                    <Box sx={{ p: 2, bgcolor: '#2a2a42', borderRadius: 2, border: '1px solid #4a4a6a', maxHeight: 200, overflowY: 'auto', direction: 'ltr', textAlign: 'left', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-track': { bgcolor: '#1a1a2e', borderRadius: 2 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2, '&:hover': { bgcolor: '#6366f1' } } }}>
                      {(() => {
                        const sample = config.input_sample?.trim();
                        if (!sample) return <Typography sx={{ color: '#cbd5e1', fontSize: 11 }}>No data to display</Typography>;
                        try {
                          return renderJsonTree(parseJsonOrJsonl(sample));
                        } catch (err: any) {
                          return <Typography sx={{ color: '#ef4444', fontSize: 11 }}>Invalid JSON: {err.message}</Typography>;
                        }
                      })()}
                    </Box>
                  </Box>
                )}

                {/* Parse Button */}
                <Button variant="contained" size="small" startIcon={<Refresh sx={{ fontSize: 16 }} />} onClick={parseSample}
                  sx={{ mb: 2, background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' }}>
                  Parse Fields
                </Button>

                {parseError && (
                  <Box sx={{ p: 1.5, bgcolor: 'rgba(239, 68, 68, 0.1)', borderRadius: 1, border: '1px solid #ef4444', mb: 2 }}>
                    <Typography sx={{ fontSize: 13.5, color: '#ef4444' }}>⚠️ {parseError}</Typography>
                  </Box>
                )}

                {/* Source Folder & Matched File Banner */}
                {matchedFiles.length > 0 && (
                  <Box sx={{ p: 1.5, mb: 1.5, bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #3a3a5a' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                      <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>
                        Source Folder: <strong style={{ color: '#e2e8f0' }}>{resolvedFolder}</strong> ({matchedFiles.length} matching {matchedFiles.length === 1 ? 'file' : 'files'})
                      </Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <FormControl size="small" sx={{ minWidth: 180 }}>
                          <Select
                            value={selectedSampleFile}
                            onChange={(e) => {
                              const nextFile = String(e.target.value);
                              setSelectedSampleFile(nextFile);
                              if (upstreamNode?.config?.connector_id) {
                                loadSampleFromConnector(upstreamNode.config.connector_id, nextFile);
                              }
                            }}
                            sx={{ bgcolor: '#252540', '& .MuiSelect-select': { py: 0.4, px: 1, fontSize: 13.5, color: '#fff' }, '& fieldset': { borderColor: '#3a3a5a' } }}
                            MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#f8fafc', fontSize: 10 } } } }}
                          >
                            {matchedFiles.map((fn) => (
                              <MenuItem key={fn} value={fn}>{fn}</MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                        <Button
                          size="small"
                          disabled={isLoadingFile || !upstreamNode?.config?.connector_id}
                          onClick={() => upstreamNode?.config?.connector_id && loadSampleFromConnector(upstreamNode.config.connector_id, selectedSampleFile)}
                          sx={{ fontSize: 13.5, color: '#8b5cf6', textTransform: 'none', py: 0.3, minWidth: 'auto' }}
                        >
                          Refresh
                        </Button>
                      </Box>
                    </Box>
                  </Box>
                )}

                {/* Parsed Fields Tree */}
                {config.parsed_fields.length > 0 && (
                  <Box sx={{ p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3a3a5a', direction: 'ltr', textAlign: 'left' }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                      <Typography sx={{ fontSize: 12.5, color: '#22c55e', fontWeight: 600 }}>✓ Found {config.parsed_fields.length} fields</Typography>
                      <Typography sx={{ fontSize: 13.5, color: '#8b5cf6' }}>Selected: {config.selected_fields?.length || 0}</Typography>
                    </Box>
                    
                    <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
                      <Button size="small" onClick={() => setConfig({ ...config, selected_fields: config.parsed_fields.map((f: ParsedField) => f.name) })}
                        sx={{ fontSize: 11.5, color: '#8b5cf6', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Select All</Button>
                      <Button size="small" onClick={() => setConfig({ ...config, selected_fields: [] })}
                        sx={{ fontSize: 11.5, color: '#cbd5e1', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Clear All</Button>
                      <Box sx={{ borderLeft: '1px solid #3a3a5a', height: 12, mx: 0.5 }} />
                      <Button size="small" onClick={expandAll} sx={{ fontSize: 11.5, color: '#22c55e', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Expand All</Button>
                      <Button size="small" onClick={collapseAll} sx={{ fontSize: 11.5, color: '#cbd5e1', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Collapse All</Button>
                    </Box>
                    
                    <Box sx={{ maxHeight: 200, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                      {renderTree(buildTree(config.parsed_fields))}
                    </Box>
                  </Box>
                )}
              </>
            )}
          </Box>
          )
        )}

        {/* TRANSFORMATION TAB */}
        {activeTab === 2 && (
          <Box>
            {/* Mode Selection */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1.5, mb: 2 }}>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                {[{ value: 'blocks', label: 'Blocks', icon: <ViewModule sx={{ fontSize: 12 }} /> }, { value: 'code', label: 'Code', icon: <Code sx={{ fontSize: 12 }} /> }].map(opt => (
                  <Box key={opt.value} onClick={() => {
                    if (opt.value === 'blocks') {
                      const parsed = parseCodeToBlocks(config.transformation_code, config.transformation_blocks);
                      setConfig({ ...config, transformation_mode: 'blocks', ...syncFromBlocks(parsed, config) });
                    } else {
                      setConfig({ ...config, transformation_mode: opt.value, transformation_code: blocksToCode(config.transformation_blocks) || config.transformation_code });
                    }
                  }}
                    sx={{
                      px: 1.5, py: 0.4, borderRadius: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5,
                      bgcolor: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      background: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      border: '1px solid', borderColor: config.transformation_mode === opt.value ? '#8b5cf6' : '#3a3a5a',
                    }}>
                    <Box sx={{ color: config.transformation_mode === opt.value ? '#fff' : '#cbd5e1', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                    <Typography sx={{ fontSize: 13.5, fontWeight: config.transformation_mode === opt.value ? 600 : 400, color: config.transformation_mode === opt.value ? '#fff' : '#e2e8f0' }}>{opt.label}</Typography>
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: 13.5, color: '#cbd5e1' }}>Transformation Mode</Typography>
            </Box>

            {config.transformation_mode === 'blocks' ? (
              <Box>
                {config.selected_fields?.length > 0 && (
                  <Box sx={{ mb: 2, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a' }}>
                    <Typography sx={{ fontSize: 13.5, color: '#cbd5e1', mb: 1 }}>Selected fields ({config.selected_fields.length}):</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {config.selected_fields.map((fieldName: string, idx: number) => {
                        const field = config.parsed_fields.find((f: ParsedField) => f.name === fieldName);
                        return <Chip key={idx} label={fieldName} size="small" sx={{ bgcolor: field?.type === 'number' ? 'rgba(59, 130, 246, 0.2)' : field?.type === 'array' ? 'rgba(139, 92, 246, 0.2)' : '#3a3a5a', color: field?.type === 'number' ? '#3b82f6' : field?.type === 'array' ? '#8b5cf6' : '#f8fafc', fontSize: 11.5, height: 20 }} />;
                      })}
                    </Box>
                  </Box>
                )}

                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 1 }}>Add Block:</Typography>
                <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                  {[{ type: 'condition', label: '🔀 Condition', color: '#f59e0b' }, { type: 'set_value', label: '✏️ Set Value', color: '#22c55e' }, { type: 'transform', label: '🔄 Transform', color: '#3b82f6' }, { type: 'loop', label: '🔁 Loop', color: '#8b5cf6' }].map(block => (
                    <Button key={block.type} size="small" onClick={() => addBlock(block.type as TransformBlock['type'])}
                      sx={{ bgcolor: block.color + '30', color: '#f8fafc', border: `1px solid ${block.color}99`, fontSize: 12.5, fontWeight: 600, px: 1.5, py: 0.55, '&:hover': { bgcolor: block.color + '48' } }}>
                      {block.label}
                    </Button>
                  ))}
                </Box>

                {config.transformation_blocks.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 4, color: '#94a3b8' }}>
                    <Typography sx={{ fontSize: 32, mb: 1 }}>📦</Typography>
                    <Typography sx={{ fontSize: 12 }}>No blocks. Add a block above.</Typography>
                  </Box>
                ) : (
                  <>
                  {(() => {
                    const sx = { '& .MuiInputBase-root': { bgcolor: '#1a1a2e', color: '#e2e8f0', fontFamily: "'Cascadia Code', 'Consolas', monospace", fontSize: 13.5, letterSpacing: '0.015em', color: '#f8fafc' }, '& .MuiInputLabel-root': { color: '#94a3b8', fontSize: 11 } };
                    const makeBlock = (type: TransformBlock['type']): TransformBlock => ({
                      id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      type,
                      config: type === 'condition' ? { condition: 'vars.index >= 0', children: [] } : type === 'set_value' ? { target: 'OutIndex', expression: 'vars.index' } : { code: '' },
                    });
                    const getChildren = (b: TransformBlock): TransformBlock[] =>
                      Array.isArray(b.config?.children) ? b.config.children : (b.config?.then_code ? parseCodeToBlocks(b.config.then_code, []) : []);
                    const patchTree = (list: TransformBlock[], targetId: string, fn: (b: TransformBlock) => TransformBlock | null): TransformBlock[] =>
                      list.flatMap((b) => {
                        if (b.id === targetId) { const r = fn(b); return r ? [r] : []; }
                        if (b.type === 'condition') {
                          const nextKids = patchTree(getChildren(b), targetId, fn);
                          return [{ ...b, config: { ...(b.config || {}), children: nextKids, then_code: '' } }];
                        }
                        return [b];
                      });
                    const applyTree = (nextTree: TransformBlock[]) => setConfig({ ...config, ...syncFromBlocks(nextTree, config) });
                    const renderCard = (block: TransformBlock, depth = 0): React.ReactNode => {
                      const kids = block.type === 'condition' ? getChildren(block) : [];
                      const pickerOpen = !!expandedNodes[`add_${block.id}`];
                      return (
                        <Box key={block.id} sx={{ p: 1.5, borderRadius: 2, bgcolor: depth ? '#1e1e36' : '#252540', border: '1px solid #3a3a5a', borderLeft: depth ? '3px solid #f59e0b' : '1px solid #3a3a5a', display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#f8fafc' }}>{block.type === 'condition' ? 'Condition (if)' : block.type === 'set_value' ? 'Set Value' : block.type === 'transform' ? 'Transform' : 'Loop'}</Typography>
                            <IconButton size="small" onClick={() => applyTree(patchTree(config.transformation_blocks, block.id, () => null))} sx={{ color: '#ef4444' }}><Delete fontSize="small" /></IconButton>
                          </Box>
                          {block.type === 'condition' && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                              <TextField fullWidth size="small" label="Condition" value={block.config?.condition ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), condition: e.target.value } })))} sx={sx} />
                              {kids.length > 0 && <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pl: 1 }}>{kids.map((k) => renderCard(k, depth + 1))}</Box>}
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                <Button size="small" onClick={() => setExpandedNodes((prev) => ({ ...prev, [`add_${block.id}`]: !prev[`add_${block.id}`] }))} sx={{ minWidth: 28, px: 1, fontSize: 13.5, fontWeight: 700, color: '#f59e0b', bgcolor: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.4)' }}>+</Button>
                                {pickerOpen && ([{ type: 'condition', label: 'Condition', color: '#f59e0b' }, { type: 'set_value', label: 'Set Value', color: '#22c55e' }, { type: 'transform', label: 'Transform', color: '#3b82f6' }, { type: 'loop', label: 'Loop', color: '#8b5cf6' }] as const).map((opt) => (
                                  <Button key={opt.type} size="small" onClick={() => {
                                    applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), children: [...getChildren(b), makeBlock(opt.type)], then_code: '' } })));
                                    setExpandedNodes((prev) => ({ ...prev, [`add_${block.id}`]: false }));
                                  }} sx={{ fontSize: 13.5, py: 0.25, color: opt.color, bgcolor: opt.color + '20', border: `1px solid ${opt.color}50` }}>{opt.label}</Button>
                                ))}
                              </Box>
                            </Box>
                          )}
                          {block.type === 'set_value' && (
                            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 1 }}>
                              <TextField size="small" label="Target Field" value={block.config?.target ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), target: e.target.value } })))} sx={sx} />
                              <TextField size="small" label="Value / Expression" value={block.config?.expression ?? (block.config?.source ? `input.${block.config.source}` : '')} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), expression: e.target.value, source: '' } })))} sx={sx} />
                            </Box>
                          )}
                          {block.type === 'transform' && (() => {
                            const targetVal = block.config?.target ?? '';
                            const exprVal = block.config?.expression ?? block.config?.code ?? '';
                            const outOpts = Array.from(new Set([
                              ...(config.output_fields || []).map((f: any) => f.name).filter(Boolean),
                              ...(config.output_mappings || []).map((m: any) => m.target).filter(Boolean),
                              ...(targetVal ? [targetVal] : []),
                            ]));
                            const inFields = (config.selected_fields?.length ? config.selected_fields : (config.parsed_fields || []).map((f: ParsedField) => f.name));
                            const srcOpts = [
                              ...(flowVariables || []).map((v: FlowVariable) => ({ value: `vars.${v.name}`, label: `vars.${v.name} (workflow)` })),
                              ...(globalVariables || []).map((v: FlowVariable) => ({ value: `global.${v.name}`, label: `global.${v.name} (global)` })),
                              ...inFields.map((fn: string) => ({ value: `input.${fn}`, label: `input.${fn} (input)` })),
                              ...(exprVal && !['vars.', 'global.', 'input.'].some(px => exprVal.startsWith(px)) ? [{ value: exprVal, label: exprVal }] : []),
                            ];
                            const setFields = (patch: Record<string, any>) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), ...patch, code: '' } })));
                            return (
                              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 1 }}>
                                <FormControl fullWidth size="small" sx={sx}>
                                  <InputLabel>Output Field</InputLabel>
                                  <Select label="Output Field" value={targetVal} onChange={(e) => setFields({ target: String(e.target.value) })} MenuProps={{ PaperProps: { sx: { bgcolor: '#1e1e36', color: '#f8fafc' } } }}>
                                    {outOpts.length === 0 && <MenuItem value="" disabled>No output fields defined</MenuItem>}
                                    {outOpts.map((o) => <MenuItem key={o} value={o} sx={{ fontFamily: 'monospace', fontSize: 13 }}>output.{o}</MenuItem>)}
                                  </Select>
                                </FormControl>
                                <FormControl fullWidth size="small" sx={sx}>
                                  <InputLabel>Input Field / Variable</InputLabel>
                                  <Select label="Input Field / Variable" value={exprVal} onChange={(e) => setFields({ expression: String(e.target.value) })} MenuProps={{ PaperProps: { sx: { bgcolor: '#1e1e36', color: '#f8fafc' } } }}>
                                    {srcOpts.length === 0 && <MenuItem value="" disabled>No inputs or variables</MenuItem>}
                                    {srcOpts.map((opt) => <MenuItem key={opt.value} value={opt.value} sx={{ fontFamily: 'monospace', fontSize: 13 }}>{opt.label}</MenuItem>)}
                                  </Select>
                                </FormControl>
                              </Box>
                            );
                          })()}
                          {block.type === 'loop' && (
                            <TextField fullWidth size="small" multiline minRows={2} label="Statement" value={block.config?.code ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), code: e.target.value } })))} sx={sx} />
                          )}
                        </Box>
                      );
                    };
                    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>{config.transformation_blocks.map((b: TransformBlock) => renderCard(b, 0))}</Box>;
                  })()}
                  </>
                )}
              </Box>
            ) : (
              <Box>
                <Typography sx={{ fontSize: 13.5, color: '#f8fafc', mb: 0.5, fontWeight: 500, textAlign: 'right' }}>Transformation Code (JavaScript)</Typography>
                <Box sx={{ display: 'flex', gap: 2 }}>
                  {/* Sidebar */}
                  <Box sx={{ width: 225, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a', overflow: 'hidden', alignSelf: 'flex-start' }}>
                    {/* JS Functions */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, jsFunctions: !prev.jsFunctions }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.jsFunctions ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Functions sx={{ fontSize: 14, color: '#8b5cf6' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>JS Functions</Typography>
                      </Box>
                      {expandedNodes.jsFunctions && (
                        <Box sx={{ maxHeight: 250, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { background: '#4a4a6a', borderRadius: 2 } }}>
                          {jsFunctionsConfig.categories.map((cat) => (
                            <Box key={cat.key}>
                              <Box onClick={() => setExpandedNodes(prev => ({ ...prev, [`fn_${cat.key}`]: !prev[`fn_${cat.key}`] }))}
                                sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.55, cursor: 'pointer', borderBottom: '1px solid #2a2a4a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                                <ChevronRight sx={{ fontSize: 13.5, color: cat.color, transform: expandedNodes[`fn_${cat.key}`] ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                                <Typography sx={{ fontSize: 11.5, color: cat.color, fontWeight: 600 }}>{cat.name}</Typography>
                                <Typography sx={{ fontSize: 13.5, color: '#94a3b8', ml: 'auto' }}>({cat.functions.length})</Typography>
                              </Box>
                              {expandedNodes[`fn_${cat.key}`] && (
                                <Box sx={{ bgcolor: '#1a1a2e' }}>
                                  {cat.functions.map((fn, idx) => (
                                    <Tooltip key={idx} title={<Box sx={{ whiteSpace: 'pre-line', p: 0.5 }}><Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#fff', mb: 0.5 }}>{fn.name}</Typography><Typography sx={{ fontSize: 13.5, color: '#f8fafc' }}>{fn.tip}</Typography></Box>} placement="left" arrow enterDelay={300}>
                                      <Box onDoubleClick={() => {
                                        const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                                        if (textarea) {
                                          const start = textarea.selectionStart;
                                          const end = textarea.selectionEnd;
                                          const text = config.transformation_code || '';
                                          setConfig({ ...config, transformation_code: text.substring(0, start) + fn.name + text.substring(end) });
                                        }
                                      }} sx={{ px: 1.5, py: 0.45, cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' } }}>
                                        <Typography sx={{ fontSize: 13.5, color: '#c4b5fd', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace", fontWeight: 500 }}>{fn.name}</Typography>
                                        <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>{fn.desc}</Typography>
                                      </Box>
                                    </Tooltip>
                                  ))}
                                </Box>
                              )}
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Input Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, inputFields: !prev.inputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.inputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Input sx={{ fontSize: 14, color: '#22c55e' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Input Fields</Typography>
                      </Box>
                      {expandedNodes.inputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(() => {
                            const activeInputFields = (config.selected_fields && config.selected_fields.length > 0)
                              ? config.selected_fields
                              : (config.parsed_fields || []).map((f: ParsedField) => f.name);
                            if (activeInputFields.length === 0) {
                              return <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No fields available</Typography>;
                            }
                            return activeInputFields.map((fieldName: string, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `input.${fieldName}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#4ade80', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>input.{fieldName}</Typography>
                            </Box>
                          ));
                          })()}
                        </Box>
                      )}
                    </Box>

                    {/* Output Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, outputFields: !prev.outputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.outputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Output sx={{ fontSize: 14, color: '#f59e0b' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Output Fields</Typography>
                      </Box>
                      {expandedNodes.outputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(config.output_mappings || []).length === 0 ? (
                            <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No output fields</Typography>
                          ) : config.output_mappings.map((mapping: any, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `output.${mapping.target}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#fbbf24', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>output.{mapping.target}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Variables */}
                    <Box sx={{ borderTop: '1px solid #3a3a5a' }}>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, variables: !prev.variables }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: expandedNodes.variables ? '1px solid #3a3a5a' : 'none', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.variables ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <DataObject sx={{ fontSize: 14, color: '#a855f7' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Workflow Variables</Typography>
                      </Box>
                      {expandedNodes.variables && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(flowVariables || []).length === 0 ? (
                            <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No variables defined</Typography>
                          ) : (flowVariables || []).map((v: FlowVariable, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `vars.${v.name}` + text.substring(end) });
                              }
                            }} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#d8b4fe', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>vars.{v.name}</Typography>
                              <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>{v.type}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}

                    {/* Global Variables */}
                    <Box sx={{ mt: 0.75, border: '1px solid #3a3a5a', borderRadius: 1, overflow: 'hidden' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, bgcolor: '#1e293b', borderBottom: '1px solid #3a3a5a' }}>
                        <Typography sx={{ fontSize: 13.5, color: '#38bdf8', fontWeight: 600 }}>Global Variables ({(globalVariables || []).length})</Typography>
                      </Box>
                      <Box sx={{ p: 0.5, bgcolor: '#161628' }}>
                        {(globalVariables || []).length === 0 ? (
                          <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No global variables defined</Typography>
                        ) : (globalVariables || []).map((v: FlowVariable, idx: number) => (
                          <Box
                            key={idx}
                            onClick={() => {
                              const ta = document.querySelector('textarea') as HTMLTextAreaElement | null;
                              const text = config.transformation_code || '';
                              const start = ta ? ta.selectionStart : text.length;
                              const end = ta ? ta.selectionEnd : text.length;
                              setConfig({ ...config, transformation_code: text.substring(0, start) + `global.${v.name}` + text.substring(end) });
                            }}
                            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5, borderRadius: 0.75, cursor: 'pointer', '&:hover': { bgcolor: '#252545' } }}
                          >
                            <Typography sx={{ fontSize: 13.5, color: '#38bdf8', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>global.{v.name}</Typography>
                            <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>{v.type || 'string'}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                    </Box>
                  </Box>

                  {/* Code Editor */}
                  <Box sx={{ flex: 1 }}>
                    <TextField fullWidth multiline rows={12} value={config.transformation_code}
                      onChange={(e) => setConfig({ ...config, transformation_code: e.target.value })}
                      placeholder={`// input - input object with all fields\n// output - output object to return\n\nconst result = {\n  fullName: input.firstName + ' ' + input.lastName,\n  isAdult: input.age >= 18,\n};\n\nreturn result;`}
                      inputProps={{ spellCheck: false }}
                      sx={{ ...inputSx, '& .MuiInputBase-root': { bgcolor: '#121224' }, '& .MuiInputBase-input': { fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace", fontSize: 14, lineHeight: 1.65, letterSpacing: '0.02em', color: '#f8fafc', WebkitFontSmoothing: 'antialiased', direction: 'ltr', textAlign: 'left' } }}
                    />
                  </Box>
                </Box>
              </Box>
            )}
          </Box>
        )}

        {/* OUTPUT FIELDS TAB */}
        {activeTab === 1 && (
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
              <Typography sx={{ fontSize: 13.5, color: '#f8fafc', fontWeight: 500 }}>Field Mappings (Input → Output)</Typography>
              <Button size="small" variant="outlined" onClick={() => {
                const selectedFields = config.selected_fields || [];
                if (selectedFields.length === 0) { setParseError('Please select fields in Input tab first'); return; }
                const newMappings = selectedFields.map((fieldName: string) => {
                  const parts = fieldName.split('.');
                  return { source: fieldName, target: parts[parts.length - 1] };
                });
                const newOutputFields = selectedFields.map((fieldName: string) => {
                  const field = config.parsed_fields.find((f: ParsedField) => f.name === fieldName);
                  const parts = fieldName.split('.');
                  return { name: parts[parts.length - 1], type: field?.type || 'string' };
                });
                setConfig({ ...config, output_mappings: newMappings, output_fields: newOutputFields });
              }} sx={{ fontSize: 13.5, color: '#22c55e', borderColor: '#22c55e', textTransform: 'none', py: 0.25 }}>
                🔄 Auto Map ({config.selected_fields?.length || 0} fields)
              </Button>
            </Box>
            
            {config.output_mappings.map((mapping: any, index: number) => (
              <Box key={index} sx={{ display: 'flex', gap: 1, mb: 1, alignItems: 'center' }}>
                <IconButton size="small" onClick={() => removeOutputMapping(index)} sx={{ color: '#ef4444' }}><Delete fontSize="small" /></IconButton>
                <FormControl size="small" sx={{ flex: 1 }}>
                  <Select value={mapping.source} onChange={(e) => updateOutputMapping(index, 'source', e.target.value)} displayEmpty sx={inputSx}
                    MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#f8fafc' } } } }}>
                    <MenuItem value="" disabled><em>Select source field</em></MenuItem>
                    {(config.selected_fields?.length ? config.parsed_fields.filter((f: ParsedField) => config.selected_fields.includes(f.name)) : config.parsed_fields).map((f: ParsedField) => <MenuItem key={f.name} value={f.name}>{f.name}</MenuItem>)}
                  </Select>
                </FormControl>
                <Typography sx={{ color: '#6366f1' }}>→</Typography>
                <TextField size="small" value={mapping.target} onChange={(e) => updateOutputMapping(index, 'target', e.target.value)} placeholder="Output field name" sx={{ ...inputSx, flex: 1 }} />
              </Box>
            ))}
            
            <Button variant="text" size="small" startIcon={<Add />} onClick={addOutputMapping} sx={{ color: '#8b5cf6', mb: 3 }}>Add Mapping</Button>
          </Box>
        )}

      </Box>

      {/* Footer - Compact */}
      <Box sx={{ display: 'flex', gap: 1, px: 2, py: 1, borderTop: '1px solid #3a3a5a', bgcolor: '#252540', flexShrink: 0 }}>
        <Button variant="contained" size="small" startIcon={<Save sx={{ fontSize: 14 }} />} onClick={handleSave}
          sx={{ px: 2, py: 0.5, fontSize: 13.5, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontWeight: 600, boxShadow: '0 2px 8px rgba(99, 102, 241, 0.3)', '&:hover': { background: 'linear-gradient(135deg, #5558e8, #7c4fe0)' } }}>
          Save
        </Button>
        <Button variant="outlined" size="small" onClick={onClose} sx={{ px: 2, py: 0.5, fontSize: 13.5, color: '#f1f5f9', borderColor: '#4a4a6a', '&:hover': { borderColor: '#6a6a8a', bgcolor: 'rgba(100, 100, 140, 0.1)' } }}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

