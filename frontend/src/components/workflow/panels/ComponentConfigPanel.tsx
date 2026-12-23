import { API_BASE_URL } from '../../../config';
/**
 * Dynamic Component Configuration Panel
 * Renders configuration form based on component schema
 */
import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  TextField,
  Select,
  MenuItem,
  FormControl,
  FormControlLabel,
  InputLabel,
  Switch,
  Tabs,
  Tab,
  Button,
  IconButton,
  Paper,
  Alert,
  Chip,
  CircularProgress,
  Divider,
} from '@mui/material';
import { Close as CloseIcon, Check as CheckIcon, Refresh, Delete, Language as LanguageIcon, Search } from '@mui/icons-material';
import { ComponentConfig, ConfigField } from '../types';
import { getComponent } from '../index';
import { StartScheduleTab } from './StartScheduleTab';

interface ComponentConfigPanelProps {
  componentType: string;
  initialConfig?: Record<string, any>;
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
}

// Common input styles - brighter and more visible
const inputSx = {
  mb: 2.5,
  '& .MuiOutlinedInput-root': {
    bgcolor: '#2a2a42',
    color: '#ffffff',
    '& fieldset': {
      borderColor: '#4a4a6a',
    },
    '&:hover fieldset': {
      borderColor: '#6366f1',
    },
    '&.Mui-focused fieldset': {
      borderColor: '#8b5cf6',
    },
  },
  '& .MuiInputLabel-root': {
    color: '#a0a0c0',
    '&.Mui-focused': {
      color: '#8b5cf6',
    },
  },
  '& .MuiFormHelperText-root': {
    color: '#8080a0',
    mt: 0.5,
  },
};

const selectMenuProps = {
  PaperProps: {
    sx: {
      bgcolor: '#2a2a42',
      border: '1px solid #4a4a6a',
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

const FirecrawlLogo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M12.5 2.2C12.5 2.2 17.8 6.4 17.8 12.1C17.8 15.6 15.3 18.4 12 18.4C8.7 18.4 6.2 15.6 6.2 12.1C6.2 10.2 7.1 8.3 8.1 7.1C8.1 7.1 8.2 9.2 9.6 9.6C9.1 7.1 10.6 4.1 12.5 2.2Z" fill="#FB923C" stroke="#FFF7ED" strokeWidth="1.3" strokeLinejoin="round"/>
    <path d="M12.1 10.4C12.1 10.4 14.3 12.2 14.3 14.4C14.3 15.8 13.2 16.9 11.9 16.9C10.6 16.9 9.6 15.8 9.6 14.4C9.6 13.4 10.3 12.2 12.1 10.4Z" fill="#FEF08A"/>
    <path d="M4.2 13.5H6.3M17.7 13.5H19.8M5.2 17.5L7.1 16.3M18.8 17.5L16.9 16.3M7.5 20.6L9.1 18.4M16.5 20.6L14.9 18.4" stroke="#FDBA74" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

const ChromeExtLogo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d="M13 3a2 2 0 0 1 2 2v1h3a2 2 0 0 1 2 2v3h-1a2 2 0 0 0 0 4h1v3a2 2 0 0 1-2 2h-3v-1a2 2 0 0 0-4 0v1H8a2 2 0 0 1-2-2v-3h1a2 2 0 0 0 0-4H6V8a2 2 0 0 1 2-2h3V5a2 2 0 0 1 2-2Z" fill="#38BDF8" fillOpacity="0.25" stroke="#BAE6FD" strokeWidth="1.5" strokeLinejoin="round"/>
    <circle cx="13" cy="12" r="2.2" fill="#E0F2FE"/>
  </svg>
);

const WebAgentLogo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <rect x="4" y="6" width="16" height="12" rx="3.5" fill="#34D399" fillOpacity="0.25" stroke="#A7F3D0" strokeWidth="1.5"/>
    <path d="M12 3v3M9 12h.01M15 12h.01" stroke="#ECFDF5" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M9.5 15c.8.7 4.2.7 5 0" stroke="#6EE7B7" strokeWidth="1.4" strokeLinecap="round"/>
  </svg>
);

const SearchApiLogo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <circle cx="10.5" cy="10.5" r="5.8" fill="#818CF8" fillOpacity="0.28" stroke="#E0E7FF" strokeWidth="1.6"/>
    <path d="M15 15l4.8 4.8" stroke="#C7D2FE" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M10.5 7.8v5.4M7.8 10.5h5.4" stroke="#FDE047" strokeWidth="1.3" strokeLinecap="round"/>
  </svg>
);

