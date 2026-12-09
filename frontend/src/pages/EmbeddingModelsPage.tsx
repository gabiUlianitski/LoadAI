import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { Add, Delete, Edit, GridOn, Psychology, Refresh } from '@mui/icons-material';
import { useLabels } from '../contexts/LabelsContext';
import {
  EmbeddingModel,
  EmbeddingModelPayload,
  MODEL_PROVIDERS,
  ModelProvider,
  SUGGESTED_MODELS,
  modelProviderInfo,
  modelsApi,
} from '../lib/models';

const ACCENT = '#8b5cf6';

type ProviderTab = 'all' | ModelProvider;

interface FormState {
  name: string;
  model_id: string;
  provider: ModelProvider;
  dimensions: string;
  notes: string;
}

interface Feedback {
  message: string;
  severity: 'success' | 'error' | 'info' | 'warning';
}

const emptyForm = (provider: ModelProvider = 'huggingface'): FormState => ({
  name: '',
  model_id: '',
  provider,
  dimensions: '',
  notes: '',
});

/** Default display name: the last part of the model ID (sentence-transformers/all-MiniLM-L6-v2 -> all-MiniLM-L6-v2). */
const shortName = (modelId: string) => modelId.trim().split('/').pop() || '';

export default function EmbeddingModelsPage() {
  const { t, direction: uiDirection } = useLabels();
  const [models, setModels] = useState<EmbeddingModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<ProviderTab>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EmbeddingModel | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const fetchModels = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setModels(await modelsApi.list());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchModels();
  }, [fetchModels]);

  const counts = useMemo(() => {
    const result: Record<ProviderTab, number> = { all: models.length, huggingface: 0, openai: 0, cohere: 0, custom: 0 };
    models.forEach((m) => {
      result[m.provider] = (result[m.provider] || 0) + 1;
    });
    return result;
  }, [models]);

  const visible = tab === 'all' ? models : models.filter((m) => m.provider === tab);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(tab === 'all' ? 'huggingface' : tab));
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (model: EmbeddingModel) => {
    setEditing(model);
    setForm({
      name: model.name,
      model_id: model.model_id,
      provider: model.provider,
      dimensions: String(model.dimensions),
      notes: model.notes || '',
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const handleDelete = async (model: EmbeddingModel) => {
    if (!await confirmDialog(t('models.confirm_delete').replace('{name}', model.name))) return;
    try {
      await modelsApi.remove(model.id);
      setModels((prev) => prev.filter((m) => m.id !== model.id));
      setFeedback({ message: t('models.deleted').replace('{name}', model.name), severity: 'success' });
    } catch (err) {
      setFeedback({ message: err instanceof Error ? err.message : String(err), severity: 'error' });
    }
  };

  const handleSave = async () => {
    const dimensions = Number(form.dimensions);
    if (!form.model_id.trim()) return setFormError(t('models.error.model_id'));
    if (!Number.isInteger(dimensions) || dimensions <= 0) return setFormError(t('models.error.dimensions'));
    const payload: EmbeddingModelPayload = {
      name: form.name.trim() || shortName(form.model_id),
      model_id: form.model_id.trim(),
      provider: form.provider,
      dimensions,
      notes: form.notes.trim() || null,
    };
    setSaving(true);
    setFormError(null);
    try {
      const saved = editing ? await modelsApi.update(editing.id, payload) : await modelsApi.create(payload);
      setModels((prev) =>
        (prev.some((m) => m.id === saved.id) ? prev.map((m) => (m.id === saved.id ? saved : m)) : [...prev, saved]).sort(
          (a, b) => a.dimensions - b.dimensions || a.name.localeCompare(b.name),
        ),
      );
      setDialogOpen(false);
      setFeedback({ message: t(editing ? 'models.updated' : 'models.created').replace('{name}', saved.name), severity: 'success' });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const suggestions = SUGGESTED_MODELS[form.provider] || [];

  return (
    <Box sx={{ p: 3, direction: uiDirection }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h4">{t('models.title')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t('models.subtitle')}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button startIcon={<Refresh />} onClick={fetchModels} disabled={loading}>
            {t('common.refresh')}
          </Button>
          <Button variant="contained" startIcon={<Add />} onClick={openCreate} sx={{ bgcolor: ACCENT, '&:hover': { bgcolor: '#7c3aed' } }}>
            {t('models.add')}
          </Button>
        </Box>
      </Box>

      <Paper sx={{ mb: 3 }}>
        <Tabs
          value={tab}
          onChange={(_, value) => setTab(value)}
          variant="scrollable"
          sx={{
            px: 1,
            '& .MuiTab-root': { minHeight: 56, textTransform: 'none', fontWeight: 600 },
            '& .Mui-selected': { color: `${ACCENT} !important` },
            '& .MuiTabs-indicator': { bgcolor: ACCENT, height: 3 },
          }}
        >
          {(['all', ...MODEL_PROVIDERS.map((p) => p.id)] as ProviderTab[]).map((value) => (
            <Tab
              key={value}
              value={value}
              icon={
                value === 'all' ? (
                  <Psychology fontSize="small" />
                ) : (
                  <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: modelProviderInfo(value).color }} />
                )
              }
              iconPosition="start"
              label={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {value === 'all' ? t('models.tab.all') : modelProviderInfo(value).label}
                  <Chip
                    label={counts[value]}
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: 11,
                      bgcolor: tab === value ? ACCENT : '#e2e8f0',
                      color: tab === value ? 'white' : '#475569',
                    }}
                  />
                </Box>
              }
            />
          ))}
        </Tabs>
      </Paper>

      {loadError && (
        <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={fetchModels}>{t('common.refresh')}</Button>}>
          {t('models.load_error')}: {loadError}
        </Alert>
      )}

      <Grid container spacing={2}>
        {visible.map((model) => {
          const provider = modelProviderInfo(model.provider);
          const calibrated = model.matrix_status === 'calibrated';
          return (
            <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={model.id}>
              <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column', borderTop: `4px solid ${provider.color}` }}>
                <CardContent sx={{ flex: 1 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                    <Typography variant="h6" component="div" sx={{ overflowWrap: 'break-word', minWidth: 0 }}>
                      {model.name}
                    </Typography>
                    <Chip
                      label={`${model.dimensions}D`}
                      size="small"
                      variant="outlined"
                      sx={{ borderColor: ACCENT, color: ACCENT, fontWeight: 700, flexShrink: 0 }}
                    />
                  </Box>

                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1.5 }}>
                    <Chip label={provider.label} size="small" sx={{ bgcolor: provider.color, color: 'white' }} />
                    <Chip
                      size="small"
                      icon={<GridOn sx={{ fontSize: 14 }} />}
                      label={
                        calibrated
                          ? t('models.matrices').replace('{count}', String(model.calibrations.length))
                          : t('models.no_matrix')
                      }
                      sx={{
                        bgcolor: calibrated ? '#dcfce7' : '#f1f5f9',
                        color: calibrated ? '#166534' : '#475569',
                        fontWeight: 600,
                        '& .MuiChip-icon': { color: 'inherit' },
                      }}
                    />
                  </Box>

                  <Tooltip title={model.model_id} arrow>
                    <Typography
                      variant="body2"
                      noWrap
                      dir="ltr"
                      sx={{ fontFamily: 'monospace', fontSize: 12, bgcolor: '#f1f5f9', borderRadius: 1, px: 1, py: 0.5, mb: 1 }}
                    >
                      {model.model_id}
                    </Typography>
                  </Tooltip>

                  {model.calibrations.length > 0 && (
                    <Box sx={{ mb: 1 }} dir="ltr">
                      {model.calibrations.map((c) => (
                        <Tooltip key={c.file} title={`${c.file}${c.shape ? ` (${c.shape.join(' × ')})` : ''}`} arrow>
                          <Typography variant="body2" noWrap sx={{ fontSize: 12, color: 'text.secondary' }}>
                            {c.direction === 'to' ? '→' : '←'} {c.model}
                          </Typography>
                        </Tooltip>
                      ))}
                    </Box>
                  )}

                  {model.notes && (
                    <Typography variant="body2" sx={{ fontSize: 12, color: 'text.secondary', wordBreak: 'break-word' }}>
                      {model.notes}
                    </Typography>
                  )}
                </CardContent>

                <Divider />

                <CardActions sx={{ justifyContent: 'flex-end' }}>
                  <IconButton size="small" onClick={() => openEdit(model)} title={t('common.edit')}>
                    <Edit fontSize="small" />
                  </IconButton>
                  <IconButton size="small" color="error" onClick={() => handleDelete(model)} title={t('common.delete')}>
                    <Delete fontSize="small" />
                  </IconButton>
                </CardActions>
              </Card>
            </Grid>
          );
        })}

        {visible.length === 0 && (
          <Grid size={{ xs: 12 }}>
            <Paper sx={{ p: 4, textAlign: 'center' }}>
              {loading ? (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                  <CircularProgress size={18} sx={{ color: ACCENT }} />
                  <Typography color="text.secondary">{t('models.loading')}</Typography>
                </Box>
              ) : (
                <>
                  <Typography color="text.secondary" sx={{ mb: 2 }}>
                    {t('models.empty')}
                  </Typography>
                  <Button variant="outlined" startIcon={<Add />} onClick={openCreate} sx={{ borderColor: ACCENT, color: ACCENT }}>
                    {t('models.add')}
                  </Button>
                </>
              )}
            </Paper>
          </Grid>
        )}
      </Grid>

      <Dialog open={dialogOpen} onClose={() => !saving && setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>{editing ? `${t('models.dialog.edit')}: ${editing.name}` : t('models.dialog.new')}</DialogTitle>
        <DialogContent dividers sx={{ direction: uiDirection }}>
          {formError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 6 }}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('models.field.provider')}</InputLabel>
                <Select
                  label={t('models.field.provider')}
                  value={form.provider}
                  onChange={(e) => setForm({ ...form, provider: e.target.value as ModelProvider })}
                >
                  {MODEL_PROVIDERS.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: p.color }} />
                        {p.label}
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                size="small"
                label={t('models.field.name')}
                value={form.name}
                placeholder={shortName(form.model_id)}
                helperText={t('models.name_hint')}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 8 }}>
              <Autocomplete
                freeSolo
                options={suggestions.map((s) => s.id)}
                inputValue={form.model_id}
                onInputChange={(_, next) => setForm((prev) => ({ ...prev, model_id: next }))}
                onChange={(_, next) => {
                  const match = suggestions.find((s) => s.id === next);
                  if (match) setForm((prev) => ({ ...prev, model_id: match.id, dimensions: String(match.dimensions) }));
                }}
                renderOption={(props, option) => {
                  const { key, ...rest } = props as typeof props & { key: string };
                  const dims = suggestions.find((s) => s.id === option)?.dimensions;
                  return (
                    <li key={key} {...rest}>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 1 }}>
                        <span dir="ltr">{option}</span>
                        <Typography component="span" sx={{ fontSize: 12, color: ACCENT, fontWeight: 700 }}>{dims}D</Typography>
                      </Box>
                    </li>
                  );
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    size="small"
                    label={`${t('models.field.model_id')} *`}
                    placeholder="sentence-transformers/all-MiniLM-L6-v2"
                    helperText={t('models.model_id_hint')}
                    sx={{ '& input': { direction: 'ltr' } }}
                  />
                )}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={`${t('models.field.dimensions')} *`}
                value={form.dimensions}
                placeholder="384"
                onChange={(e) => setForm({ ...form, dimensions: e.target.value })}
                slotProps={{ htmlInput: { min: 1 } }}
              />
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextField
                fullWidth
                size="small"
                multiline
                minRows={2}
                label={`${t('models.field.notes')} (${t('common.optional')})`}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="contained"
            onClick={handleSave}
            disabled={saving}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}
            sx={{ bgcolor: ACCENT, '&:hover': { bgcolor: '#7c3aed' } }}
          >
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(feedback)}
        autoHideDuration={5000}
        onClose={() => setFeedback(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={feedback?.severity || 'info'} onClose={() => setFeedback(null)} variant="filled" sx={{ maxWidth: 600 }}>
          {feedback?.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
