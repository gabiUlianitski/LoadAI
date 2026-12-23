import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { useState, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  Button,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  IconButton,
  Chip,
  Divider,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Tabs,
  Tab,
  Alert,
  CircularProgress,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import {
  Add,
  Delete,
  Edit,
  PlayArrow,
  Save,
  Refresh,
  ContentCopy,
  Code,
  Terminal,
  AutoFixHigh,
  Send,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';
import { useLabels } from '../contexts/LabelsContext';
import JsonStructureBuilderDialog from '../components/workflow/dialogs/JsonStructureBuilderDialog';

interface ApiItem {
  api_key: string;
  display_name: string;
  method: string;
  endpoint: string;
  api_group?: string;
  description?: string;
}

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel({ children, value, index, ...other }: TabPanelProps) {
  return (
    <div role="tabpanel" hidden={value !== index} {...other}>
      {value === index && <Box sx={{ py: 2 }}>{children}</Box>}
    </div>
  );
}

export default function ApiBuilderPage() {
  const { direction: uiDirection } = useLabels();
  const [apis, setApis] = useState<ApiItem[]>([]);
  const [groups, setGroups] = useState<string[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingApi, setEditingApi] = useState<ApiItem | null>(null);
  const [testResult, setTestResult] = useState<string>('');
  
  // Tab state
  const [dialogTab, setDialogTab] = useState(0);
  
  // Code view state
  const [sourceCode, setSourceCode] = useState<string>('');
  const [sourceFilePath, setSourceFilePath] = useState<string>('');
  const [loadingSource, setLoadingSource] = useState(false);
  
  // Test tab state
  const [generatedRequest, setGeneratedRequest] = useState<any>(null);
  const [testBody, setTestBody] = useState<string>('');
  const [testUrl, setTestUrl] = useState<string>('');
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [loadingTest, setLoadingTest] = useState(false);
  const [testResponse, setTestResponse] = useState<string>('');

  const [jsonBuilderTarget, setJsonBuilderTarget] = useState<'settings_schema' | 'test_body' | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    api: ApiItem;
    loading: boolean;
    workflows: Array<{ flow_id: number; flow_name: string; roles: string[] }>;
    snoozeMinutes: number;
    submitting: boolean;
  } | null>(null);

  const [existingParamsObj, setExistingParamsObj] = useState<Record<string, any>>({});
  const [formData, setFormData] = useState({
    api_key: '', display_name: '', method: 'GET', endpoint: '', api_slug: '',
    api_group: 'general', description: '', payload_schema: '',
    auth_type: 'None', auth_header: 'X-API-Key', auth_secret: '', allowed_methods: 'POST only',
  });
  const isWebhookForm =
    formData.api_group === 'webhooks' ||
    String(formData.api_key || '').startsWith('webhook_flow_') ||
    String(formData.endpoint || '').startsWith('/custom-apis/hooks/');

  useEffect(() => {
    fetchApis();
  }, []);

  const fetchApis = async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis`);
      if (response.ok) {
        const data = await response.json();
        setApis(data.apis || []);
        setGroups(data.groups || []);
      }
    } catch (error) {
      console.error('Error fetching APIs:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      const url = editingApi 
        ? `${API_BASE_URL}/custom-apis/${editingApi.api_key}`
        : `${API_BASE_URL}/custom-apis`;
      
      const cleanSlug = String(formData.api_slug || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
      const resolvedEp = isWebhookForm && cleanSlug ? `/custom-apis/hooks/${cleanSlug}` : formData.endpoint;
      const mergedParams: Record<string, any> = isWebhookForm
        ? {
            ...existingParamsObj,
            ...(cleanSlug ? { slug: cleanSlug } : {}),
            auth_type: formData.auth_type || 'None',
            auth_header: formData.auth_header || 'X-API-Key',
            auth_secret: formData.auth_secret || '',
            allowed_methods: formData.method === 'GET' ? 'POST and GET' : (formData.allowed_methods || 'POST only'),
            payload_schema: formData.payload_schema.trim() || '{}',
          }
        : (formData.payload_schema.trim() ? { payload_schema: formData.payload_schema } : existingParamsObj);

      const response = await fetch(url, {
        method: editingApi ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: formData.api_key, display_name: formData.display_name,
          method: formData.method, endpoint: resolvedEp,
          api_group: formData.api_group, description: formData.description,
          ...(Object.keys(mergedParams).length > 0 ? { request_params: mergedParams } : {}),
        }),
      });

      if (response.ok) {
        await fetchApis();
          setDialogOpen(false);
        resetForm();
      }
    } catch (error) {
      console.error('Error saving API:', error);
    }
  };

  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const handleCopyApiCall = (api: any) => {
    const fullUrl = `${API_BASE_URL}${api.endpoint}`;
    const method = (api.method || 'GET').toUpperCase();
    let parsedParams: Record<string, any> = {};
    try {
      parsedParams = typeof api.params === 'string' ? JSON.parse(api.params) : (api.params || {});
    } catch {
      parsedParams = {};
    }

    const headers: string[] = [];
    if (method !== 'GET') {
      headers.push('-H "Content-Type: application/json"');
    }
    if (parsedParams.auth_type === 'API Key (Header)' && parsedParams.auth_secret) {
      headers.push(`-H "${parsedParams.auth_header || 'X-API-Key'}: ${parsedParams.auth_secret}"`);
    } else if (parsedParams.auth_type === 'Bearer Token' && parsedParams.auth_secret) {
      headers.push(`-H "Authorization: Bearer ${parsedParams.auth_secret}"`);
    }

    let bodyPart = '';
    if (method !== 'GET') {
      let sampleBody = '{"order_id": "123", "amount": 99.5}';
      if (parsedParams.payload_schema) {
        try {
          const schemaObj = typeof parsedParams.payload_schema === 'string'
            ? JSON.parse(parsedParams.payload_schema)
            : parsedParams.payload_schema;
          sampleBody = JSON.stringify(schemaObj);
        } catch {
          sampleBody = String(parsedParams.payload_schema);
        }
      }
      bodyPart = ` -d '${sampleBody}'`;
    }

    const headerStr = headers.length ? ' ' + headers.join(' ') : '';
    const curlCmd = `curl -X ${method} "${fullUrl}"${headerStr}${bodyPart}`;
    navigator.clipboard.writeText(curlCmd);
    setCopiedMsg(`Copied ${method} ${fullUrl} call to clipboard`);
    setTimeout(() => setCopiedMsg(null), 3500);
  };

  const handleDelete = async (apiKey: string) => {
    const apiObj = apis.find((a) => a.api_key === apiKey) || {
      api_key: apiKey, display_name: apiKey, method: 'POST', endpoint: '', api_group: 'general',
    };
    setDeleteTarget({ api: apiObj, loading: true, workflows: [], snoozeMinutes: 60, submitting: false });
    try {
      const uRes = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(apiKey)}/usage`);
      if (uRes.ok) {
        const uData = await uRes.json();
        setDeleteTarget((prev) => prev ? { ...prev, loading: false, workflows: uData.affected_workflows || [] } : null);
        return;
      }
    } catch {}
    setDeleteTarget((prev) => prev ? { ...prev, loading: false } : null);
  };

  const confirmPermanentDelete = async () => {
    if (!deleteTarget) return;
    const targetApi = deleteTarget.api;
    setDeleteTarget((prev) => prev ? { ...prev, submitting: true } : null);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(targetApi.api_key)}`, { method: 'DELETE' });
      if (response.ok) {
        setDeleteTarget(null);
        await fetchApis();
        showToast(`Deleted "${targetApi.display_name || targetApi.api_key}"`, 'success');
      }
    } catch {
      setDeleteTarget((prev) => prev ? { ...prev, submitting: false } : null);
    }
  };

  const confirmSnoozeApi = async () => {
    if (!deleteTarget) return;
    const { api: targetApi, snoozeMinutes } = deleteTarget;
    setDeleteTarget((prev) => prev ? { ...prev, submitting: true } : null);
    try {
      const res = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(targetApi.api_key)}/snooze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minutes: snoozeMinutes }),
      });
      if (res.ok) {
        setDeleteTarget(null);
        await fetchApis();
        const label = snoozeMinutes === 60 ? '1 hour' : snoozeMinutes === 1440 ? '24 hours' : 'until resumed';
        showToast(`Snoozed "${targetApi.display_name || targetApi.api_key}" (${label})`, 'info');
      }
    } catch {
      setDeleteTarget((prev) => prev ? { ...prev, submitting: false } : null);
    }
  };

  const handleTest = async (api: ApiItem) => {
    try {
      const response = await fetch(`${API_BASE_URL}${api.endpoint}`, {
        method: api.method,
      });
      const data = await response.json();
      setTestResult(JSON.stringify(data, null, 2));
    } catch (error) {
      setTestResult(`Error: ${error}`);
    }
  };

  const fetchSourceCode = async (apiKey: string) => {
    setLoadingSource(true);
    setSourceCode('');
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/source`);
      if (response.ok) {
        const data = await response.json();
        setSourceCode(data.source || '# No source code found');
        setSourceFilePath(data.file_path || '');
      } else {
        setSourceCode('# Error fetching source code');
      }
    } catch (error) {
      setSourceCode(`# Error: ${error}`);
    } finally {
      setLoadingSource(false);
    }
  };

  const generateRequest = async (apiKey: string) => {
    setLoadingGenerate(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/generate-request`, {
          method: 'POST',
        });
      if (response.ok) {
        const data = await response.json();
        setGeneratedRequest(data);
        setTestUrl(`${API_BASE_URL}${data.sample_url}`);
        setTestBody(data.body ? JSON.stringify(data.body, null, 2) : '');
      }
    } catch (error) {
      console.error('Error generating request:', error);
    } finally {
      setLoadingGenerate(false);
    }
  };

  const executeTest = async () => {
    if (!editingApi) return;
    setLoadingTest(true);
    setTestResponse('');
    
    try {
      const options: RequestInit = {
        method: editingApi.method,
        headers: { 'Content-Type': 'application/json' },
      };
      
      if (['POST', 'PUT', 'PATCH'].includes(editingApi.method) && testBody) {
        options.body = testBody;
      }
      
      const response = await fetch(testUrl, options);
      const data = await response.json();
      setTestResponse(JSON.stringify(data, null, 2));
    } catch (error) {
      setTestResponse(`Error: ${error}`);
    } finally {
      setLoadingTest(false);
    }
  };

  const resetForm = () => {
    setExistingParamsObj({});
    setFormData({
      api_key: '', display_name: '', method: 'GET', endpoint: '', api_slug: '',
      api_group: 'general', description: '', payload_schema: '',
      auth_type: 'None', auth_header: 'X-API-Key', auth_secret: '', allowed_methods: 'POST only',
    });
    setEditingApi(null);
    setDialogTab(0);
    setSourceCode('');
    setGeneratedRequest(null);
    setTestBody('');
    setTestUrl('');
    setTestResponse('');
  };

  const openEditDialog = async (api: ApiItem) => {
    setEditingApi(api);
    setExistingParamsObj({});
    const ep0 = api.endpoint || '';
    const slug0 = ep0.startsWith('/custom-apis/hooks/') ? ep0.replace('/custom-apis/hooks/', '') : '';
    setFormData({
      api_key: api.api_key, display_name: api.display_name, method: api.method,
      endpoint: ep0, api_slug: slug0, api_group: api.api_group || 'general',
      description: api.description || '', payload_schema: '',
      auth_type: 'None', auth_header: 'X-API-Key', auth_secret: '',
      allowed_methods: api.method === 'GET' ? 'POST and GET' : 'POST only',
    });
    try {
      const r = await fetch(`${API_BASE_URL}/custom-apis/${encodeURIComponent(api.api_key)}`);
      if (r.ok) {
        const detail = await r.json();
        let pObj: any = detail.request_params || {};
        while (typeof pObj === 'string') { try { pObj = JSON.parse(pObj); } catch { break; } }
        if (pObj && typeof pObj === 'object') setExistingParamsObj(pObj);
        const detEp = detail.endpoint || ep0;
        const detSlug = pObj.slug || (detEp.startsWith('/custom-apis/hooks/') ? detEp.replace('/custom-apis/hooks/', '') : slug0);
        let schemaVal = '';
        if (typeof pObj.payload_schema === 'string') {
          schemaVal = pObj.payload_schema;
        } else if (pObj && typeof pObj === 'object') {
          const clean = { ...pObj };
          for (const k of ['flow_id', 'slug', 'auth_type', 'auth_header', 'auth_secret', 'allowed_methods']) delete clean[k];
          if (Object.keys(clean).length > 0) schemaVal = JSON.stringify(clean, null, 2);
        }
        setFormData((prev) => ({
          ...prev, endpoint: detEp, api_slug: detSlug, payload_schema: schemaVal,
          auth_type: pObj.auth_type || 'None', auth_header: pObj.auth_header || 'X-API-Key',
          auth_secret: pObj.auth_secret || '',
          allowed_methods: pObj.allowed_methods || (detail.method === 'GET' ? 'POST and GET' : 'POST only'),
        }));
      }
    } catch {}
    setDialogTab(0);
    setSourceCode('');
    setGeneratedRequest(null);
    setTestBody('');
    setTestUrl(`${API_BASE_URL}${api.endpoint || ''}`);
    setTestResponse('');
    setDialogOpen(true);
  };

  const handleDialogTabChange = (_: React.SyntheticEvent, newValue: number) => {
    setDialogTab(newValue);
    
    // Load data when switching tabs
    if (editingApi) {
      if (newValue === 1 && !sourceCode) {
        fetchSourceCode(editingApi.api_key);
      } else if (newValue === 2 && !generatedRequest) {
        generateRequest(editingApi.api_key);
      }
    }
  };

  const filteredApis = selectedGroup === 'all' 
    ? apis 
    : apis.filter(a => a.api_group === selectedGroup);

    return (
    <Box sx={{ p: 3, direction: uiDirection }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h4">API Builder</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button startIcon={<Refresh />} onClick={fetchApis}>
            Refresh
          </Button>
        <Button
          variant="contained"
          startIcon={<Add />}
            onClick={() => {
              resetForm();
              setDialogOpen(true);
            }}
        >
            Add API
        </Button>
        </Box>
      </Box>

      {/* Group Filter */}
      <Paper sx={{ p: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              <Chip 
            label="All" 
            onClick={() => setSelectedGroup('all')}
            color={selectedGroup === 'all' ? 'primary' : 'default'}
          />
          {groups.map(group => (
              <Chip 
              key={group}
              label={group}
              onClick={() => setSelectedGroup(group)}
              color={selectedGroup === group ? 'primary' : 'default'}
            />
          ))}
            </Box>
          </Paper>

      {/* API List */}
      <Paper sx={{ overflow: 'hidden' }}>
        <Table>
          <TableHead>
            <TableRow sx={{ bgcolor: 'grey.100' }}>
              <TableCell>Name</TableCell>
              <TableCell>Method</TableCell>
              <TableCell>Endpoint</TableCell>
              <TableCell>Group</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredApis.map((api) => (
              <TableRow key={api.api_key} hover>
                <TableCell>
                  <Typography fontWeight="bold">{api.display_name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {api.api_key}
                </Typography>
                </TableCell>
                <TableCell>
                  <Chip 
                    label={api.method} 
                    size="small"
                    color={api.method === 'GET' ? 'success' : api.method === 'POST' ? 'primary' : 'warning'}
                  />
                </TableCell>
                <TableCell sx={{ fontFamily: 'monospace' }}>{api.endpoint}</TableCell>
                <TableCell>{api.api_group}</TableCell>
                <TableCell>
                  <IconButton size="small" onClick={() => handleTest(api)} title="Test">
                    <PlayArrow fontSize="small" />
                  </IconButton>
                  <IconButton size="small" onClick={() => openEditDialog(api)} title="Edit">
                    <Edit fontSize="small" />
                  </IconButton>
                  <IconButton size="small" color="error" onClick={() => handleDelete(api.api_key)} title="Delete">
                    <Delete fontSize="small" />
                  </IconButton>
                  <IconButton 
                                size="small"
                    onClick={() => handleCopyApiCall(api)}
                    title="Copy key"
                  >
                    <ContentCopy fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      {/* Test Result */}
      {testResult && (
        <Paper sx={{ p: 2, mt: 3, bgcolor: 'grey.900', color: 'grey.100' }}>
          <Typography variant="subtitle2" gutterBottom>Test result:</Typography>
          <pre style={{ overflow: 'auto', maxHeight: 300, fontSize: 12 }}>
            {testResult}
          </pre>
          <Button size="small" onClick={() => setTestResult('')} sx={{ mt: 1, color: 'white' }}>
            Close
                            </Button>
          </Paper>
      )}

      {/* Edit/Create Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle sx={{ pb: 0 }}>
          {editingApi ? `Edit API: ${editingApi.display_name}` : 'Add new API'}
        </DialogTitle>
        
        {editingApi && (
          <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 3 }}>
            <Tabs value={dialogTab} onChange={handleDialogTabChange}>
              <Tab icon={<Edit />} iconPosition="start" label="Settings" />
              <Tab icon={<Code />} iconPosition="start" label="Code" />
              <Tab icon={<Terminal />} iconPosition="start" label="Test" />
          </Tabs>
        </Box>
        )}
        
        <DialogContent sx={{ minHeight: 400 }}>
          {/* Tab 0: General Settings */}
          <TabPanel value={dialogTab} index={0}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="API key"
                  value={formData.api_key}
                  onChange={(e) => setFormData({ ...formData, api_key: e.target.value })}
                  disabled={!!editingApi}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="Display name"
                  value={formData.display_name}
                  onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <FormControl fullWidth>
                  <InputLabel>Method</InputLabel>
                  <Select
                    value={formData.method}
                    label="Method"
                    onChange={(e) => setFormData({ ...formData, method: e.target.value })}
                  >
                    <MenuItem value="GET">GET</MenuItem>
                    <MenuItem value="POST">POST</MenuItem>
                    <MenuItem value="PUT">PUT</MenuItem>
                    <MenuItem value="DELETE">DELETE</MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              {isWebhookForm ? (
                <>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <TextField
                      fullWidth label="API Endpoint Slug" value={formData.api_slug}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const clean = raw.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
                        setFormData({ ...formData, api_slug: raw, endpoint: clean ? `/custom-apis/hooks/${clean}` : '/custom-apis/hooks/' });
                      }}
                      placeholder="FirstTest" helperText="Suffix under /custom-apis/hooks/<slug>"
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <TextField fullWidth label="Endpoint Path" value={formData.endpoint} InputProps={{ readOnly: true }} sx={{ '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 13 } }} />
                  </Grid>
                  <Grid size={{ xs: 12 }}>
                    <TextField
                      fullWidth label="Webhook Endpoint URL" value={`${API_BASE_URL}${formData.endpoint || ''}`}
                      InputProps={{
                        readOnly: true,
                        endAdornment: (
                          <IconButton size="small" title="Copy Webhook URL" onClick={() => { navigator.clipboard.writeText(`${API_BASE_URL}${formData.endpoint || ''}`); showToast('Webhook URL copied to clipboard'); }}>
                            <ContentCopy fontSize="small" />
                          </IconButton>
                        ),
                      }}
                      sx={{ '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 13, fontWeight: 600 } }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, md: 4 }}>
                    <FormControl fullWidth>
                      <InputLabel>Authentication</InputLabel>
                      <Select value={formData.auth_type || 'None'} label="Authentication" onChange={(e) => setFormData({ ...formData, auth_type: String(e.target.value) })}>
                        <MenuItem value="None">None</MenuItem>
                        <MenuItem value="API Key (Header)">API Key (Header)</MenuItem>
                        <MenuItem value="Bearer Token">Bearer Token</MenuItem>
                      </Select>
                    </FormControl>
                  </Grid>
                  {formData.auth_type === 'API Key (Header)' && (
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField fullWidth label="Auth Header" value={formData.auth_header} onChange={(e) => setFormData({ ...formData, auth_header: e.target.value })} placeholder="X-API-Key" />
                    </Grid>
                  )}
                  {formData.auth_type !== 'None' && (
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField fullWidth label="Auth Secret / Token" value={formData.auth_secret} onChange={(e) => setFormData({ ...formData, auth_secret: e.target.value })} />
                    </Grid>
                  )}
                </>
              ) : (
                <Grid size={{ xs: 12, md: 8 }}>
                  <TextField fullWidth label="Endpoint" value={formData.endpoint} onChange={(e) => setFormData({ ...formData, endpoint: e.target.value })} placeholder="/api/example" />
                </Grid>
              )}
              <Grid size={{ xs: 12, md: 6 }}>
                <FormControl fullWidth>
                  <InputLabel>Group</InputLabel>
                  <Select
                    value={formData.api_group || 'general'}
                    label="Group"
                    onChange={async (e) => {
                      const val = String(e.target.value);
                      if (val === '__new_group__') {
                        const created = await promptDialog('Enter new API group name:', '');
                        if (created && created.trim()) {
                          const clean = created.trim();
                          if (!groups.includes(clean)) setGroups([...groups, clean]);
                          setFormData({ ...formData, api_group: clean });
                        }
                        return;
                      }
                      setFormData({ ...formData, api_group: val });
                    }}
                  >
                    {Array.from(new Set(['general', 'webhooks', 'flows', 'templates', 'custom', ...groups, ...(formData.api_group ? [formData.api_group] : [])])).map((g) => (
                      <MenuItem key={g} value={g}>{g}</MenuItem>
                    ))}
                    <Divider />
                    <MenuItem value="__new_group__"><em>+ Add new group...</em></MenuItem>
                  </Select>
                </FormControl>
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField
                  fullWidth
                  multiline
                  rows={2}
                  label="Description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                  <Typography variant="subtitle2" color="text.secondary">
                    Payload / Request Schema (JSON)
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => setJsonBuilderTarget('settings_schema')}
                    sx={{ textTransform: 'none', fontFamily: 'monospace', fontWeight: 600, fontSize: 12 }}
                  >
                    fx JSON Structure Builder
                  </Button>
                </Box>
                <TextField
                  fullWidth
                  multiline
                  rows={4}
                  placeholder='{
  "order_id": "string",
  "amount": "number"
}'
                  value={formData.payload_schema}
                  onChange={(e) => setFormData({ ...formData, payload_schema: e.target.value })}
                  sx={{ '& .MuiInputBase-input': { fontFamily: 'Consolas, Monaco, monospace', fontSize: 13 } }}
                />
              </Grid>
              </Grid>
          </TabPanel>
          
          {/* Tab 1: Source Code */}
          <TabPanel value={dialogTab} index={1}>
            {loadingSource ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                <CircularProgress />
                </Box>
            ) : (
            <Box>
                {sourceFilePath && (
                  <Box sx={{ mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Chip 
                      label={sourceFilePath} 
                          size="small"
                      color="primary" 
                      variant="outlined"
                    />
                    <IconButton 
                          size="small"
                      onClick={() => navigator.clipboard.writeText(sourceCode)}
                      title="Copy code"
                    >
                      <ContentCopy fontSize="small" />
                        </IconButton>
                  </Box>
                )}
                <Paper 
                  sx={{ 
                    p: 2, 
                    bgcolor: '#1e1e1e', 
                    color: '#d4d4d4',
                    borderRadius: 1,
                    overflow: 'auto',
                    maxHeight: 400,
                  }}
                >
                  <pre style={{ margin: 0, fontFamily: 'Consolas, Monaco, monospace', fontSize: 13, lineHeight: 1.5 }}>
                    {sourceCode}
                  </pre>
                </Paper>
                <Button 
                  startIcon={<Refresh />} 
                  onClick={() => editingApi && fetchSourceCode(editingApi.api_key)}
                  sx={{ mt: 2 }}
                >
                  Refresh code
                </Button>
            </Box>
          )}
          </TabPanel>

          {/* Tab 2: Test */}
          <TabPanel value={dialogTab} index={2}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {/* Generate Request Button */}
              <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                <Button
                  variant="outlined"
                  startIcon={loadingGenerate ? <CircularProgress size={20} /> : <AutoFixHigh />}
                  onClick={() => editingApi && generateRequest(editingApi.api_key)}
                  disabled={loadingGenerate}
                >
                  Generate Message
                </Button>
                {generatedRequest && (
                    <Chip 
                    label={`${generatedRequest.method} ${generatedRequest.endpoint}`}
                      color="info" 
                    />
                  )}
                </Box>
                
              {/* URL Field */}
                            <TextField
                              fullWidth
                label="URL"
                value={testUrl}
                onChange={(e) => setTestUrl(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <Chip 
                      label={editingApi?.method || 'GET'} 
                              size="small"
                      color={editingApi?.method === 'GET' ? 'success' : 'primary'}
                      sx={{ mr: 1 }}
                    />
                  ),
                }}
              />
              
              {/* Request Body (for POST/PUT/PATCH) */}
              {editingApi && ['POST', 'PUT', 'PATCH'].includes(editingApi.method) && (
                <Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                    <Typography variant="subtitle2">
                      Request Body (JSON):
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => setJsonBuilderTarget('test_body')}
                      sx={{ textTransform: 'none', fontFamily: 'monospace', fontWeight: 600, fontSize: 12 }}
                    >
                      fx JSON Structure Builder
                    </Button>
                  </Box>
                            <TextField
                              fullWidth
                    multiline
                    rows={6}
                    value={testBody}
                    onChange={(e) => setTestBody(e.target.value)}
                    sx={{ 
                      '& .MuiInputBase-input': { 
                        fontFamily: 'Consolas, Monaco, monospace',
                        fontSize: 13,
                      }
                    }}
                  />
                    </Box>
              )}
              
              {/* Generated Code Examples */}
              {generatedRequest && (
            <Box>
                  <Typography variant="subtitle2" gutterBottom>
                    cURL:
                </Typography>
                  <Paper sx={{ p: 1.5, bgcolor: 'grey.100', position: 'relative' }}>
                    <IconButton 
                      size="small" 
                      sx={{ position: 'absolute', top: 4, right: 4 }}
                      onClick={() => navigator.clipboard.writeText(generatedRequest.curl)}
                    >
                      <ContentCopy fontSize="small" />
                    </IconButton>
                    <pre style={{ margin: 0, fontSize: 12, overflow: 'auto' }}>
                      {generatedRequest.curl}
                </pre>
              </Paper>
              
                  <Typography variant="subtitle2" gutterBottom sx={{ mt: 2 }}>
                    JavaScript Fetch:
                  </Typography>
                  <Paper sx={{ p: 1.5, bgcolor: 'grey.100', position: 'relative' }}>
                    <IconButton 
                      size="small" 
                      sx={{ position: 'absolute', top: 4, right: 4 }}
                      onClick={() => navigator.clipboard.writeText(generatedRequest.fetch)}
                    >
                      <ContentCopy fontSize="small" />
                  </IconButton>
                    <pre style={{ margin: 0, fontSize: 12, overflow: 'auto' }}>
                      {generatedRequest.fetch}
                </pre>
              </Paper>
            </Box>
          )}
              
              {/* Execute Button */}
              <Box sx={{ display: 'flex', gap: 2 }}>
          <Button
            variant="contained"
                  color="success"
                  startIcon={loadingTest ? <CircularProgress size={20} color="inherit" /> : <Send />}
                  onClick={executeTest}
                  disabled={loadingTest || !testUrl}
                >
                  Send request
          </Button>
              </Box>
              
              {/* Response */}
              {testResponse && (
                <Box>
                  <Typography variant="subtitle2" gutterBottom>
                    Result:
                </Typography>
                  <Paper 
                    sx={{ 
                      p: 2, 
                      bgcolor: '#1e1e1e', 
                      color: '#4ec9b0',
                      borderRadius: 1,
                      overflow: 'auto',
                      maxHeight: 300,
                    }}
                  >
                    <pre style={{ margin: 0, fontFamily: 'Consolas, Monaco, monospace', fontSize: 12 }}>
                      {testResponse}
                    </pre>
                  </Paper>
                </Box>
              )}
            </Box>
          </TabPanel>
            </DialogContent>
            
            <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          {dialogTab === 0 && (
            <Button variant="contained" onClick={handleSave} startIcon={<Save />}>
              Save
              </Button>
          )}
        </DialogActions>
      </Dialog>
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleteTarget?.submitting && setDeleteTarget(null)}
        maxWidth="sm"
        fullWidth
        PaperProps={{
          sx: {
            bgcolor: '#ffffff',
            color: '#0f172a',
            borderRadius: 3,
            border: '1px solid #e2e8f0',
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.18)',
          },
        }}
      >
        {deleteTarget && (
          <>
            <DialogTitle sx={{ pb: 1.75, borderBottom: '1px solid #e2e8f0' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Box>
                  <Typography sx={{ fontSize: 17, fontWeight: 700, color: '#0f172a' }}>
                    Remove or Snooze Endpoint
                  </Typography>
                  <Typography sx={{ fontSize: 12.5, color: '#64748b', mt: 0.25 }}>
                    Review dependent workflows before taking action
                  </Typography>
                </Box>
                <Chip
                  label={deleteTarget.api.method}
                  size="small"
                  color={deleteTarget.api.method === 'GET' ? 'success' : deleteTarget.api.method === 'POST' ? 'primary' : 'warning'}
                  sx={{ fontWeight: 700, fontSize: 11 }}
                />
              </Box>
              <Box sx={{ mt: 1.5, p: 1.4, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#0f172a' }}>
                  {deleteTarget.api.display_name || deleteTarget.api.api_key}
                </Typography>
                <Typography sx={{ fontSize: 12, fontFamily: 'monospace', color: '#2563eb', mt: 0.25 }}>
                  {deleteTarget.api.endpoint || deleteTarget.api.api_key}
                </Typography>
              </Box>
            </DialogTitle>

            <DialogContent sx={{ pt: 2.25 }}>
              {deleteTarget.loading ? (
                <Box sx={{ py: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}>
                  <CircularProgress size={20} />
                  <Typography sx={{ fontSize: 13, color: '#64748b' }}>Scanning workflows for dependencies...</Typography>
                </Box>
              ) : deleteTarget.workflows.length > 0 ? (
                <Box sx={{ mb: 2.25 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, color: '#b45309' }}>
                      Affected Workflows ({deleteTarget.workflows.length})
                    </Typography>
                    <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>
                      Will stop triggering if deleted
                    </Typography>
                  </Box>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 200, overflowY: 'auto' }}>
                    {deleteTarget.workflows.map((wf) => (
                      <Box
                        key={wf.flow_id}
                        sx={{
                          p: 1.25, borderRadius: 2, bgcolor: '#fffbeb',
                          border: '1px solid #fde68a',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5,
                        }}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }} noWrap>
                            {wf.flow_name}
                          </Typography>
                          <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>
                            Workflow ID #{wf.flow_id}
                          </Typography>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {wf.roles.map((role) => (
                            <Chip
                              key={role}
                              label={role}
                              size="small"
                              sx={{ height: 22, fontSize: 11, fontWeight: 600, bgcolor: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}
                            />
                          ))}
                        </Box>
                      </Box>
                    ))}
                  </Box>
                </Box>
              ) : (
                <Box sx={{ p: 1.5, mb: 2, borderRadius: 2, bgcolor: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#065f46' }}>
                    No active workflows depend on this endpoint. Safe to delete.
                  </Typography>
                </Box>
              )}

              <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                  <Box>
                    <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                      Prefer a safe pause? Snooze instead
                    </Typography>
                    <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>
                      Keeps workflow links intact while temporarily disabling incoming calls
                    </Typography>
                  </Box>
                  <FormControl size="small" sx={{ minWidth: 150 }}>
                    <Select
                      value={deleteTarget.snoozeMinutes}
                      onChange={(e) => setDeleteTarget((prev) => prev ? { ...prev, snoozeMinutes: Number(e.target.value) } : null)}
                      sx={{ bgcolor: '#ffffff', color: '#0f172a', fontSize: 12.5, borderRadius: 1.5 }}
                    >
                      <MenuItem value={60}>Snooze 1 Hour</MenuItem>
                      <MenuItem value={1440}>Snooze 24 Hours</MenuItem>
                      <MenuItem value={0}>Pause Indefinitely</MenuItem>
                    </Select>
                  </FormControl>
                </Box>
              </Box>
            </DialogContent>

            <DialogActions sx={{ px: 3, py: 2, bgcolor: '#f8fafc', borderTop: '1px solid #e2e8f0', justifyContent: 'space-between' }}>
              <Button
                onClick={() => setDeleteTarget(null)}
                disabled={deleteTarget.submitting}
                sx={{ color: '#475569', textTransform: 'none', fontWeight: 600 }}
              >
                Cancel
              </Button>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  variant="outlined"
                  onClick={confirmSnoozeApi}
                  disabled={deleteTarget.submitting || deleteTarget.loading}
                  sx={{
                    textTransform: 'none', fontWeight: 700, borderRadius: 1.5,
                    color: '#2563eb', borderColor: '#93c5fd', bgcolor: '#eff6ff',
                    '&:hover': { bgcolor: '#dbeafe', borderColor: '#3b82f6' },
                  }}
                >
                  Snooze Endpoint
                </Button>
                <Button
                  variant="contained"
                  color="error"
                  onClick={confirmPermanentDelete}
                  disabled={deleteTarget.submitting || deleteTarget.loading}
                  sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 1.5 }}
                >
                  {deleteTarget.submitting ? 'Working...' : 'Delete Permanently'}
                </Button>
              </Box>
            </DialogActions>
          </>
        )}
      </Dialog>

      <JsonStructureBuilderDialog
        open={Boolean(jsonBuilderTarget)}
        initialJson={jsonBuilderTarget === 'test_body' ? (testBody || formData.payload_schema || '{}') : (formData.payload_schema || '{}')}
        title={jsonBuilderTarget === 'test_body' ? 'Request Body ? JSON Structure Builder' : 'Payload Schema ? JSON Structure Builder'}
        onClose={() => setJsonBuilderTarget(null)}
        onApply={(formatted) => {
          if (jsonBuilderTarget === 'test_body') {
            setTestBody(formatted);
          } else if (jsonBuilderTarget === 'settings_schema') {
            setFormData((prev) => ({ ...prev, payload_schema: formatted }));
          }
        }}
      />
    </Box>
  );
}