export const ComponentConfigPanel: React.FC<ComponentConfigPanelProps> = ({
  componentType,
  initialConfig = {},
  onSave,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState(0);
  const [config, setConfig] = useState<Record<string, any>>({});
  const [availableApis, setAvailableApis] = useState<any[]>([]);
  const [loadingApis, setLoadingApis] = useState(false);
  const [apiFields, setApiFields] = useState<string[]>([]);
  const [loadingFields, setLoadingFields] = useState(false);
  const [sampling, setSampling] = useState(false);
  const [sampleResult, setSampleResult] = useState<{ ok: boolean; message: string; fields: string[]; preview?: Record<string, any> } | null>(null);

  const isSampleSupported = componentType === 'firecrawl' || componentType === 'searchapi';

  const handleFetchSample = async () => {
    setSampling(true);
    setSampleResult(null);
    try {
      const sampleCfg = { ...config };
      if (componentType === 'firecrawl' && !String(sampleCfg.url || '').trim()) {
        sampleCfg.url = 'https://example.com';
      }
      if (componentType === 'searchapi' && !String(sampleCfg.query || '').trim()) {
        sampleCfg.query = 'PostgreSQL vector database';
      }
      const res = await fetch(`${API_BASE_URL}/workflow-components/${componentType}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ component_type: componentType, inputs: {}, config: sampleCfg }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setSampleResult({ ok: false, message: json.error || json.detail || 'Sample fetch failed.', fields: [] });
        return;
      }
      const data = json.data || {};
      const recordObj = (Array.isArray(data.records) && data.records.length > 0 && typeof data.records[0] === 'object')
        ? { ...data, ...data.records[0] }
        : data;
      const detectedKeys = Object.keys(recordObj).filter((k) => k !== 'records');
      const parsedFields = detectedKeys.map((k) => {
        const val = recordObj[k];
        const t = Array.isArray(val) ? 'array' : val !== null && typeof val === 'object' ? 'object' : typeof val;
        return {
          name: k,
          type: t,
          sample: val !== null && val !== undefined ? String(typeof val === 'object' ? JSON.stringify(val) : val).slice(0, 80) : '',
        };
      });
      setConfig((prev) => ({
        ...prev,
        output_fields: detectedKeys,
        parsed_fields: parsedFields,
        selected_fields: detectedKeys,
      }));
      setSampleResult({
        ok: true,
        message: `Detected ${detectedKeys.length} output fields (${data.provider || componentType})`,
        fields: detectedKeys,
        preview: recordObj,
      });
    } catch (err: any) {
      setSampleResult({ ok: false, message: err?.message || 'Network error while fetching sample.', fields: [] });
    } finally {
      setSampling(false);
    }
  };
  
  const componentSchema = getComponent(componentType);
  
  // Load available APIs for api-request component
  useEffect(() => {
    if (componentType === 'api-request') {
      fetchAvailableApis();
    }
  }, [componentType]);
  
  const fetchAvailableApis = async () => {
    setLoadingApis(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis`);
      if (response.ok) {
        const data = await response.json();
        setAvailableApis(data);
      }
    } catch (err) {
      console.error('Failed to fetch APIs:', err);
    } finally {
      setLoadingApis(false);
    }
  };
  
  const fetchApiFields = async (apiKey: string) => {
    setLoadingFields(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/fields`);
      if (response.ok) {
        const data = await response.json();
        setApiFields(data.fields || []);
      }
    } catch (err) {
      console.error('Failed to fetch API fields:', err);
      setApiFields(['data', 'result', 'id', 'name', 'status', 'message']);
    } finally {
      setLoadingFields(false);
    }
  };
  
  useEffect(() => {
    if (componentSchema) {
      // Initialize with defaults and initial config
      const defaults: Record<string, any> = {};
      componentSchema.fields.forEach(field => {
        if (field.default !== undefined) {
          defaults[field.name] = field.default;
        }
      });
      setConfig({ ...defaults, ...initialConfig });
    }
  }, [componentType, initialConfig, componentSchema]);
  
  if (!componentSchema) {
    return (

      <Box sx={{ p: 3 }}>
        <Alert severity="error">Component type "{componentType}" not found</Alert>
      </Box>
    );
  }
  
  const handleFieldChange = (fieldName: string, value: any) => {
    setConfig(prev => ({ ...prev, [fieldName]: value }));
    
    // When internal API is selected, load its fields
    if (fieldName === 'internal_api_key' && value) {
      fetchApiFields(value);
    }
  };
  
  const handleSave = () => {
    onSave(config);
    onClose();
  };
  
  // Special handling for API Request component with Internal/External modes
  const isApiRequest = componentType === 'api-request';
  const apiMode = config.api_mode || 'Internal API';
  
  // Filter tabs based on api_mode for api-request component
  let visibleTabs = componentSchema.tabs || [{ id: 'basic', label: 'Basic' }];
  
  if (isApiRequest) {
    if (apiMode === 'Internal API') {
      visibleTabs = [
        { id: 'type', label: 'API type' },
        { id: 'internal', label: 'Internal API settings' },
      ];
    } else {
      visibleTabs = [
        { id: 'type', label: 'API type' },
        { id: 'external_basic', label: 'Basic' },
        { id: 'external_auth', label: 'Auth' },
        { id: 'external_advanced', label: 'Advanced' },
      ];
    }
  }
  
  // Group fields by tab
  const fieldsByTab: Record<string, ConfigField[]> = {};
  componentSchema.fields.forEach(field => {
    const tab = field.tab || 'basic';
    if (!fieldsByTab[tab]) {
      fieldsByTab[tab] = [];
    }
    fieldsByTab[tab].push(field);
  });
  
  const renderInternalApiSelector = () => {
    if (!isApiRequest || apiMode !== 'Internal API') return null;
    
    return (
      <Box>
        {/* API Selection */}
        <Box sx={{ mb: 3 }}>
          <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
            Select API from the system
          </Typography>
          <FormControl fullWidth size="small">
            <Select
              value={config.internal_api_key || ''}
              onChange={(e) => handleFieldChange('internal_api_key', e.target.value)}
              displayEmpty
              sx={{
                bgcolor: '#2a2a42',
                color: '#ffffff',
                '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                '& .MuiSelect-icon': { color: '#a0a0c0' },
              }}
              MenuProps={selectMenuProps}
            >
              <MenuItem value="" disabled>
                {loadingApis ? 'Loading APIs...' : 'Select API'}
              </MenuItem>
              {availableApis.map((api) => (
                <MenuItem key={api.api_key} value={api.api_key}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
                    <Chip 
                      label={api.method} 
                      size="small" 
                      sx={{ 
                        bgcolor: api.method === 'GET' ? '#22c55e' : 
                                 api.method === 'POST' ? '#3b82f6' : 
                                 api.method === 'PUT' ? '#f59e0b' : '#ef4444',
                        color: 'white',
                        fontSize: 10,
                        height: 20,
                      }} 
                    />
                    <span>{api.display_name}</span>
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
        
        {/* Load Fields Button */}
        {config.internal_api_key && (
          <Box sx={{ mb: 3 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={() => fetchApiFields(config.internal_api_key)}
              disabled={loadingFields}
              startIcon={loadingFields ? <CircularProgress size={16} /> : <Refresh />}
              sx={{
                color: '#8b5cf6',
                borderColor: '#6366f1',
                '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139, 92, 246, 0.1)' },
              }}
            >
              {loadingFields ? 'Loading fields...' : 'Load fields from API'}
            </Button>
            {apiFields.length > 0 && (
              <Chip 
                label={`${apiFields.length} fields loaded`} 
                size="small" 
                color="success"
                sx={{ ml: 1 }}
              />
            )}
          </Box>
        )}
        
        {/* Output Variable */}
        <Box sx={{ mb: 3 }}>
          <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
            Save results to variable
          </Typography>
          <TextField
            fullWidth
            size="small"
            value={config.output_variable || ''}
            onChange={(e) => handleFieldChange('output_variable', e.target.value)}
            placeholder="api_result"
            sx={inputSx}
          />
        </Box>
        
        {/* Field Mappings */}
        <Box sx={{ mb: 2 }}>
          <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1, fontWeight: 500 }}>
            Map results to variables
          </Typography>
          
          {(config.output_mappings || []).map((mapping: any, index: number) => (
            <Box key={index} sx={{ display: 'flex', gap: 1, mb: 1.5, alignItems: 'center' }}>
              <FormControl size="small" sx={{ flex: 1 }}>
                <Select
                  value={mapping.apiField || ''}
                  displayEmpty
                  onChange={(e) => {
                    const updated = [...(config.output_mappings || [])];
                    updated[index] = { ...updated[index], apiField: e.target.value };
                    handleFieldChange('output_mappings', updated);
                  }}
                  sx={{
                    bgcolor: '#2a2a42',
                    color: '#ffffff',
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                  }}
                  MenuProps={selectMenuProps}
                >
                  <MenuItem value="" disabled>Field from API</MenuItem>
                  {apiFields.map(field => (
                    <MenuItem key={field} value={field}>{field}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              
              <Typography sx={{ color: '#6366f1', fontSize: 18 }}>←</Typography>
              
              <TextField
                size="small"
                value={mapping.variable || ''}
                placeholder="Variable"
                onChange={(e) => {
                  const updated = [...(config.output_mappings || [])];
                  updated[index] = { ...updated[index], variable: e.target.value };
                  handleFieldChange('output_mappings', updated);
                }}
                sx={{ ...inputSx, flex: 1, mb: 0 }}
              />
              
              <IconButton
                size="small"
                onClick={() => {
                  const updated = (config.output_mappings || []).filter((_: any, i: number) => i !== index);
                  handleFieldChange('output_mappings', updated);
                }}
                sx={{ color: '#ef4444' }}
              >
                <Delete fontSize="small" />
              </IconButton>
            </Box>
          ))}
          
          <Button
            size="small"
            startIcon={<span>+</span>}
            onClick={() => {
              const updated = [...(config.output_mappings || []), { apiField: '', variable: '' }];
              handleFieldChange('output_mappings', updated);
            }}
            sx={{ color: '#6366f1', textTransform: 'none' }}
          >
            Add mapping
          </Button>
        </Box>
      </Box>
    );
  };
  
  const renderField = (field: ConfigField) => {
    // Skip internal fields if in external mode and vice versa
    if (isApiRequest) {
      if (apiMode === 'Internal API' && field.tab?.startsWith('external')) return null;
      if (apiMode === 'External API' && field.tab === 'internal') return null;
    }
    
    const value = config[field.name] ?? field.default ?? '';
    
    // Special handling for internal_api_key - render custom UI
    if (field.name === 'internal_api_key' || field.name === 'output_mappings') {
      return null; // Handled by renderInternalApiSelector
    }
    
    switch (field.type) {
      case 'text':
      case 'password':
        return (
          <Box key={field.name} sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
              {field.label} {field.required && <span style={{ color: '#ef4444' }}>*</span>}
            </Typography>
            <TextField
              fullWidth
              type={field.type}
              value={value}
              onChange={(e) => handleFieldChange(field.name, e.target.value)}
              placeholder={field.placeholder}
              size="small"
              sx={inputSx}
            />
            {field.helpText && (
              <Typography sx={{ fontSize: 11, color: '#7070a0', mt: -1.5 }}>
                {field.helpText}
              </Typography>
            )}
          </Box>
        );
        
      case 'number':
        return (
          <Box key={field.name} sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
              {field.label}
            </Typography>
            <TextField
              fullWidth
              type="number"
              value={value}
              onChange={(e) => handleFieldChange(field.name, parseFloat(e.target.value) || 0)}
              placeholder={field.placeholder}
              size="small"
              sx={inputSx}
            />
            {field.helpText && (
              <Typography sx={{ fontSize: 11, color: '#7070a0', mt: -1.5 }}>
                {field.helpText}
              </Typography>
            )}
          </Box>
        );
        
      case 'textarea':
      case 'json':
      case 'code':
        return (
          <Box key={field.name} sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
              {field.label}
            </Typography>
            <TextField
              fullWidth
              multiline
              rows={field.type === 'code' ? 8 : 4}
              value={value}
              onChange={(e) => handleFieldChange(field.name, e.target.value)}
              placeholder={field.placeholder}
              sx={{ 
                ...inputSx,
                '& .MuiInputBase-input': {
                  fontFamily: field.type === 'code' || field.type === 'json' 
                    ? "'Fira Code', 'Consolas', monospace" 
                    : 'inherit',
                  fontSize: '13px',
                  lineHeight: 1.6,
                }
              }}
            />
            {field.helpText && (
              <Typography sx={{ fontSize: 11, color: '#7070a0', mt: -1.5 }}>
                {field.helpText}
              </Typography>
            )}
          </Box>
        );
        
      case 'select':
        return (
          <Box key={field.name} sx={{ mb: 2.5 }}>
            <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>
              {field.label}
            </Typography>
            <FormControl fullWidth size="small">
              <Select
                value={value}
                onChange={(e) => handleFieldChange(field.name, e.target.value)}
                sx={{
                  bgcolor: '#2a2a42',
                  color: '#ffffff',
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                  '& .MuiSelect-icon': { color: '#a0a0c0' },
                }}
                MenuProps={selectMenuProps}
              >
                {field.options?.map(option => (
                  <MenuItem key={option} value={option}>{option}</MenuItem>
                ))}
              </Select>
            </FormControl>
            {field.helpText && (
              <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.75 }}>
                {field.helpText}
              </Typography>
            )}
          </Box>
        );
        
      case 'boolean':
        return (
          <Box key={field.name} sx={{ mb: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Box>
              <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>
                {field.label}
              </Typography>
              {field.helpText && (
                <Typography sx={{ fontSize: 11, color: '#7070a0' }}>
                  {field.helpText}
                </Typography>
              )}
            </Box>
            <Switch
              checked={Boolean(value)}
              onChange={(e) => handleFieldChange(field.name, e.target.checked)}
              sx={{
                '& .MuiSwitch-switchBase.Mui-checked': {
                  color: '#8b5cf6',
                  '&:hover': { backgroundColor: 'rgba(139, 92, 246, 0.08)' },
                },
                '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
                  backgroundColor: '#6366f1',
                },
              }}
            />
          </Box>
        );
        
      default:
        return null;
    }
  };
  
  // Adjust active tab when mode changes
  useEffect(() => {
    if (isApiRequest) {
      setActiveTab(0); // Reset to first tab when mode changes
    }
  }, [apiMode, isApiRequest]);
  
  return (
    <Paper
      elevation={24}
      sx={{
        width: '100%',
        maxWidth: 700,
        maxHeight: '85vh',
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
            {componentType === 'firecrawl' ? <FirecrawlLogo size={22} /> : componentType === 'chrome-ext' ? <ChromeExtLogo size={22} /> : componentType === 'web-agent' ? <WebAgentLogo size={22} /> : componentType === 'searchapi' ? <SearchApiLogo size={22} /> : componentSchema.icon}
          </Box>
          <Box>
            <Typography sx={{ fontSize: 18, fontWeight: 600, color: '#ffffff' }}>
              Configure {componentSchema.name}
            </Typography>
            <Typography sx={{ fontSize: 13, color: '#9090b0' }}>
              {componentSchema.description}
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
      
      {/* Tabs */}
      {visibleTabs.length > 1 && (
        <Tabs
          value={activeTab}
          onChange={(_, v) => setActiveTab(v)}
          sx={{
            px: 2,
            pt: 1,
            bgcolor: '#252540',
            borderBottom: '1px solid #3a3a5a',
            '& .MuiTab-root': {
              color: '#8080a0',
              fontWeight: 500,
              fontSize: 13,
              textTransform: 'none',
              minHeight: 44,
              '&.Mui-selected': { color: '#ffffff' },
            },
            '& .MuiTabs-indicator': {
              backgroundColor: '#8b5cf6',
              height: 3,
              borderRadius: '3px 3px 0 0',
            },
          }}
        >
          {visibleTabs.map((tab) => (
            <Tab key={tab.id} label={tab.label} />
          ))}
        </Tabs>
      )}
      
      {/* Body */}
      <Box sx={{ flex: 1, overflow: 'auto', p: 3, bgcolor: '#1e1e32' }}>
        {visibleTabs.map((tab, index) => (
          <Box
            key={tab.id}
            sx={{ display: activeTab === index ? 'block' : 'none' }}
          >
            {/* Render standard fields for this tab */}
            {fieldsByTab[tab.id]?.map(renderField)}
            
            {/* Special rendering for internal API tab */}
            {tab.id === 'internal' && renderInternalApiSelector()}
            {tab.id === 'schedule' && componentType === 'trigger-manual' && <StartScheduleTab config={config} setConfig={setConfig} selectMenuProps={selectMenuProps} />}
          </Box>
        ))}
      </Box>
      
      {isSampleSupported && (sampleResult || (Array.isArray(config.output_fields) && config.output_fields.length > 0)) && (
        <Box sx={{ px: 3, py: 1.5, bgcolor: '#19192b', borderTop: '1px solid #2e2e4a' }}>
          {sampleResult && (
            <Alert severity={sampleResult.ok ? 'success' : 'error'} sx={{ mb: sampleResult.fields.length ? 1 : 0, py: 0.25 }}>
              {sampleResult.message}
            </Alert>
          )}
          <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 0.75, fontWeight: 600 }}>
            Detected Output Fields ({(sampleResult?.fields || config.output_fields || []).length})
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {(sampleResult?.fields || config.output_fields || []).map((f: string) => (
              <Chip
                key={f}
                label={f}
                size="small"
                sx={{ bgcolor: '#2a2a4a', color: '#c4b5fd', border: '1px solid #4c1d95', fontSize: 11, height: 22 }}
              />
            ))}
          </Box>
        </Box>
      )}

      {/* Footer */}
      <Box sx={{ px: 3, py: 1.5, bgcolor: '#1e1e32', borderTop: '1px solid #2e2e4a' }}>
        <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 0.75, fontWeight: 600 }}>
          Debug / Log Level
        </Typography>
        <FormControl fullWidth size="small">
          <Select
            value={config.log_level || 'normal'}
            onChange={(e) => setConfig((prev: Record<string, any>) => ({ ...prev, log_level: e.target.value }))}
            sx={{ bgcolor: '#2a2a42', color: '#fff', fontSize: 12, '& fieldset': { borderColor: '#4a4a6a' } }}
            MenuProps={selectMenuProps}
          >
            <MenuItem value="normal">Normal (Summary only)</MenuItem>
            <MenuItem value="verbose">Verbose (Write all actions & data to log window)</MenuItem>
          </Select>
        </FormControl>
      </Box>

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
          startIcon={<CheckIcon />}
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
          OK
        </Button>
        {isSampleSupported && (
          <Button
            variant="outlined"
            startIcon={sampling ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
            onClick={handleFetchSample}
            disabled={sampling}
            sx={{
              px: 2.5,
              py: 1,
              color: '#38bdf8',
              borderColor: '#0284c7',
              fontWeight: 600,
              textTransform: 'none',
              '&:hover': { borderColor: '#38bdf8', bgcolor: 'rgba(56, 189, 248, 0.1)' },
            }}
          >
            {sampling ? 'Sampling...' : 'Sample'}
          </Button>
        )}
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

export default ComponentConfigPanel;
