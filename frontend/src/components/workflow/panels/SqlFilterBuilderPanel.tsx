import React, { useRef, useState } from 'react';
import { Box, Button, Chip, CircularProgress, Tooltip, Typography, TextField } from '@mui/material';
import { CheckCircle, ChevronRight, DataObject, ErrorOutline, Functions, PlayArrow } from '@mui/icons-material';
import { connectorsApi } from '../../../lib/connectors';

interface ColumnItem { name: string; type: string; sample?: string; }
interface Props {
  connectorId: string;
  tableName: string;
  sqlQuery: string;
  sqlFilter: string;
  columns: ColumnItem[];
  onChangeFilter: (val: string) => void;
}

const SQL_FUNCS = [
  { token: 'LOWER()', desc: 'Convert text to lowercase', insert: 'LOWER()' },
  { token: 'UPPER()', desc: 'Convert text to uppercase', insert: 'UPPER()' },
  { token: 'TRIM()', desc: 'Strip leading/trailing spaces', insert: 'TRIM()' },
  { token: 'COALESCE()', desc: 'Return first non-null value', insert: 'COALESCE(, )' },
  { token: 'CAST(... AS ...)', desc: 'Cast column type', insert: 'CAST( AS TEXT)' },
  { token: 'NOW()', desc: 'Current database timestamp', insert: 'NOW()' },
  { token: 'CURRENT_DATE', desc: 'Current database date', insert: 'CURRENT_DATE' },
  { token: 'DATE_TRUNC()', desc: 'Truncate timestamp to unit', insert: "DATE_TRUNC('day', )" },
];

const SQL_OPS = [
  { token: '=', desc: 'Equals', insert: " = ''" },
  { token: '!=', desc: 'Not equals', insert: " != ''" },
  { token: '>', desc: 'Greater than', insert: ' > ' },
  { token: '>=', desc: 'Greater than or equal', insert: ' >= ' },
  { token: '<', desc: 'Less than', insert: ' < ' },
  { token: '<=', desc: 'Less than or equal', insert: ' <= ' },
  { token: 'AND', desc: 'Both conditions must match', insert: ' AND ' },
  { token: 'OR', desc: 'Either condition can match', insert: ' OR ' },
  { token: 'IN (...)', desc: 'Match any value in list', insert: " IN ('', '')" },
  { token: 'LIKE', desc: 'Pattern match (% wildcard)', insert: " LIKE '%%'" },
  { token: 'ILIKE', desc: 'Case-insensitive pattern match', insert: " ILIKE '%%'" },
  { token: 'BETWEEN', desc: 'Range inclusive', insert: ' BETWEEN  AND ' },
  { token: 'IS NOT NULL', desc: 'Column has a value', insert: ' IS NOT NULL' },
  { token: 'IS NULL', desc: 'Column is empty / null', insert: ' IS NULL' },
];

