import React from 'react';
import { Language as LanguageIcon } from '@mui/icons-material';
import type { LinkedNodeSide } from './types';

export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  config: Record<string, any>;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  [key: string]: any;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
}

export const FirecrawlLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M12.5 2.2C12.5 2.2 17.8 6.4 17.8 12.1C17.8 15.6 15.3 18.4 12 18.4C8.7 18.4 6.2 15.6 6.2 12.1C6.2 10.2 7.1 8.3 8.1 7.1C8.1 7.1 8.2 9.2 9.6 9.6C9.1 7.1 10.6 4.1 12.5 2.2Z" fill="#FB923C" stroke="#FFF7ED" strokeWidth="1.3" strokeLinejoin="round"/>
    <path d="M12.1 10.4C12.1 10.4 14.3 12.2 14.3 14.4C14.3 15.8 13.2 16.9 11.9 16.9C10.6 16.9 9.6 15.8 9.6 14.4C9.6 13.4 10.3 12.2 12.1 10.4Z" fill="#FEF08A"/>
    <path d="M4.2 13.5H6.3M17.7 13.5H19.8M5.2 17.5L7.1 16.3M18.8 17.5L16.9 16.3M7.5 20.6L9.1 18.4M16.5 20.6L14.9 18.4" stroke="#FDBA74" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

export const ChromeExtLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M13 3a2 2 0 0 1 2 2v1h3a2 2 0 0 1 2 2v3h-1a2 2 0 0 0 0 4h1v3a2 2 0 0 1-2 2h-3v-1a2 2 0 0 0-4 0v1H8a2 2 0 0 1-2-2v-3h1a2 2 0 0 0 0-4H6V8a2 2 0 0 1 2-2h3V5a2 2 0 0 1 2-2Z" fill="#38BDF8" fillOpacity="0.25" stroke="#BAE6FD" strokeWidth="1.5" strokeLinejoin="round"/>
    <circle cx="13" cy="12" r="2.2" fill="#E0F2FE"/>
  </svg>
);

export const WebAgentLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <rect x="4" y="6" width="16" height="12" rx="3.5" fill="#34D399" fillOpacity="0.25" stroke="#A7F3D0" strokeWidth="1.5"/>
    <path d="M12 3v3M9 12h.01M15 12h.01" stroke="#ECFDF5" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M9.5 15c.8.7 4.2.7 5 0" stroke="#6EE7B7" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);

export const SearchApiLogo = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <circle cx="10.5" cy="10.5" r="5.8" fill="#818CF8" fillOpacity="0.28" stroke="#E0E7FF" strokeWidth="1.6"/>
    <path d="M15 15l4.8 4.8" stroke="#C7D2FE" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M10.5 7.8v5.4M7.8 10.5h5.4" stroke="#FDE047" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);

export const renderComponentIcon = (comp: any, size = 18) => {
  const id = String(comp?.type || comp?.component_type || '').toLowerCase();
  const ic = String(comp?.icon || '').trim().toLowerCase();
  if (id === 'firecrawl') return <FirecrawlLogo size={size} />;
  if (id === 'chrome-ext' || ic === 'extension') return <ChromeExtLogo size={size} />;
  if (id === 'web-agent' || ic === 'bot') return <WebAgentLogo size={size} />;
  if (id === 'searchapi' || ic === 'search') return <SearchApiLogo size={size} />;
  if (ic === 'globe') return <LanguageIcon sx={{ fontSize: size, color: '#cbd5e1' }} />;
  return comp?.icon || '??';
};

export const VECTOR_NODE_TYPES = new Set(['file-source', 'file-target', 'rdb-source', 'rdb-target', 'data-transform', 'vector-source', 'document-embedder', 'vectorvault-projector', 'vector-target', 'vectorvault-trainer', 'vectorvault-model-target', 'firecrawl', 'searchapi']);

/**
 * The Vector Source feeding `nodeId` (side `input`, follows edges backwards) or the Vector Target it feeds
 * (side `output`, follows edges forwards). Stops at another projector, which changes the model space.
 */
