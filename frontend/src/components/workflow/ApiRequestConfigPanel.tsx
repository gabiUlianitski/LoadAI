/**
 * Custom API Request Configuration Panel
 * Supports both Internal (System) APIs and External HTTP requests
 */
import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  TextField,
  Select,
  MenuItem,
  FormControl,
  Switch,
  Tabs,
  Tab,
  Button,
  IconButton,
  Paper,
  Chip,
  Divider,
  CircularProgress,
} from '@mui/material';
import {
  Close as CloseIcon,
  Save as SaveIcon,
  Refresh as RefreshIcon,
  Delete as DeleteIcon,
  Add as AddIcon,
} from '@mui/icons-material';

import { API_BASE_URL as API_BASE } from '../../config';

interface ApiRequestConfigPanelProps {
  initialConfig?: Record<string, any>;
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
}

interface ApiInfo {
  api_key: string;
  name: string;
  endpoint: string;
  method: string;
  group?: string;
}

interface ApiField {
  name: string;
  type?: string;
}

interface OutputMapping {
  field: string;
  variable: string;
}

// Common input styles
const inputSx = {
  '& .MuiOutlinedInput-root': {
    bgcolor: '#2a2a42',
    color: '#ffffff',
    '& fieldset': { borderColor: '#4a4a6a' },
    '&:hover fieldset': { borderColor: '#6366f1' },
    '&.Mui-focused fieldset': { borderColor: '#8b5cf6' },
  },
  '& .MuiInputLabel-root': {
    color: '#a0a0c0',
    '&.Mui-focused': { color: '#8b5cf6' },
  },
  '& .MuiSelect-icon': { color: '#a0a0c0' },
};

const selectMenuProps = {
  PaperProps: {
    sx: {
      bgcolor: '#2a2a42',
      border: '1px solid #4a4a6a',
      maxHeight: 300,
      '& .MuiMenuItem-root': {
        color: '#e0e0e0',
        '&:hover': { bgcolor: '#3a3a5a' },
        '&.Mui-selected': {
          bgcolor: '#4a4a6a',
          '&:hover': { bgcolor: '#5a5a7a' },
        },
      },
    },
  },
};

