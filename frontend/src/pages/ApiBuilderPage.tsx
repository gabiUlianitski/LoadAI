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

  // Form state
  const [formData, setFormData] = useState({
    api_key: '',
    display_name: '',
    method: 'GET',
    endpoint: '',
    api_group: '',
    description: '',
  });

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
      
      const response = await fetch(url, {
        method: editingApi ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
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
    if (!await confirmDialog(`Delete the API "${apiKey}"?`)) return;
    
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        await fetchApis();
      }
    } catch (error) {
      console.error('Error deleting API:', error);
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
    setFormData({
      api_key: '',
      display_name: '',
      method: 'GET',
      endpoint: '',
      api_group: '',
      description: '',
    });
    setEditingApi(null);
    setDialogTab(0);
    setSourceCode('');
    setGeneratedRequest(null);
    setTestBody('');
    setTestUrl('');
    setTestResponse('');
  };

  const openEditDialog = (api: ApiItem) => {
    setEditingApi(api);
    setFormData({
      api_key: api.api_key,
      display_name: api.display_name,
      method: api.method,
      endpoint: api.endpoint || '',
      api_group: api.api_group || '',
      description: api.description || '',
    });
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
              <Grid size={{ xs: 12, md: 8 }}>
                <TextField
                  fullWidth
                  label="Endpoint"
                  value={formData.endpoint}
                  onChange={(e) => setFormData({ ...formData, endpoint: e.target.value })}
                  placeholder="/api/example"
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="Group"
                  value={formData.api_group}
                  onChange={(e) => setFormData({ ...formData, api_group: e.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField
                  fullWidth
                  multiline
                  rows={3}
                  label="Description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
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
                  <Typography variant="subtitle2" gutterBottom>
                    Request Body (JSON):
                  </Typography>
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
    </Box>
  );
}
