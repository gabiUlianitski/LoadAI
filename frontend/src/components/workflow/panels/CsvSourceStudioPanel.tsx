import React, { useState } from 'react';
import {
  Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, MenuItem, Select, Switch, TextField, Typography,
} from '@mui/material';
import { Refresh, TableChart, WarningAmber, Tune } from '@mui/icons-material';

interface ParsedField { name: string; type: string; sample?: string; }

interface CsvSourceStudioPanelProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  connectorConfig: Record<string, any>;
  sampleRows: Record<string, any>[];
  csvStats: { total_parsed?: number; skipped_rows?: number; ragged_rows?: number; warnings?: string[] } | null;
  detectingFields: boolean;
  statusMsg: { text: string; error?: boolean } | null;
  onPreviewCsv: () => void;
}

export const CsvSourceStudioPanel: React.FC<CsvSourceStudioPanelProps> = ({
  config, setConfig, connectorConfig, sampleRows, csvStats, detectingFields, statusMsg, onPreviewCsv,
}) => {
  const [fieldFilter, setFieldFilter] = useState('');
  const [subView, setSubView] = useState<'fields' | 'preview'>('fields');

  const overrideOn = true;
  const parsedFields: ParsedField[] = Array.isArray(config._parsed_fields) ? config._parsed_fields : [];
  const selectedFields: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : [];
  const visibleFields = parsedFields.filter((f) => f.name.toLowerCase().includes(fieldFilter.toLowerCase()));

  const effHasHeader = overrideOn && config.csv_has_header !== undefined
    ? Boolean(config.csv_has_header)
    : String(connectorConfig?.has_header ?? 'true').toLowerCase() !== 'false';
  const effDelim = overrideOn && config.csv_delimiter !== undefined
    ? String(config.csv_delimiter)
    : String(connectorConfig?.delimiter ?? ',');
  const effEncoding = overrideOn && config.csv_encoding
    ? String(config.csv_encoding)
    : String(connectorConfig?.encoding ?? 'utf-8-sig');
  const effQuote = overrideOn && config.csv_quotechar !== undefined
    ? String(config.csv_quotechar)
    : String(connectorConfig?.quotechar ?? '"');
  const effEscape = overrideOn && config.csv_escapechar !== undefined
    ? String(config.csv_escapechar)
    : String(connectorConfig?.escapechar ?? '');
  const effBadMode = overrideOn && config.csv_bad_line_mode
    ? String(config.csv_bad_line_mode)
    : String(connectorConfig?.bad_line_mode ?? 'lenient');
  const effDecimal = overrideOn && config.csv_decimal_separator
    ? String(config.csv_decimal_separator)
    : String(connectorConfig?.decimal_separator ?? '.');

  const handleToggleOverride = (checked: boolean) => {
    if (checked) {
      setConfig((prev) => ({
        ...prev,
        csv_override_connector: true,
        csv_has_header: prev.csv_has_header !== undefined ? prev.csv_has_header : effHasHeader,
        csv_delimiter: prev.csv_delimiter !== undefined ? prev.csv_delimiter : effDelim,
        csv_encoding: prev.csv_encoding || effEncoding,
        csv_quotechar: prev.csv_quotechar !== undefined ? prev.csv_quotechar : effQuote,
        csv_escapechar: prev.csv_escapechar !== undefined ? prev.csv_escapechar : effEscape,
        csv_skip_rows: prev.csv_skip_rows ?? Number(connectorConfig?.skip_rows ?? 0),
        csv_skip_empty_lines: prev.csv_skip_empty_lines !== undefined ? prev.csv_skip_empty_lines : (connectorConfig?.skip_empty_lines ?? true),
        csv_trim_whitespace: prev.csv_trim_whitespace !== undefined ? prev.csv_trim_whitespace : (connectorConfig?.trim_whitespace ?? false),
        csv_comment_char: prev.csv_comment_char ?? String(connectorConfig?.comment_char ?? ''),
        csv_bad_line_mode: prev.csv_bad_line_mode || effBadMode,
        csv_decimal_separator: prev.csv_decimal_separator || effDecimal,
        csv_null_tokens: prev.csv_null_tokens ?? String(connectorConfig?.null_tokens ?? 'NULL, null, NA, N/A'),
      }));
    } else {
      setConfig((prev) => ({ ...prev, csv_override_connector: false }));
    }
  };

  const toggleField = (name: string) => {
    const base = selectedFields.length > 0 ? selectedFields : parsedFields.map((f) => f.name);
    const next = base.includes(name) ? base.filter((x) => x !== name) : [...base, name];
    setConfig((prev) => ({ ...prev, selected_fields: next }));
  };

  const knownDelims = [',', ';', '\t', '|', ' '];
  const isCustomDelim = !knownDelims.includes(effDelim);
  const selectSx = {
    height: 36, bgcolor: '#090b14', color: '#f8fafc', '& .MuiSelect-select': { color: '#f8fafc' }, fontSize: 13, borderRadius: 1.5,
    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#35385c' },
    '& .MuiSvgIcon-root': { color: '#cbd5e1' },
  };
  const inputSx = {
    '& .MuiOutlinedInput-root': {
      height: 36, bgcolor: '#090b14', color: '#f8fafc', '& .MuiSelect-select': { color: '#f8fafc' }, fontSize: 13, fontFamily: 'monospace', borderRadius: 1.5,
      '& fieldset': { borderColor: '#35385c' },
    },
  };
  const multiChipSx = {
    '& .MuiOutlinedInput-root': {
      minHeight: 36, py: 0.25, px: 0.75, bgcolor: '#090b14', color: '#f8fafc', fontSize: 12.5, borderRadius: 1.5,
      '& fieldset': { borderColor: '#35385c' },
    },
    '& .MuiAutocomplete-tag': { margin: '2px' },
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ p: 2, bgcolor: '#16192b', borderRadius: 2.5, border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Tune sx={{ fontSize: 18, color: '#34d399' }} />
          <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            CSV / Delimited Parsing & Schema Rules
          </Typography>
        </Box>

        {/* Group 1: Structure & Encoding */}
        <Box sx={{ p: 1.5, bgcolor: '#111424', borderRadius: 2, border: '1px solid #262a48', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#818cf8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            1. Structure & Encoding
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: isCustomDelim ? '1.3fr 1fr 0.7fr 1.2fr' : '1.3fr 1fr 1.2fr', gap: 1.5 }}>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Header Row</Typography>
              <Select fullWidth size="small" value={effHasHeader ? 'yes' : 'no'} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_has_header: e.target.value === 'yes' })} sx={selectSx}>
                <MenuItem value="yes">Yes (First row = column names)</MenuItem>
                <MenuItem value="no">No (Headerless / col_1, col_2...)</MenuItem>
              </Select>
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Field Delimiter</Typography>
              <Select fullWidth size="small" value={isCustomDelim ? '__custom__' : effDelim} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_delimiter: e.target.value === '__custom__' ? '~' : e.target.value })} sx={selectSx}>
                <MenuItem value=",">Comma ( , )</MenuItem>
                <MenuItem value=";">Semicolon ( ; )</MenuItem>
                <MenuItem value={'\t'}>Tab ( \t )</MenuItem>
                <MenuItem value="|">Pipe ( | )</MenuItem>
                <MenuItem value=" ">Space ( &nbsp; )</MenuItem>
                <MenuItem value="__custom__">Custom...</MenuItem>
              </Select>
            </Box>
            {isCustomDelim && (
              <Box>
                <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Custom</Typography>
                <TextField fullWidth size="small" inputProps={{ maxLength: 2 }} value={effDelim} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_delimiter: e.target.value || ',' })} sx={inputSx} />
              </Box>
            )}
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Character Encoding</Typography>
              <Select fullWidth size="small" value={effEncoding} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_encoding: e.target.value })} sx={selectSx}>
                <MenuItem value="utf-8-sig">UTF-8 (Auto-strip BOM)</MenuItem>
                <MenuItem value="utf-8">UTF-8 (Strict)</MenuItem>
                <MenuItem value="cp1255">Windows-1255 (Hebrew)</MenuItem>
                <MenuItem value="cp1252">Windows-1252 (Western)</MenuItem>
                <MenuItem value="latin-1">ISO-8859-1 (Latin-1)</MenuItem>
                <MenuItem value="utf-16">UTF-16 (LE/BE)</MenuItem>
                <MenuItem value="ascii">ASCII</MenuItem>
              </Select>
            </Box>
          </Box>
        </Box>
        {/* Group 2: Quoting & Row Filtering */}
        <Box sx={{ p: 1.5, bgcolor: '#111424', borderRadius: 2, border: '1px solid #262a48', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            2. Quoting & Row Filtering
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.9fr 1.4fr', gap: 1.5, alignItems: 'start' }}>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Quote Character</Typography>
              <Select fullWidth size="small" value={effQuote || 'none'} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_quotechar: e.target.value === 'none' ? '' : e.target.value })} sx={selectSx}>
                <MenuItem value={'"'}>Double Quote ( " )</MenuItem>
                <MenuItem value={"'"}>Single Quote ( ' )</MenuItem>
                <MenuItem value="none">None (Disabled)</MenuItem>
              </Select>
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Escape Mode</Typography>
              <Select fullWidth size="small" value={effEscape || 'double'} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_escapechar: e.target.value === 'double' ? '' : e.target.value })} sx={selectSx}>
                <MenuItem value="double">Doubled Quote ( "" )</MenuItem>
                <MenuItem value="\">Backslash ( \ )</MenuItem>
              </Select>
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Skip Leading Lines</Typography>
              <TextField
                fullWidth size="small"
                inputProps={{ inputMode: 'numeric' }}
                value={Number(config.csv_skip_rows ?? 0).toLocaleString('en-US')}
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^\d]/g, '');
                  setConfig({ ...config, csv_override_connector: true, csv_skip_rows: digits ? Math.max(0, parseInt(digits, 10)) : 0 });
                }}
                sx={inputSx}
              />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Comment Prefix</Typography>
              <Autocomplete
                multiple freeSolo size="small" disableCloseOnSelect limitTags={2}
                options={['#', '//', '--', ';', 'REM']}
                value={Array.isArray(config.csv_comment_char) ? config.csv_comment_char : String(config.csv_comment_char ?? '').split(',').map((s) => s.trim()).filter(Boolean)}
                onChange={(_, newVal) => setConfig({ ...config, csv_override_connector: true, csv_comment_char: Array.from(new Set(newVal.map((v) => String(v).trim()).filter(Boolean))).join(', ') })}
                renderOption={(props, option, { selected }) => (
                  <li {...props} key={option} style={{ paddingTop: 2, paddingBottom: 2 }}>
                    <Checkbox size="small" checked={selected} sx={{ p: 0.4, mr: 0.75, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
                    <span style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{option}</span>
                  </li>
                )}
                renderTags={(value, getTagProps) => value.map((option, index) => (
                  <Chip {...getTagProps({ index })} key={option} size="small" label={option} sx={{ height: 20, fontSize: 11, fontFamily: 'monospace', bgcolor: '#1e223d', color: '#e2e8f0', '& .MuiChip-deleteIcon': { color: '#94a3b8', fontSize: 13 } }} />
                ))}
                renderInput={(params) => <TextField {...params} placeholder="#, // ..." sx={multiChipSx} />}
              />
            </Box>
          </Box>
        </Box>
        {/* Group 3: Data Cleanup & Error Handling */}
        <Box sx={{ p: 1.5, bgcolor: '#111424', borderRadius: 2, border: '1px solid #262a48', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#34d399', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            3. Data Cleanup & Error Handling
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.6fr', gap: 1.5, alignItems: 'start' }}>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Malformed / Dirty Row Mode</Typography>
              <Select fullWidth size="small" value={effBadMode} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_bad_line_mode: e.target.value })} sx={selectSx}>
                <MenuItem value="lenient">Pad / Truncate (Lenient)</MenuItem>
                <MenuItem value="skip">Skip Malformed Rows</MenuItem>
                <MenuItem value="strict">Fail on Error (Strict)</MenuItem>
              </Select>
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Decimal Separator</Typography>
              <Select fullWidth size="small" value={effDecimal} onChange={(e) => setConfig({ ...config, csv_override_connector: true, csv_decimal_separator: e.target.value })} sx={selectSx}>
                <MenuItem value=".">Dot ( 1234.56 )</MenuItem>
                <MenuItem value=",">Comma / EU ( 1234,56 )</MenuItem>
              </Select>
            </Box>
            <Box>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', mb: 0.5 }}>Null Tokens (select or type + Enter)</Typography>
              <Autocomplete
                multiple freeSolo size="small" disableCloseOnSelect limitTags={3}
                options={['NULL', 'null', 'NA', 'N/A', '#N/A', 'NaN', 'None', 'nil', '-']}
                value={Array.isArray(config.csv_null_tokens) ? config.csv_null_tokens : String(config.csv_null_tokens ?? 'NULL, null, NA, N/A').split(',').map((s) => s.trim()).filter(Boolean)}
                onChange={(_, newVal) => setConfig({ ...config, csv_override_connector: true, csv_null_tokens: Array.from(new Set(newVal.map((v) => String(v).trim()).filter(Boolean))).join(', ') })}
                renderOption={(props, option, { selected }) => (
                  <li {...props} key={option} style={{ paddingTop: 2, paddingBottom: 2 }}>
                    <Checkbox size="small" checked={selected} sx={{ p: 0.4, mr: 0.75, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
                    <span style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{option}</span>
                  </li>
                )}
                renderTags={(value, getTagProps) => value.map((option, index) => (
                  <Chip {...getTagProps({ index })} key={option} size="small" label={option} sx={{ height: 20, fontSize: 11, fontFamily: 'monospace', bgcolor: '#1e223d', color: '#e2e8f0', '& .MuiChip-deleteIcon': { color: '#94a3b8', fontSize: 13 } }} />
                ))}
                renderInput={(params) => <TextField {...params} placeholder="NULL, NA..." sx={multiChipSx} />}
              />
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', pt: 0.5, borderTop: '1px solid #1e223d' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer' }} onClick={() => setConfig({ ...config, csv_override_connector: true, csv_skip_empty_lines: !(config.csv_skip_empty_lines ?? true) })}>
              <Checkbox size="small" checked={Boolean(config.csv_skip_empty_lines ?? true)} sx={{ p: 0.25, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
              <Typography sx={{ fontSize: 12.5, color: '#e2e8f0', fontWeight: 500 }}>Skip empty / blank lines</Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer' }} onClick={() => setConfig({ ...config, csv_override_connector: true, csv_trim_whitespace: !config.csv_trim_whitespace })}>
              <Checkbox size="small" checked={Boolean(config.csv_trim_whitespace)} sx={{ p: 0.25, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
              <Typography sx={{ fontSize: 12.5, color: '#e2e8f0', fontWeight: 500 }}>Trim leading & trailing whitespace</Typography>
            </Box>
          </Box>
        </Box>
      </Box>
      <Box sx={{ p: 2, bgcolor: '#16192b', borderRadius: 2.5, border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <TableChart sx={{ fontSize: 18, color: '#60a5fa' }} />
            <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>
              Output Fields ({selectedFields.length || parsedFields.length} selected)
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ display: 'flex', bgcolor: '#090b14', p: 0.3, borderRadius: 1.5, border: '1px solid #313558' }}>
              {(['fields', 'preview'] as const).map((v) => (
                <Box key={v} onClick={() => setSubView(v)} sx={{ px: 1.15, py: 0.35, borderRadius: 1.1, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: subView === v ? '#4f46e5' : 'transparent', color: subView === v ? '#fff' : '#cbd5e1' }}>
                  {v === 'fields' ? 'Fields' : `Sample Rows (${sampleRows.length})`}
                </Box>
              ))}
            </Box>
            <Button size="small" variant="outlined" onClick={onPreviewCsv} disabled={detectingFields} startIcon={detectingFields ? <CircularProgress size={14} /> : <Refresh sx={{ fontSize: 16 }} />} sx={{ textTransform: 'none', fontSize: 12.5, borderColor: '#4f46e5', color: '#c7d2fe', '&:hover': { bgcolor: 'rgba(79,70,229,0.16)' } }}>
              Preview Fields & Rows
            </Button>
          </Box>
        </Box>

        {csvStats?.warnings && csvStats.warnings.length > 0 && (
          <Box sx={{ p: 1.1, borderRadius: 1.5, bgcolor: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.45)', display: 'flex', alignItems: 'center', gap: 1 }}>
            <WarningAmber sx={{ fontSize: 18, color: '#fbbf24' }} />
            <Typography sx={{ fontSize: 12.5, color: '#fde68a' }}>{csvStats.warnings.join(' • ')}</Typography>
          </Box>
        )}

        {statusMsg && (
          <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: statusMsg.error ? '#fca5a5' : '#34d399' }}>{statusMsg.text}</Typography>
        )}

        {subView === 'fields' ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, height: 240, overflowY: 'auto' }}>
            {parsedFields.length > 5 && (
              <TextField size="small" placeholder="Filter columns..." value={fieldFilter} onChange={(e) => setFieldFilter(e.target.value)} sx={inputSx} />
            )}
            {visibleFields.length > 0 && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '32px minmax(180px, 1.3fr) 128px minmax(140px, 1.2fr)', alignItems: 'center', gap: 1.5, px: 1.25, py: 0.4, borderBottom: '1px solid #262945' }}>
                <Box />
                <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Field Name</Typography>
                <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Data Type</Typography>
                <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sample Value</Typography>
              </Box>
            )}
            {visibleFields.map((f) => {
              const checked = selectedFields.length === 0 || selectedFields.includes(f.name);
              return (
                <Box key={f.name} onClick={() => toggleField(f.name)} sx={{ display: 'grid', gridTemplateColumns: '32px minmax(180px, 1.3fr) 128px minmax(140px, 1.2fr)', alignItems: 'center', gap: 1.5, px: 1.25, py: 0.65, borderRadius: 1.5, bgcolor: '#0e101f', border: '1px solid #262945', '&:hover': { borderColor: '#3b406b', bgcolor: '#121528' }, cursor: 'pointer' }}>
                    <Checkbox size="small" checked={checked} sx={{ p: 0.25, color: '#6366f1', '&.Mui-checked': { color: '#6366f1' } }} />
                    <TextField
                      size="small"
                      defaultValue={f.name}
                      key={`csv-fn-${f.name}`}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      onBlur={(e) => {
                        const nextName = e.target.value.trim();
                        if (!nextName || nextName === f.name) return;
                        if (parsedFields.some((pf) => pf.name === nextName)) {
                          e.target.value = f.name;
                          return;
                        }
                        const origName = Object.entries(config.csv_field_renames || {}).find(([, v]) => v === f.name)?.[0] || f.name;
                        const nextRenames = { ...(config.csv_field_renames || {}), [origName]: nextName };
                        const nextTypes = { ...(config.csv_field_types || {}) };
                        if (nextTypes[f.name]) { nextTypes[nextName] = nextTypes[f.name]; delete nextTypes[f.name]; }
                        const nextFields = parsedFields.map((pf) => pf.name === f.name ? { ...pf, name: nextName } : pf);
                        const mapName = (n: string) => (n === f.name ? nextName : n);
                        const nextSel = (Array.isArray(config.selected_fields) && config.selected_fields.length > 0 ? config.selected_fields : parsedFields.map((pf) => pf.name)).map(mapName);
                        setConfig((prev) => ({
                          ...prev,
                          csv_field_renames: nextRenames,
                          csv_field_types: nextTypes,
                          _parsed_fields: nextFields,
                          parsed_fields: nextFields,
                          selected_fields: nextSel,
                          in_fields: nextSel,
                          output_fields: nextSel,
                        }));
                      }}
                      sx={{
                        width: '100%',
                        '& .MuiOutlinedInput-root': {
                          height: 28, fontSize: 12.5, fontWeight: 700, fontFamily: 'monospace', color: '#f8fafc', bgcolor: '#14172b', borderRadius: 1,
                          '& fieldset': { borderColor: '#2c3052' },
                          '&:hover fieldset': { borderColor: '#6366f1' },
                          '&.Mui-focused fieldset': { borderColor: '#818cf8' },
                        },
                        '& .MuiOutlinedInput-input': { py: 0, px: 0.85 },
                      }}
                    />
                    <Select
                      size="small"
                      value={(config.csv_field_types && config.csv_field_types[f.name]) || f.type || 'string'}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        const nextType = String(e.target.value);
                        const nextTypes = { ...(config.csv_field_types || {}), [f.name]: nextType };
                        const nextFields = parsedFields.map((pf) => pf.name === f.name ? { ...pf, type: nextType } : pf);
                        setConfig((prev) => ({ ...prev, csv_field_types: nextTypes, _parsed_fields: nextFields, parsed_fields: nextFields }));
                      }}
                      sx={{
                        height: 28, width: '100%', fontSize: 12, fontFamily: 'monospace', bgcolor: '#1e223d', color: '#a5b4fc', borderRadius: 1,
                        '& .MuiOutlinedInput-notchedOutline': { borderColor: '#35385c' },
                        '& .MuiSelect-select': { py: 0, px: 1, color: '#a5b4fc' },
                        '& .MuiSvgIcon-root': { color: '#94a3b8', fontSize: 15 },
                      }}
                    >
                      {['string', 'integer', 'float', 'boolean', 'date', 'datetime', 'json'].map((t) => (
                        <MenuItem key={t} value={t} sx={{ fontSize: 12, fontFamily: 'monospace' }}>{t}</MenuItem>
                      ))}
                    </Select>
                  <Typography sx={{ fontSize: 12.5, color: '#94a3b8', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.sample ?? ''}</Typography>
                </Box>
              );
            })}
          </Box>
        ) : (
          <Box sx={{ overflow: 'auto', height: 240, borderRadius: 1.5, border: '1px solid #262945', bgcolor: '#090b14' }}>
            {sampleRows.length === 0 ? (
              <Typography sx={{ p: 2, fontSize: 12.5, color: '#94a3b8', fontStyle: 'italic' }}>Click "Preview Fields & Rows" to inspect parsed CSV records.</Typography>
            ) : (
              <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontFamily: 'monospace' }}>
                <Box component="thead" sx={{ bgcolor: '#14172b', position: 'sticky', top: 0, zIndex: 1 }}>
                  <Box component="tr">
                    <Box component="th" sx={{ px: 1.1, py: 0.75, textAlign: 'right', color: '#64748b', borderBottom: '1px solid #2c3052', borderRight: '1px solid #1e223d', width: 36 }}>#</Box>
                    {Object.keys(sampleRows[0]).map((col) => (
                      <Box component="th" key={col} sx={{ px: 1.25, py: 0.75, textAlign: 'left', color: '#a5b4fc', fontWeight: 700, borderBottom: '1px solid #2c3052', borderRight: '1px solid #1e223d', whiteSpace: 'nowrap' }}>{col}</Box>
                    ))}
                  </Box>
                </Box>
                <Box component="tbody">
                  {sampleRows.map((row, rIdx) => (
                    <Box component="tr" key={rIdx} sx={{ '&:nth-of-type(even)': { bgcolor: '#0d101d' }, '&:hover': { bgcolor: '#171b30' } }}>
                      <Box component="td" sx={{ px: 1.1, py: 0.65, textAlign: 'right', color: '#64748b', borderBottom: '1px solid #1c2038', borderRight: '1px solid #1e223d' }}>{rIdx + 1}</Box>
                      {Object.keys(sampleRows[0]).map((col) => {
                        const val = row[col];
                        return (
                          <Box component="td" key={col} sx={{ px: 1.25, py: 0.65, color: val === null ? '#64748b' : '#f1f5f9', fontStyle: val === null ? 'italic' : 'normal', borderBottom: '1px solid #1c2038', borderRight: '1px solid #1e223d', whiteSpace: 'nowrap', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {val === null ? 'null' : typeof val === 'object' ? JSON.stringify(val) : String(val)}
                          </Box>
                        );
                      })}
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
};