export const SqlFilterBuilderPanel: React.FC<Props> = ({
  connectorId, tableName, sqlQuery, sqlFilter, columns, onChangeFilter,
}) => {
  const [exp, setExp] = useState<Record<string, boolean>>({ cols: true, funcs: true, ops: true });
  const [validating, setValidating] = useState(false);
  const [valResult, setValResult] = useState<{ valid: boolean; text: string } | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  const insertAtCursor = (snippet: string) => {
    const ta = taRef.current;
    const text = sqlFilter || '';
    const start = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : text.length;
    const end = ta && typeof ta.selectionEnd === 'number' ? ta.selectionEnd : text.length;
    onChangeFilter(text.slice(0, start) + snippet + text.slice(end));
    setValResult(null);
    requestAnimationFrame(() => {
      if (taRef.current) {
        taRef.current.focus();
        taRef.current.setSelectionRange(start + snippet.length, start + snippet.length);
      }
    });
  };
  const handleValidate = async () => {
    setValidating(true);
    setValResult(null);
    try {
      const data = await connectorsApi.validateSql({ connector_id: connectorId, table_name: tableName, sql_query: sqlQuery, sql_filter: sqlFilter });
      if (data?.valid) setValResult({ valid: true, text: data.message || 'Valid SQL syntax.' });
      else setValResult({ valid: false, text: data?.error || 'Invalid SQL syntax.' });
    } catch (e: any) {
      setValResult({ valid: false, text: e?.message || 'Could not reach validation service.' });
    } finally {
      setValidating(false);
    }
  };

  const secHdr = (key: string, icon: React.ReactNode, label: string) => (
    <Box onClick={() => setExp((p) => ({ ...p, [key]: !p[key] }))} sx={{ display: 'flex', alignItems: 'center', gap: 0.6, px: 1.25, py: 0.85, cursor: 'pointer', bgcolor: '#20203a', borderBottom: '1px solid #303052', '&:hover': { bgcolor: '#262646' } }}>
      <ChevronRight sx={{ fontSize: 15, color: '#94a3b8', transform: exp[key] ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
      {icon}
      <Typography sx={{ fontSize: 12.5, color: '#e2e8f0', fontWeight: 600 }}>{label}</Typography>
    </Box>
  );

  const previewQuery = sqlQuery
    ? sqlQuery
    : tableName
      ? `SELECT * FROM ${tableName}${sqlFilter.trim() ? ` WHERE ${sqlFilter.trim()}` : ''}`
      : 'Select a table in Basic tab first';

  return (
    <Box sx={{ display: 'flex', gap: 2, minHeight: 330 }}>
      <Box sx={{ width: 235, flexShrink: 0, bgcolor: '#17172b', borderRadius: 2, border: '1px solid #303052', overflow: 'hidden', alignSelf: 'stretch' }}>
        {secHdr('cols', <DataObject sx={{ fontSize: 15, color: '#38bdf8' }} />, `Table Columns (${columns.length})`)}
        {exp.cols && (
          <Box sx={{ maxHeight: 130, overflowY: 'auto', p: 0.5 }}>
            {columns.length === 0 ? (
              <Typography sx={{ fontSize: 11.5, color: '#64748b', p: 1 }}>Select a table in Basic tab to load columns</Typography>
            ) : columns.map((c) => (
              <Box key={c.name} onClick={() => insertAtCursor(c.name)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5, borderRadius: 1, cursor: 'pointer', '&:hover': { bgcolor: '#2a2a4a' } }}>
                <Typography sx={{ fontSize: 12.5, color: '#38bdf8', fontFamily: 'monospace', fontWeight: 600 }}>{c.name}</Typography>
                <Typography sx={{ fontSize: 10.5, color: '#64748b' }}>{c.type}</Typography>
              </Box>
            ))}
          </Box>
        )}
        {secHdr('funcs', <Functions sx={{ fontSize: 15, color: '#a78bfa' }} />, 'SQL Functions')}
        {exp.funcs && (
          <Box sx={{ maxHeight: 120, overflowY: 'auto' }}>
            {SQL_FUNCS.map((fn) => (
              <Tooltip key={fn.token} title={fn.desc} placement="left" arrow>
                <Box onClick={() => insertAtCursor(fn.insert)} sx={{ px: 1.5, py: 0.5, cursor: 'pointer', borderBottom: '1px solid #22223b', '&:hover': { bgcolor: '#2a2a4a' } }}>
                  <Typography sx={{ fontSize: 12, color: '#c4b5fd', fontFamily: 'monospace', fontWeight: 600 }}>{fn.token}</Typography>
                </Box>
              </Tooltip>
            ))}
          </Box>
        )}
        {secHdr('ops', <DataObject sx={{ fontSize: 15, color: '#34d399' }} />, 'SQL Operators')}
        {exp.ops && (
          <Box sx={{ maxHeight: 130, overflowY: 'auto' }}>
            {SQL_OPS.map((op) => (
              <Tooltip key={op.token} title={op.desc} placement="left" arrow>
                <Box onClick={() => insertAtCursor(op.insert)} sx={{ px: 1.5, py: 0.45, cursor: 'pointer', borderBottom: '1px solid #22223b', '&:hover': { bgcolor: '#2a2a4a' } }}>
                  <Typography sx={{ fontSize: 12, color: '#6ee7b7', fontFamily: 'monospace', fontWeight: 600 }}>{op.token}</Typography>
                </Box>
              </Tooltip>
            ))}
          </Box>
        )}
      </Box>
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#cbd5e1' }}>SQL WHERE Filter Condition</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            {sqlFilter && (
              <Button size="small" onClick={() => { onChangeFilter(''); setValResult(null); }} sx={{ color: '#94a3b8', fontSize: 12, textTransform: 'none', minWidth: 0 }}>
                Clear
              </Button>
            )}
            <Button
              size="small"
              variant="contained"
              disabled={validating || !connectorId}
              startIcon={validating ? <CircularProgress size={13} color="inherit" /> : <PlayArrow sx={{ fontSize: 15 }} />}
              onClick={handleValidate}
              sx={{ bgcolor: '#10b981', '&:hover': { bgcolor: '#059669' }, textTransform: 'none', fontWeight: 700, fontSize: 12, px: 1.75 }}
            >
              {validating ? 'Validating...' : 'Validate SQL'}
            </Button>
          </Box>
        </Box>

        <TextField
          fullWidth
          multiline
          rows={7}
          inputRef={taRef}
          value={sqlFilter}
          onChange={(e) => { onChangeFilter(e.target.value); setValResult(null); }}
          inputProps={{ spellCheck: false }}
          sx={{
            '& .MuiInputBase-root': { bgcolor: '#111120', color: '#f8fafc', borderRadius: 2 },
            '& fieldset': { borderColor: '#353558' },
            '& .MuiInputBase-root:hover fieldset': { borderColor: '#6366f1' },
            '& .MuiInputBase-root.Mui-focused fieldset': { borderColor: '#818cf8' },
            '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 13.5, lineHeight: 1.6 },
          }}
        />

        {valResult && (
          <Box sx={{ px: 1.5, py: 1, borderRadius: 1.75, bgcolor: valResult.valid ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)', border: `1px solid ${valResult.valid ? '#10b981' : '#ef4444'}`, display: 'flex', alignItems: 'center', gap: 1 }}>
            {valResult.valid ? <CheckCircle sx={{ fontSize: 17, color: '#34d399' }} /> : <ErrorOutline sx={{ fontSize: 17, color: '#f87171' }} />}
            <Typography sx={{ fontSize: 12.5, color: valResult.valid ? '#6ee7b7' : '#fca5a5', fontWeight: 600 }}>{valResult.text}</Typography>
          </Box>
        )}

        <Box sx={{ p: 1.5, borderRadius: 1.75, bgcolor: '#141428', border: '1px solid #2e2e4c' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 }}>Compiled Query Preview</Typography>
            <Chip size="small" label={sqlQuery ? 'CUSTOM SQL' : 'SELECT + WHERE'} sx={{ height: 18, fontSize: 10, bgcolor: '#1e1e36', color: '#a5b4fc', fontWeight: 700 }} />
          </Box>
          <Typography sx={{ fontSize: 12.5, color: '#38bdf8', fontFamily: 'monospace', wordBreak: 'break-word' }}>{previewQuery}</Typography>
        </Box>
      </Box>
    </Box>
  );
};
