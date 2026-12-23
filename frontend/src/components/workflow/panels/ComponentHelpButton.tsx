import React, { useState } from 'react';
import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent,
  DialogTitle, Divider, IconButton, Tooltip, Typography,
} from '@mui/material';
import { Close, HelpOutline } from '@mui/icons-material';
import componentDocs from '../../../config/componentDocs.json';

interface Props {
  component?: any;
  nodeType?: string;
}

export default function ComponentHelpButton({ component, nodeType }: Props) {
  const [open, setOpen] = useState(false);
  const typeKey = String(nodeType || component?.type || component?.component_type || '').toLowerCase();
  const doc: any = (componentDocs as Record<string, any>)[typeKey] || {};
  const title = component?.name || doc.name || typeKey || 'Component';
  const summary = doc.summary || component?.description || doc.description || 'Workflow processing component.';
  const steps: string[] = Array.isArray(doc.steps) && doc.steps.length > 0
    ? doc.steps
    : ['Configure the fields in this dialog, click Save, and connect this node to your workflow.'];
  const fields: any[] = Array.isArray(component?.fields) && component.fields.length > 0
    ? component.fields
    : (Array.isArray(doc.fields) ? doc.fields : []);

  return (
    <>
      <Tooltip title="Component help & usage guide" arrow>
        <IconButton
          size="small"
          onClick={() => setOpen(true)}
          sx={{
            width: 26, height: 26, borderRadius: 1,
            bgcolor: 'rgba(99, 102, 241, 0.16)', color: '#a5b4fc',
            border: '1px solid rgba(99, 102, 241, 0.45)',
            '&:hover': { bgcolor: 'rgba(99, 102, 241, 0.3)', color: '#fff' },
          }}
        >
          <HelpOutline sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="sm" fullWidth
        PaperProps={{ sx: { bgcolor: '#1b1b2f', color: '#f1f5f9', border: '1px solid #4a4a6a', borderRadius: 2 } }}>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: '1px solid #2e2e48', bgcolor: '#252540' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <HelpOutline sx={{ color: '#a5b4fc', fontSize: 20 }} />
            <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{title} ? Help</Typography>
          </Box>
          <IconButton size="small" onClick={() => setOpen(false)} sx={{ color: '#cbd5e1' }}><Close fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box>
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: '#a5b4fc', mb: 0.5 }}>What It Does</Typography>
            <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', lineHeight: 1.6 }}>{summary}</Typography>
          </Box>
          <Divider sx={{ borderColor: '#2e2e48' }} />
          <Box>
            <Typography sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: '#22c55e', mb: 0.75 }}>How To Use</Typography>
            {steps.map((s, i) => (
              <Typography key={i} sx={{ fontSize: 13, color: '#cbd5e1', mb: 0.5 }}>{i + 1}. {s}</Typography>
            ))}
          </Box>
          {fields.filter(f => f.name !== 'log_level').length > 0 && (
            <>
              <Divider sx={{ borderColor: '#2e2e48' }} />
              <Box>
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: '#f59e0b', mb: 0.75 }}>Configuration Fields</Typography>
                {fields.filter(f => f.name !== 'log_level').map((f, i) => (
                  <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f8fafc' }}>{f.label || f.name}</Typography>
                    {f.required && <Chip label="Required" size="small" sx={{ height: 16, fontSize: 10, bgcolor: 'rgba(239,68,68,0.2)', color: '#fca5a5' }} />}
                    {f.helpText && <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>? {f.helpText}</Typography>}
                  </Box>
                ))}
              </Box>
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 1.25, borderTop: '1px solid #2e2e48', bgcolor: '#252540' }}>
          <Button size="small" variant="contained" onClick={() => setOpen(false)} sx={{ bgcolor: '#6366f1', textTransform: 'none' }}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
