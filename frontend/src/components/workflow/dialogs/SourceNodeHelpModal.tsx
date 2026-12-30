import React, { useState } from 'react';
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, IconButton, Tab, Tabs, Typography,
} from '@mui/material';
import { Close, HelpOutline } from '@mui/icons-material';

interface Props {
  open: boolean;
  onClose: () => void;
  nodeType?: string;
}

export default function SourceNodeHelpModal({ open, onClose, nodeType = 'file-source' }: Props) {
  const [tab, setTab] = useState(0);
  const isRdb = nodeType === 'rdb-source';

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: '#14162b', color: '#f8fafc', border: '1px solid #35385c', borderRadius: 2.5, height: 'min(700px, 88vh)' } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: '#1a1d36', borderBottom: '1px solid #313558', py: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <HelpOutline sx={{ color: '#a5b4fc' }} />
          <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{isRdb ? 'Relational DB Source ? User Guide' : 'File / Storage Source ? User Guide'}</Typography>
          <Chip size="small" label={nodeType} sx={{ bgcolor: '#252849', color: '#c4b5fd', fontFamily: 'monospace', fontSize: 11.5 }} />
        </Box>
        <IconButton size="small" onClick={onClose} sx={{ color: '#cbd5e1' }}><Close /></IconButton>
      </DialogTitle>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ px: 2, bgcolor: '#171a30', borderBottom: '1px solid #313558', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, fontSize: 13, color: '#94a3b8' }, '& .Mui-selected': { color: '#a5b4fc' } }}>
        <Tab label="1. Overview & File Matching" />
        <Tab label="2. Supported File Formats" />
        <Tab label="3. JSON Parsing Engines" />
        <Tab label="4. Paths, Filters & Schema" />
      </Tabs>

      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: 2.25, overflowY: 'auto' }}>
        {tab === 0 && (
          <>
            <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558' }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#ffffff', mb: 0.75 }}>Purpose</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6 }}>
                Reads tabular, nested, or document files from any configured File / Storage connector (Local Files, Amazon S3, Google Cloud Storage, Azure Blob, or SFTP) and emits typed rows downstream to transformers, vector indexes, or Relational DB Targets.
              </Typography>
            </Box>
            <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#ffffff' }}>File Name / Glob Mask / Regex</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Exact file:</strong> <code>customers_2026.csv</code> reads a single file.</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Wildcard / Glob:</strong> <code>orders_*.csv</code> or <code>*.json</code> merges all matching files in folder order.</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Regex Builder:</strong> Click <em>Regex Builder</em> to visually construct and test filename patterns against live files in your connector.</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Max Records:</strong> Set to <code>0</code> to read all rows, or enter a limit (e.g. <code>1000</code>) during testing.</Typography>
            </Box>
          </>
        )}

        {tab === 1 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {[
              { name: 'CSV & Delimited Text', ext: '.csv, .tsv, .txt, .dat', desc: 'Supports comma (,), tab (\t), pipe (|), semicolon (;), or any custom delimiter, header row detection, quote characters, and automatic UTF-8 / Windows-1255 / ISO-8859-1 encoding handling.' },
              { name: 'Fixed-Width / Positional Files', ext: '.txt, .dat, .fwf', desc: 'Parses mainframe and legacy flat files using explicit column character widths / byte offsets (e.g. 10, 25, 8, 12) configured on the connector or file format settings.' },
              { name: 'JSON & JSON Lines (NDJSON)', ext: '.json, .jsonl, .ndjson, .json5', desc: 'Handles top-level arrays, nested wrapper objects, streaming multi-hundred-MB files, and lenient JSON5 files via 5 selectable parsing engines.' },
              { name: 'Excel Spreadsheets', ext: '.xlsx, .xls', desc: 'Reads tabular worksheets directly into typed columns and rows without requiring manual CSV conversion.' },
              { name: 'Apache Parquet', ext: '.parquet', desc: 'Reads columnar big-data Parquet files with preserved schema types and fast batch ingestion.' },
              { name: 'XML & Semi-Structured Documents', ext: '.xml, .md, .pdf, .docx', desc: 'Extracts repeating XML record elements or chunks text/PDF/Word documents into structured text records for AI pipelines.' },
            ].map((fmt) => (
              <Box key={fmt.name} sx={{ p: 1.6, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 0.4 }}>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#ffffff' }}>{fmt.name}</Typography>
                  <Chip size="small" label={fmt.ext} sx={{ height: 20, fontSize: 11, fontFamily: 'monospace', bgcolor: 'rgba(16,185,129,0.16)', color: '#6ee7b7' }} />
                </Box>
                <Typography sx={{ fontSize: 12.8, color: '#cbd5e1', lineHeight: 1.5 }}>{fmt.desc}</Typography>
              </Box>
            ))}
          </Box>
        )}

        {tab === 2 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {[
              { name: 'Auto (5-Stage)', tag: 'Recommended', desc: 'Tries fast Rust orjson first, then JSONL, lenient json5, concatenated multi-object streams, and regex recovery.' },
              { name: 'orjson', tag: '10x Fastest', desc: 'Strict RFC-8259 parser implemented in Rust. Best for clean API dumps and large valid JSON files. Rejects comments and trailing commas.' },
              { name: 'json5', tag: 'Lenient', desc: 'Parses human-edited JSON with // or /* */ comments, trailing commas, single-quoted strings, and unquoted keys.' },
              { name: 'ijson', tag: 'Low-RAM Stream', desc: 'Streams huge multi-hundred-MB or GB files incrementally without loading the entire document into memory.' },
              { name: 'JSONata', tag: 'Filter & Reshape', desc: 'Evaluates inline query expressions to filter, flatten, and reshape nested arrays before emitting rows.' },
            ].map((eng) => (
              <Box key={eng.name} sx={{ p: 1.6, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.4 }}>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#ffffff', fontFamily: 'monospace' }}>{eng.name}</Typography>
                  <Chip size="small" label={eng.tag} sx={{ height: 20, fontSize: 11, bgcolor: 'rgba(99,102,241,0.2)', color: '#c4b5fd' }} />
                </Box>
                <Typography sx={{ fontSize: 12.8, color: '#cbd5e1', lineHeight: 1.5 }}>{eng.desc}</Typography>
              </Box>
            ))}
          </Box>
        )}

        {tab === 3 && (
          <>
            <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 1 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#ffffff' }}>Root Path &amp; Filter Examples (JSON / XML)</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Top-level array (<code>[...]</code>):</strong> Leave blank or use <code>$</code>.</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Nested array (<code>&#123;"records": [...]&#125;</code>):</strong> Enter <code>records</code> (or <code>data.orders</code>).</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>? <strong>Filter expression:</strong> Click any leaf value in <em>Visual Tree Builder</em> to generate filters like <code>$[status = "completed"]</code>.</Typography>
            </Box>
            <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#1b1e38', border: '1px solid #313558' }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#ffffff', mb: 0.75 }}>Schema Selection &amp; Downstream Propagation</Typography>
              <Typography sx={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6 }}>
                Click <strong>Inspect &amp; Preview</strong> to detect field names, data types, and sample values for CSV, Fixed-Width, Excel, Parquet, or JSON files. Uncheck any columns you do not want passed downstream?connected nodes inherit only your checked fields.
              </Typography>
            </Box>
          </>
        )}
      </DialogContent>

      <Divider sx={{ borderColor: '#313558' }} />
      <DialogActions sx={{ bgcolor: '#16192e', px: 2.5, py: 1.5 }}>
        <Button variant="contained" onClick={onClose} sx={{ textTransform: 'none', fontWeight: 700, px: 3, bgcolor: '#4f46e5', '&:hover': { bgcolor: '#4338ca' } }}>Got it</Button>
      </DialogActions>
    </Dialog>
  );
}