export function findLinkedVectorNode(nodeId: string, nodes: WorkflowNode[], edges: WorkflowEdge[], side: LinkedNodeSide): WorkflowNode | null {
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

export const VARIABLE_TYPES = [
  { value: 'string', label: 'String (Text)' },
  { value: 'int', label: 'Int (Integer)' },
  { value: 'float', label: 'Float (Decimal)' },
  { value: 'boolean', label: 'Boolean (Yes/No)' },
  { value: 'date', label: 'Date (Date)' },
  { value: 'json', label: 'JSON (Object)' },
  { value: 'array', label: 'Array (Array)' },
];

export interface Template {
  id: number;
  state_type: string;
  template_type: string;
  name?: string;
  name_he?: string;
  display_name?: string;
  description?: string;
  config: any;
}

export interface FlowData {
  id: number;
  flow_name: string;
  description?: string;
  is_main: boolean;
  states: any;
  edges: any;
  variables?: any;
}



export const CANONICAL_TYPE_BADGES: Record<string, { label: string; color: string; bg: string }> = {
  STR: { label: 'STR', color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
  INT: { label: 'INT', color: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
  DEC: { label: 'DEC', color: '#c084fc', bg: 'rgba(192,132,252,0.14)' },
  FLT: { label: 'FLT', color: '#e879f9', bg: 'rgba(232,121,249,0.14)' },
  BOOL: { label: 'BOOL', color: '#fbbf24', bg: 'rgba(251,191,36,0.14)' },
  DATE: { label: 'DATE', color: '#34d399', bg: 'rgba(52,211,153,0.14)' },
  TS: { label: 'TS', color: '#2dd4bf', bg: 'rgba(45,212,191,0.14)' },
  UUID: { label: 'UUID', color: '#818cf8', bg: 'rgba(129,140,248,0.14)' },
  ARR: { label: 'ARR', color: '#fb923c', bg: 'rgba(251,146,60,0.14)' },
  OBJ: { label: 'OBJ', color: '#f472b6', bg: 'rgba(244,114,182,0.14)' },
  BIN: { label: 'BIN', color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
  VEC: { label: 'VEC', color: '#4ade80', bg: 'rgba(74,222,128,0.14)' },
};

export function normalizeShortType(raw?: string | null): string | null {
  if (!raw) return null;
  const t = String(raw).trim().toUpperCase();
  if (CANONICAL_TYPE_BADGES[t]) return t;
  if (t.includes('VECTOR')) return 'VEC';
  if (t.includes('JSON') || t.includes('OBJECT') || t.includes('STRUCT') || t.includes('DICT')) return 'OBJ';
  if (t.includes('ARR') || t.includes('LIST') || t.endsWith('[]')) return 'ARR';
  if (t.includes('UUID') || t.includes('UNIQUEIDENTIFIER')) return 'UUID';
  if (t.includes('BOOL') || t === 'BIT') return 'BOOL';
  if (t.includes('INT') || t.includes('SERIAL')) return 'INT';
  if (t.includes('DEC') || t.includes('NUM') || t.includes('MONEY')) return 'DEC';
  if (t.includes('FLOAT') || t.includes('DOUBLE') || t.includes('REAL')) return 'FLT';
  if (t.includes('TIME') || t === 'TS') return 'TS';
  if (t === 'DATE') return 'DATE';
  if (t.includes('BYTE') || t.includes('BIN') || t.includes('BLOB')) return 'BIN';
  if (t.includes('CHAR') || t.includes('TEXT') || t.includes('STR') || t.includes('CLOB')) return 'STR';
  return null;
}

export function extractNodeFieldTypes(nd: any): Record<string, string> {
  const map: Record<string, string> = {};
  if (!nd?.config) return map;
  const c = nd.config;
  const isRdbTarget = nd.type === 'rdb-target';
  const register = (name?: any, rawType?: any, keepNative = false) => {
    const k = String(name || '').trim();
    if (!k || map[k]) return;
    if (keepNative && rawType) {
      const nat = String(rawType).trim().toUpperCase().replace(/^CHARACTER VARYING.*/, 'VARCHAR').replace(/^DOUBLE PRECISION.*/, 'DOUBLE').replace(/^TIMESTAMP WITH TIME ZONE.*/, 'TIMESTAMPTZ');
      if (nat) { map[k] = nat; return; }
    }
    const shortT = normalizeShortType(rawType);
    if (shortT) map[k] = shortT;
  };
  const targetCols = (c.table_mode === 'create' ? c.create_columns : (c.table_columns || c.columns)) || c.table_columns || c.create_columns || [];
  targetCols.forEach((f: any) => typeof f === 'object' && register(f?.name || f?.column_name, f?.type || f?.data_type, isRdbTarget));
  if (!isRdbTarget) {
    (c.schema?.fields || []).forEach((f: any) => register(f?.name, f?.short_label || f?.type));
    (c.parsed_fields || []).forEach((f: any) => typeof f === 'object' && register(f?.name || f?.field, f?.type || f?.data_type));
    (c.output_fields || []).forEach((f: any) => typeof f === 'object' && register(f?.name || f?.field, f?.type || f?.data_type));
    (c.output_mappings || []).forEach((m: any) => typeof m === 'object' && register(m?.target || m?.output, m?.type || m?.cast_type));
  }
  return map;
}

export const FieldTypeChip = ({ rawType }: { rawType?: string | null }) => {
  const shortT = normalizeShortType(rawType);
  if (!shortT) return null;
  const spec = CANONICAL_TYPE_BADGES[shortT];
  const rawUpper = String(rawType || '').trim().toUpperCase();
  const displayLabel = rawUpper && rawUpper.length <= 12 && !['STRING', 'INT64', 'DECIMAL', 'FLOAT64', 'BOOLEAN', 'TIMESTAMP', 'ARRAY', 'OBJECT', 'BINARY', 'VECTOR'].includes(rawUpper)
    ? rawUpper
    : spec.label;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', padding: '1px 5px', borderRadius: 4,
      fontSize: 9.5, fontWeight: 700, fontFamily: 'monospace', letterSpacing: 0.3,
      color: spec.color, backgroundColor: spec.bg, border: `1px solid ${spec.color}44`,
      lineHeight: 1.35, flexShrink: 0,
    }}>
      {displayLabel}
    </span>
  );
};
