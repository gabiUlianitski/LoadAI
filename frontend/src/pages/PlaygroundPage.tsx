import { useEffect, useState } from 'react';
import {
  Box, Paper, Typography, TextField, IconButton, Select, MenuItem,
  FormControl, InputLabel, Chip, ToggleButton, ToggleButtonGroup, CircularProgress, Switch, FormControlLabel,
} from '@mui/material';
import { Send, AutoAwesome, Storage, Psychology } from '@mui/icons-material';
import { API_BASE_URL } from '../config';

export default function PlaygroundPage() {
  const [mode, setMode] = useState<'model' | 'vectordb'>('model');
  const [models, setModels] = useState<any[]>([]);
  const [vectorDbs, setVectorDbs] = useState<any[]>([]);
  const [fileSources, setFileSources] = useState<any[]>([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [selectedVectorDb, setSelectedVectorDb] = useState('');
  const [selectedFile, setSelectedFile] = useState('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [synthesize, setSynthesize] = useState(true);
  const [messages, setMessages] = useState<any[]>([
    { role: 'assistant', text: 'Pick your trained model or Vector DB on the left and ask any question.' },
  ]);

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE_URL}/api/models`).then((r) => r.json()).catch(() => []),
      fetch(`${API_BASE_URL}/api/connectors`).then((r) => r.json()).catch(() => []),
    ]).then(([mRes, cRes]) => {
      const mList = Array.isArray(mRes) ? mRes : (mRes.models || mRes.items || []);
      const cList = Array.isArray(cRes) ? cRes : (cRes.connectors || cRes.items || []);
      const vList = cList.filter((c: any) => ['db', 'vector'].includes(c.category) || ['pgvector', 'qdrant', 'pinecone', 'weaviate', 'milvus', 'chroma'].includes(c.provider));
      const fList = cList.filter((c: any) => c.category === 'file' || c.category === 'storage');
      setModels(mList);
      setVectorDbs(vList);
      setFileSources(fList);
      if (mList.length) setSelectedModel(mList[0].id);
      if (vList.length) setSelectedVectorDb(vList[0].id);
      const preferred = fList.find((f: any) => f.name === 'JsonTestAdvanced') || fList[0];
      if (preferred) setSelectedFile(preferred.id);
    });
  }, []);

  const handleSend = async () => {
    const q = input.trim();
    if (!q || loading) return;
    setInput('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/playground/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: q, mode, model_id: selectedModel || null,
          connector_id: selectedVectorDb || null, file_connector_id: selectedFile || null, top_k: 3, synthesize,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((p) => [...p, { role: 'assistant', text: `Error: ${data.detail || 'Failed'}` }]);
      } else {
        const top = (data.matches || [])[0];
        const reply = (synthesize && data.synthesized_answer) ? data.synthesized_answer : (top ? top.text : 'No matches found.');
        setMessages((p) => [...p, {
          role: 'assistant', text: reply, engine: data.synthesis_engine,
          model: data.model, source: data.source, matches: data.matches || [],
        }]);
      }
    } catch (e: any) {
      setMessages((p) => [...p, { role: 'assistant', text: `Error: ${e?.message || e}` }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ display: 'flex', height: 'calc(100vh - 64px)', bgcolor: '#161626', color: '#e0e0f0' }}>
      <Paper elevation={0} sx={{ width: 300, p: 2.5, bgcolor: '#1e1e34', borderRight: '1px solid #323254', display: 'flex', flexDirection: 'column', gap: 2.5, borderRadius: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <AutoAwesome sx={{ color: '#8b5cf6' }} />
          <Typography sx={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>Assistant Target</Typography>
        </Box>
        <ToggleButtonGroup fullWidth size="small" value={mode} exclusive onChange={(_, v) => v && setMode(v)} sx={{ bgcolor: '#262642' }}>
          <ToggleButton value="model" sx={{ color: '#c0c0e0', '&.Mui-selected': { bgcolor: '#6366f1', color: '#fff' } }}><Psychology sx={{ fontSize: 16, mr: 0.5 }} /> Model</ToggleButton>
          <ToggleButton value="vectordb" sx={{ color: '#c0c0e0', '&.Mui-selected': { bgcolor: '#6366f1', color: '#fff' } }}><Storage sx={{ fontSize: 16, mr: 0.5 }} /> Vector DB</ToggleButton>
        </ToggleButtonGroup>
        <FormControl fullWidth size="small">
          <InputLabel sx={{ color: '#9090b8' }}>Embedding Model</InputLabel>
          <Select label="Embedding Model" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} sx={{ color: '#fff', bgcolor: '#252540' }} MenuProps={{ PaperProps: { sx: { bgcolor: '#252540', color: '#fff' } } }}>
            {models.map((m) => <MenuItem key={m.id} value={m.id}>{m.name} ({m.dimensions}D)</MenuItem>)}
          </Select>
        </FormControl>
        {mode === 'model' ? (
          <FormControl fullWidth size="small">
            <InputLabel sx={{ color: '#9090b8' }}>Knowledge Dataset</InputLabel>
            <Select label="Knowledge Dataset" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)} sx={{ color: '#fff', bgcolor: '#252540' }} MenuProps={{ PaperProps: { sx: { bgcolor: '#252540', color: '#fff' } } }}>
              {fileSources.map((f) => <MenuItem key={f.id} value={f.id}>{f.name}</MenuItem>)}
            </Select>
          </FormControl>
        ) : (
          <FormControl fullWidth size="small">
            <InputLabel sx={{ color: '#9090b8' }}>Vector Database</InputLabel>
            <Select label="Vector Database" value={selectedVectorDb} onChange={(e) => setSelectedVectorDb(e.target.value)} sx={{ color: '#fff', bgcolor: '#252540' }} MenuProps={{ PaperProps: { sx: { bgcolor: '#252540', color: '#fff' } } }}>
              {vectorDbs.map((v) => <MenuItem key={v.id} value={v.id}>{v.name}</MenuItem>)}
            </Select>
          </FormControl>
        )}
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: '#252540', border: '1px solid #35355a' }}>
          <FormControlLabel control={<Switch size="small" checked={synthesize} onChange={(e) => setSynthesize(e.target.checked)} sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: '#8b5cf6' } }} />} label={<Typography sx={{ fontSize: 13, fontWeight: 600, color: '#e0e0f0' }}>LLM Answer Synthesis</Typography>} />
          <Typography sx={{ fontSize: 11, color: '#9090b8', mt: 0.5 }}>Generates a natural response grounded in the top retrieved passages.</Typography>
        </Box>
      </Paper>
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', p: 3 }}>
        <Box sx={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {messages.map((m, i) => (
            <Box key={i} sx={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '78%', bgcolor: m.role === 'user' ? '#6366f1' : '#22223b', border: '1px solid #35355a', borderRadius: 2.5, p: 2 }}>
              <Typography sx={{ fontSize: 14, color: '#fff', whiteSpace: 'pre-wrap' }}>{m.text}</Typography>
              {m.matches?.length > 0 && (
                <Box sx={{ mt: 1.5, pt: 1, borderTop: '1px solid #35355a', display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    {m.model && <Chip size="small" label={m.model} sx={{ bgcolor: '#2e2e52', color: '#c4b5fd', fontSize: 11 }} />}
                    {m.source && <Chip size="small" label={m.source} sx={{ bgcolor: '#2e2e52', color: '#6ee7b7', fontSize: 11 }} />}
                    {m.engine && <Chip size="small" label={m.engine} sx={{ bgcolor: '#2e2e52', color: '#fbbf24', fontSize: 11 }} />}
                  </Box>
                  {m.matches.map((h: any, j: number) => (
                    <Box key={j} sx={{ p: 1, borderRadius: 1.5, bgcolor: '#19192e' }}>
                      <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#a78bfa' }}>#{j + 1} ? {(h.score * 100).toFixed(1)}%</Typography>
                      <Typography sx={{ fontSize: 12.5, color: '#d0d0e8' }}>{h.text}</Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          ))}
          {loading && <CircularProgress size={24} sx={{ color: '#8b5cf6' }} />}
        </Box>
        <Box sx={{ mt: 2, display: 'flex', gap: 1.5 }}>
          <TextField fullWidth size="small" placeholder="Ask a question..." value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && handleSend()} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#22223b', color: '#fff', borderRadius: 2 } }} />
          <IconButton onClick={handleSend} disabled={loading || !input.trim()} sx={{ bgcolor: '#6366f1', color: '#fff', borderRadius: 2, px: 2 }}><Send /></IconButton>
        </Box>
      </Box>
    </Box>
  );
}