export const ApiRequestConfigPanel: React.FC<ApiRequestConfigPanelProps> = ({
  initialConfig = {},
  onSave,
  onClose,
}) => {
  // Mode: 'internal' or 'external'
  const [mode, setMode] = useState<'internal' | 'external'>(
    initialConfig.api_mode === 'External API' ? 'external' : 'internal'
  );
  
  // External API tab
  const [externalTab, setExternalTab] = useState(0);
  
  // Internal API state
  const [availableApis, setAvailableApis] = useState<ApiInfo[]>([]);
  const [selectedApiKey, setSelectedApiKey] = useState<string>(initialConfig.internal_api_key || '');
  const [apiFields, setApiFields] = useState<ApiField[]>([]);
  const [outputVariable, setOutputVariable] = useState<string>(initialConfig.output_variable || 'result');
  const [outputMappings, setOutputMappings] = useState<OutputMapping[]>(
    initialConfig.output_mappings || [{ field: '', variable: '' }]
  );
  const [loadingFields, setLoadingFields] = useState(false);
  const [params, setParams] = useState<Record<string, string>>(initialConfig.params || {});
  const [body, setBody] = useState<string>(initialConfig.body || '{}');
  
  // External API state
  const [externalUrl, setExternalUrl] = useState<string>(initialConfig.url || '');
  const [externalMethod, setExternalMethod] = useState<string>(initialConfig.method || 'GET');
  const [externalHeaders, setExternalHeaders] = useState<string>(
    initialConfig.headers || '{\n  "Content-Type": "application/json"\n}'
  );
  const [externalBody, setExternalBody] = useState<string>(initialConfig.external_body || '');
  const [authType, setAuthType] = useState<string>(initialConfig.auth_type || 'None');
  const [authToken, setAuthToken] = useState<string>(initialConfig.auth_token || '');
  const [authHeader, setAuthHeader] = useState<string>(initialConfig.auth_header || 'Authorization');
  const [timeoutValue, setTimeoutValue] = useState<number>(initialConfig.timeout || 30);
  const [retries, setRetries] = useState<number>(initialConfig.retries || 3);
  const [followRedirects, setFollowRedirects] = useState<boolean>(initialConfig.follow_redirects ?? true);
  
  // Fetch available APIs
  useEffect(() => {
    fetchApis();
  }, []);
  
  // Fetch fields when API is selected
  useEffect(() => {
    if (selectedApiKey && mode === 'internal') {
      fetchApiFields(selectedApiKey);
    }
  }, [selectedApiKey, mode]);
  
  const fetchApis = async () => {
    try {
      const response = await fetch(`${API_BASE}/custom-apis`);
      const data = await response.json();
      setAvailableApis(data);
    } catch (error) {
      console.error('Failed to fetch APIs:', error);
    }
  };
  
  const fetchApiFields = async (apiKey: string) => {
    setLoadingFields(true);
    try {
      const response = await fetch(`${API_BASE}/custom-apis/${apiKey}/fields`);
      const data = await response.json();
      setApiFields(data.fields || []);
    } catch (error) {
      console.error('Failed to fetch API fields:', error);
      setApiFields([]);
    } finally {
      setLoadingFields(false);
    }
  };
  
  const selectedApi = availableApis.find(a => a.api_key === selectedApiKey);
  
  const handleAddMapping = () => {
    setOutputMappings([...outputMappings, { field: '', variable: '' }]);
  };
  
  const handleRemoveMapping = (index: number) => {
    setOutputMappings(outputMappings.filter((_, i) => i !== index));
  };
  
  const handleMappingChange = (index: number, key: 'field' | 'variable', value: string) => {
    const updated = [...outputMappings];
    updated[index][key] = value;
    setOutputMappings(updated);
  };
  
  const handleSave = () => {
    const config: Record<string, any> = {
      api_mode: mode === 'internal' ? 'Internal API' : 'External API',
    };
    
    if (mode === 'internal') {
      config.internal_api_key = selectedApiKey;
      config.output_variable = outputVariable;
      config.output_mappings = outputMappings.filter(m => m.field && m.variable);
      config.params = params;
      config.body = body;
    } else {
      config.url = externalUrl;
      config.method = externalMethod;
      config.headers = externalHeaders;
      config.external_body = externalBody;
      config.auth_type = authType;
      config.auth_token = authToken;
      config.auth_header = authHeader;
      config.timeout = timeoutValue;
      config.retries = retries;
      config.follow_redirects = followRedirects;
    }
    
    onSave(config);
    onClose();
  };
  
  return (
    <Paper
      elevation={24}
      sx={{
        width: '100%',
        maxWidth: 800,
        height: 'auto',
        minHeight: 650,
        maxHeight: '95vh',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: '#1e1e32',
        border: '1px solid #4a4a6a',
        borderRadius: 3,
        overflow: 'hidden',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          p: 2.5,
          borderBottom: '1px solid #3a3a5a',
          background: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: 2,
              background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
            }}
          >
            🌐
          </Box>
          <Box>
            <Typography sx={{ fontSize: 18, fontWeight: 600, color: '#ffffff' }}>
              Configure API Request
            </Typography>
            <Typography sx={{ fontSize: 13, color: '#9090b0' }}>
              {mode === 'internal' ? 'System API' : 'External HTTP Request'}
            </Typography>
          </Box>
        </Box>
        <IconButton
          onClick={onClose}
          sx={{
            color: '#9090b0',
            '&:hover': { color: '#ef4444', bgcolor: 'rgba(239, 68, 68, 0.1)' },
          }}
        >
          <CloseIcon />
        </IconButton>
      </Box>
      
      {/* Mode Selection */}
      <Box sx={{ display: 'flex', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a' }}>
        <Box
          onClick={() => setMode('internal')}
          sx={{
            flex: 1,
            py: 1.5,
            px: 3,
            textAlign: 'center',
            cursor: 'pointer',
            bgcolor: mode === 'internal' ? '#3a3a5a' : 'transparent',
            borderBottom: mode === 'internal' ? '3px solid #8b5cf6' : '3px solid transparent',
            transition: 'all 0.2s',
            '&:hover': { bgcolor: '#3a3a5a' },
          }}
        >
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'internal' ? '#ffffff' : '#8080a0' }}>
            🏠 Internal API
          </Typography>
          <Typography sx={{ fontSize: 11, color: '#7070a0' }}>
            System registered APIs
          </Typography>
        </Box>
        <Box
          onClick={() => setMode('external')}
          sx={{
            flex: 1,
            py: 1.5,
            px: 3,
            textAlign: 'center',
            cursor: 'pointer',
            bgcolor: mode === 'external' ? '#3a3a5a' : 'transparent',
            borderBottom: mode === 'external' ? '3px solid #8b5cf6' : '3px solid transparent',
            transition: 'all 0.2s',
            '&:hover': { bgcolor: '#3a3a5a' },
          }}
        >
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'external' ? '#ffffff' : '#8080a0' }}>
            🌍 External API
          </Typography>
          <Typography sx={{ fontSize: 11, color: '#7070a0' }}>
            Custom HTTP requests
          </Typography>
        </Box>
      </Box>
      
      {/* Content */}
      <Box sx={{ flex: 1, minHeight: 450, overflow: 'auto', p: 3 }}>
        {mode === 'internal' ? (
          /* Internal API Mode */
          <Box>
            {/* API Selection */}
            <Box sx={{ mb: 3 }}>
              <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1, fontWeight: 500 }}>
                Select API
              </Typography>
              <FormControl fullWidth size="small">
                <Select
                  value={selectedApiKey}
                  onChange={(e) => setSelectedApiKey(e.target.value)}
                  displayEmpty
                  sx={inputSx}
                  MenuProps={selectMenuProps}
                >
                  <MenuItem value="" disabled>
                    <em>Choose an API...</em>
                  </MenuItem>
                  {availableApis.map((api) => (
                    <MenuItem key={api.api_key} value={api.api_key}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
                        <Chip
                          label={api.method}
                          size="small"
                          sx={{
                            fontSize: 10,
                            height: 20,
                            bgcolor: api.method === 'GET' ? '#22c55e' :
                                    api.method === 'POST' ? '#3b82f6' :
                                    api.method === 'PUT' ? '#f59e0b' :
                                    api.method === 'DELETE' ? '#ef4444' : '#6b7280',
                            color: '#fff',
                          }}
                        />
                        <Typography sx={{ fontSize: 13 }}>{api.name}</Typography>
                        <Typography sx={{ fontSize: 11, color: '#7070a0', ml: 'auto' }}>
                          {api.endpoint}
                        </Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
            
            {selectedApi && (
              <>
                {/* API Info */}
                <Box sx={{ mb: 3, p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3a3a5a' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                    <Chip
                      label={selectedApi.method}
                      size="small"
                      sx={{
                        bgcolor: selectedApi.method === 'GET' ? '#22c55e' :
                                selectedApi.method === 'POST' ? '#3b82f6' :
                                selectedApi.method === 'PUT' ? '#f59e0b' : '#ef4444',
                        color: '#fff',
                      }}
                    />
                    <Typography sx={{ fontSize: 14, fontWeight: 600, color: '#ffffff' }}>
                      {selectedApi.name}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontSize: 12, color: '#9090b0', fontFamily: 'monospace' }}>
                    {selectedApi.endpoint}
                  </Typography>
                </Box>
                
                {/* Load Fields Button */}
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={loadingFields ? <CircularProgress size={16} /> : <RefreshIcon />}
                  onClick={() => fetchApiFields(selectedApiKey)}
                  disabled={loadingFields}
                  sx={{
                    mb: 3,
                    color: '#8b5cf6',
                    borderColor: '#8b5cf6',
                    '&:hover': { borderColor: '#a78bfa', bgcolor: 'rgba(139, 92, 246, 0.1)' },
                  }}
                >
                  {loadingFields ? 'Loading...' : 'Load API Fields'}
                </Button>
                
                <Divider sx={{ borderColor: '#3a3a5a', my: 2 }} />
                
                {/* Output Variable */}
                <Box sx={{ mb: 3 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1, fontWeight: 500 }}>
                    Output Variable Name
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    value={outputVariable}
                    onChange={(e) => setOutputVariable(e.target.value)}
                    placeholder="result"
                    sx={inputSx}
                  />
                  <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                    Access this in other components as {'{{' + outputVariable + '}}'}
                  </Typography>
                </Box>
                
                {/* Output Mappings */}
                <Box sx={{ mb: 2 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1.5, fontWeight: 500 }}>
                    Map Results to Variables
                  </Typography>
                  
                  {outputMappings.map((mapping, index) => (
                    <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'center' }}>
                      <FormControl size="small" sx={{ flex: 1 }}>
                        <Select
                          value={mapping.field}
                          onChange={(e) => handleMappingChange(index, 'field', e.target.value)}
                          displayEmpty
                          sx={inputSx}
                          MenuProps={selectMenuProps}
                        >
                          <MenuItem value="" disabled>Field from API</MenuItem>
                          {apiFields.map((field) => (
                            <MenuItem key={field.name} value={field.name}>
                              {field.name}
                            </MenuItem>
                          ))}
                        </Select>
                      </FormControl>
                      
                      <Typography sx={{ color: '#6070a0' }}>→</Typography>
                      
                      <FormControl size="small" sx={{ flex: 1 }}>
                        <TextField
                          size="small"
                          value={mapping.variable}
                          onChange={(e) => handleMappingChange(index, 'variable', e.target.value)}
                          placeholder="Variable name"
                          sx={inputSx}
                        />
                      </FormControl>
                      
                      <IconButton
                        size="small"
                        onClick={() => handleRemoveMapping(index)}
                        sx={{ color: '#ef4444' }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  ))}
                  
                  <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={handleAddMapping}
                    sx={{ color: '#8b5cf6', mt: 1 }}
                  >
                    Add Mapping
                  </Button>
                </Box>
              </>
            )}
          </Box>
        ) : (
          /* External API Mode */
          <Box>
            {/* Sub-tabs for External API */}
            <Tabs
              value={externalTab}
              onChange={(_, v) => setExternalTab(v)}
              sx={{
                mb: 3,
                '& .MuiTab-root': {
                  color: '#8080a0',
                  fontWeight: 500,
                  fontSize: 13,
                  textTransform: 'none',
                  minHeight: 40,
                  '&.Mui-selected': { color: '#ffffff' },
                },
                '& .MuiTabs-indicator': {
                  backgroundColor: '#8b5cf6',
                  height: 2,
                },
              }}
            >
              <Tab label="Basic" />
              <Tab label="Auth" />
              <Tab label="Advanced" />
            </Tabs>
            
            {/* Basic Tab */}
            {externalTab === 0 && (
              <Box>
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    URL <span style={{ color: '#ef4444' }}>*</span>
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://api.example.com/data"
                    sx={inputSx}
                  />
                </Box>
                
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Method
                  </Typography>
                  <FormControl fullWidth size="small">
                    <Select
                      value={externalMethod}
                      onChange={(e) => setExternalMethod(e.target.value)}
                      sx={inputSx}
                      MenuProps={selectMenuProps}
                    >
                      {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => (
                        <MenuItem key={m} value={m}>{m}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Box>
                
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Headers (JSON)
                  </Typography>
                  <TextField
                    fullWidth
                    multiline
                    rows={3}
                    value={externalHeaders}
                    onChange={(e) => setExternalHeaders(e.target.value)}
                    sx={{
                      ...inputSx,
                      '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12 },
                    }}
                  />
                </Box>
                
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Body (JSON)
                  </Typography>
                  <TextField
                    fullWidth
                    multiline
                    rows={4}
                    value={externalBody}
                    onChange={(e) => setExternalBody(e.target.value)}
                    placeholder='{\n  "key": "value"\n}'
                    sx={{
                      ...inputSx,
                      '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12 },
                    }}
                  />
                  <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                    Request body for POST/PUT/PATCH
                  </Typography>
                </Box>
              </Box>
            )}
            
            {/* Auth Tab */}
            {externalTab === 1 && (
              <Box>
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Auth Type
                  </Typography>
                  <FormControl fullWidth size="small">
                    <Select
                      value={authType}
                      onChange={(e) => setAuthType(e.target.value)}
                      sx={inputSx}
                      MenuProps={selectMenuProps}
                    >
                      {['None', 'Bearer Token', 'API Key', 'Basic Auth'].map(t => (
                        <MenuItem key={t} value={t}>{t}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Box>
                
                {authType !== 'None' && (
                  <>
                    <Box sx={{ mb: 2.5 }}>
                      <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                        Token/Key
                      </Typography>
                      <TextField
                        fullWidth
                        size="small"
                        type="password"
                        value={authToken}
                        onChange={(e) => setAuthToken(e.target.value)}
                        placeholder="Your API key or token"
                        sx={inputSx}
                      />
                    </Box>
                    
                    <Box sx={{ mb: 2.5 }}>
                      <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                        Auth Header Name
                      </Typography>
                      <TextField
                        fullWidth
                        size="small"
                        value={authHeader}
                        onChange={(e) => setAuthHeader(e.target.value)}
                        placeholder="X-API-Key"
                        sx={inputSx}
                      />
                    </Box>
                  </>
                )}
              </Box>
            )}
            
            {/* Advanced Tab */}
            {externalTab === 2 && (
              <Box>
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Timeout (seconds)
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    value={timeoutValue}
                    onChange={(e) => setTimeoutValue(parseInt(e.target.value) || 30)}
                    sx={inputSx}
                  />
                </Box>
                
                <Box sx={{ mb: 2.5 }}>
                  <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
                    Retries
                  </Typography>
                  <TextField
                    fullWidth
                    size="small"
                    type="number"
                    value={retries}
                    onChange={(e) => setRetries(parseInt(e.target.value) || 0)}
                    sx={inputSx}
                  />
                </Box>
                
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                  <Box>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>
                      Follow Redirects
                    </Typography>
                  </Box>
                  <Switch
                    checked={followRedirects}
                    onChange={(e) => setFollowRedirects(e.target.checked)}
                    sx={{
                      '& .MuiSwitch-switchBase.Mui-checked': { color: '#8b5cf6' },
                      '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#6366f1' },
                    }}
                  />
                </Box>
              </Box>
            )}
          </Box>
        )}
      </Box>
      
      {/* Footer */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'flex-start',
          gap: 1.5,
          p: 2.5,
          borderTop: '1px solid #3a3a5a',
          bgcolor: '#252540',
        }}
      >
        <Button
          variant="contained"
          startIcon={<SaveIcon />}
          onClick={handleSave}
          sx={{
            px: 3,
            py: 1,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            fontWeight: 600,
            textTransform: 'none',
            boxShadow: '0 4px 12px rgba(99, 102, 241, 0.3)',
            '&:hover': { background: 'linear-gradient(135deg, #5558e8, #7c4fe0)' },
          }}
        >
          Save Configuration
        </Button>
        <Button
          variant="outlined"
          onClick={onClose}
          sx={{
            px: 3,
            py: 1,
            color: '#a0a0c0',
            borderColor: '#4a4a6a',
            textTransform: 'none',
            '&:hover': { borderColor: '#6a6a8a', bgcolor: 'rgba(100, 100, 140, 0.1)' },
          }}
        >
          Cancel
        </Button>
      </Box>
    </Paper>
  );
};

export default ApiRequestConfigPanel;

