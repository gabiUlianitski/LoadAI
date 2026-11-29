import React, { useState } from 'react';
import { 
  Box, Typography, TextField, Button, IconButton, Tabs, Tab, 
  Select, MenuItem, FormControl, Chip, CircularProgress, Tooltip 
} from '@mui/material';
import { 
  Delete, Save, Close, Refresh, Add, DataObject, FolderOpen, 
  Code, ViewModule, Storage, Message, InsertDriveFile, ChevronRight, 
  Functions, Input, Output, LocationOn, Download, Upload 
} from '@mui/icons-material';
import jsFunctionsConfig from '../../config/jsFunctionsConfig.json';

// Interfaces
export interface WorkflowNode {
  id: string;
  type: string;
  x: number;
  y: number;
  config: Record<string, any>;
}

export interface FlowVariable {
  name: string;
  type: 'string' | 'int' | 'float' | 'boolean' | 'date' | 'json' | 'array';
  defaultValue: string;
  currentValue?: string;
}

interface ParsedField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  sample?: string;
}

interface TransformBlock {
  id: string;
  type: 'condition' | 'set_value' | 'transform' | 'loop';
  config: Record<string, any>;
}

interface TransformDataDialogProps {
  node: WorkflowNode;
  component: any;
  flowVariables?: FlowVariable[];
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
  isMaximized?: boolean;
  onToggleMaximize?: () => void;
}

export default function TransformDataDialog({ 
  node, 
  component, 
  flowVariables = [],
  onSave, 
  onClose,
  isMaximized,
  onToggleMaximize
}: TransformDataDialogProps) {
  const [activeTab, setActiveTab] = useState(0);
  const [locationSubTab, setLocationSubTab] = useState(0); // 0 = Input Location, 1 = Output Location
  const [config, setConfig] = useState<Record<string, any>>({
    input_source: node.config.input_source || 'message',
    input_format: node.config.input_format || 'json',
    input_delimiter: node.config.input_delimiter || ',',
    input_sample: node.config.input_sample || '',
    input_file_path: node.config.input_file_path || '',
    input_path_prefix: node.config.input_path_prefix || 'C:\\',
    sample_records: node.config.sample_records || 10,
    has_header: node.config.has_header !== false,
    parsed_fields: node.config.parsed_fields || [],
    selected_fields: node.config.selected_fields || [],
    transformation_mode: node.config.transformation_mode || 'blocks',
    transformation_blocks: node.config.transformation_blocks || [],
    transformation_code: node.config.transformation_code || '',
    output_format: node.config.output_format || 'json',
    output_delimiter: node.config.output_delimiter || ',',
    output_destination: node.config.output_destination || 'variable',
    output_file_path: node.config.output_file_path || '',
    output_path_prefix: node.config.output_path_prefix || 'C:\\',
    output_variable_name: node.config.output_variable_name || 'TransformResult',
    output_mappings: node.config.output_mappings || [],
    output_fields: node.config.output_fields || [],
    ...node.config,
  });

  const [parseError, setParseError] = useState<string | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [sampleViewMode, setSampleViewMode] = useState<'raw' | 'tree'>('tree');
  const [expandedJsonNodes, setExpandedJsonNodes] = useState<Set<string>>(new Set());

  const toggleNode = (path: string) => {
    setExpandedNodes(prev => ({ ...prev, [path]: !prev[path] }));
  };

  const expandAll = () => {
    const allPaths: Record<string, boolean> = {};
    config.parsed_fields.forEach((f: ParsedField) => {
      const parts = f.name.split('.');
      let path = '';
      parts.forEach((part, idx) => {
        path = path ? `${path}.${part}` : part;
        if (idx < parts.length - 1) allPaths[path] = true;
      });
    });
    setExpandedNodes(allPaths);
  };

  const collapseAll = () => {
    setExpandedNodes({});
  };

  // JSON Tree View functions
  const toggleJsonNode = (path: string) => {
    setExpandedJsonNodes(prev => {
      const newSet = new Set(prev);
      if (newSet.has(path)) {
        newSet.delete(path);
      } else {
        newSet.add(path);
      }
      return newSet;
    });
  };

  const expandAllJson = () => {
    try {
      const parsed = JSON.parse(config.input_sample);
      const allPaths = new Set<string>();
      const collectPaths = (obj: any, prefix = '') => {
        if (Array.isArray(obj)) {
          allPaths.add(prefix || 'root');
          obj.forEach((item, idx) => {
            if (typeof item === 'object' && item !== null) {
              collectPaths(item, `${prefix}[${idx}]`);
            }
          });
        } else if (obj && typeof obj === 'object') {
          if (prefix) allPaths.add(prefix);
          else allPaths.add('root');
          Object.keys(obj).forEach(key => {
            const path = prefix ? `${prefix}.${key}` : key;
            if (typeof obj[key] === 'object' && obj[key] !== null) {
              collectPaths(obj[key], path);
            }
          });
        }
      };
      collectPaths(parsed);
      setExpandedJsonNodes(allPaths);
    } catch {
      // Invalid JSON
    }
  };

  const collapseAllJson = () => {
    setExpandedJsonNodes(new Set());
  };

  // Render JSON Tree
  const renderJsonTree = (data: any, path = '', depth = 0): React.ReactNode => {
    if (data === null) return <span style={{ color: '#f59e0b' }}>null</span>;
    if (typeof data === 'boolean') return <span style={{ color: '#f59e0b' }}>{data ? 'true' : 'false'}</span>;
    if (typeof data === 'number') return <span style={{ color: '#3b82f6' }}>{data}</span>;
    if (typeof data === 'string') return <span style={{ color: '#22c55e' }}>"{data}"</span>;

    const isArray = Array.isArray(data);
    const entries = isArray ? data.map((v, i) => [i, v]) : Object.entries(data);
    const nodePath = path || 'root';
    const isExpanded = expandedJsonNodes.has(nodePath);
    const isEmpty = entries.length === 0;

    return (
      <Box sx={{ fontFamily: 'monospace', fontSize: 11 }}>
        <Box 
          onClick={() => !isEmpty && toggleJsonNode(nodePath)}
          sx={{ 
            display: 'inline-flex', 
            alignItems: 'center', 
            cursor: isEmpty ? 'default' : 'pointer',
            '&:hover': isEmpty ? {} : { bgcolor: 'rgba(139, 92, 246, 0.1)' },
            borderRadius: 0.5,
            px: 0.5,
          }}
        >
          {!isEmpty && (
            <ChevronRight sx={{ 
              fontSize: 12, 
              color: '#8b5cf6', 
              transform: isExpanded ? 'rotate(90deg)' : 'none',
              transition: 'transform 0.2s',
              mr: 0.25,
            }} />
          )}
          <span style={{ color: '#8b5cf6' }}>{isArray ? '[' : '{'}</span>
          {!isExpanded && !isEmpty && (
            <span style={{ color: '#6070a0', marginLeft: 4, marginRight: 4 }}>
              {isArray ? `${entries.length} items` : `${entries.length} keys`}
            </span>
          )}
          {!isExpanded && <span style={{ color: '#8b5cf6' }}>{isArray ? ']' : '}'}</span>}
        </Box>
        {isExpanded && (
          <>
            {entries.map(([key, value], idx) => {
              const childPath = isArray ? `${path}[${key}]` : (path ? `${path}.${key}` : String(key));
              return (
                <Box key={idx} sx={{ pl: 2.5, borderLeft: '1px solid #3a3a5a', ml: 0.75 }}>
                  {isArray ? (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                      <span style={{ color: '#7070a0', marginRight: 4 }}>{key}:</span>
                      {renderJsonTree(value, childPath, depth + 1)}
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                      <span style={{ color: '#e0e0e0', marginRight: 4 }}>"{key}":</span>
                      {renderJsonTree(value, childPath, depth + 1)}
                    </Box>
                  )}
                </Box>
              );
            })}
            <Box sx={{ pl: depth > 0 ? 0.5 : 0 }}>
              <span style={{ color: '#8b5cf6' }}>{isArray ? ']' : '}'}</span>
            </Box>
          </>
        )}
      </Box>
    );
  };

  const inputSx = {
    '& .MuiOutlinedInput-root': {
      bgcolor: '#2a2a42',
      color: '#ffffff',
      '& fieldset': { borderColor: '#4a4a6a' },
      '&:hover fieldset': { borderColor: '#6366f1' },
      '&.Mui-focused fieldset': { borderColor: '#8b5cf6' },
    },
    '& .MuiOutlinedInput-input': {
      color: '#ffffff',
      '&::placeholder': { color: '#8080a0', opacity: 1 },
    },
    '& .MuiSelect-icon': { color: '#a0a0c0' },
    '& .MuiInputLabel-root': { color: '#8080a0' },
  };

  const parseSample = () => {
    const sample = config.input_sample.trim();
    if (!sample) {
      setParseError('Please enter a sample message');
      return;
    }

    setParseError(null);
    const fields: ParsedField[] = [];

    try {
      if (config.input_format === 'json') {
        const parsed = JSON.parse(sample);
        const extractFields = (obj: any, prefix = ''): ParsedField[] => {
          const result: ParsedField[] = [];
          if (Array.isArray(obj)) {
            if (obj.length > 0) {
              result.push(...extractFields(obj[0], prefix ? `${prefix}[]` : '[]'));
            }
          } else if (obj && typeof obj === 'object') {
            for (const key of Object.keys(obj)) {
              const path = prefix ? `${prefix}.${key}` : key;
              const value = obj[key];
              const type = Array.isArray(value) ? 'array' : typeof value as ParsedField['type'];
              result.push({ name: path, type, sample: String(value).substring(0, 50) });
              if (typeof value === 'object' && value !== null) {
                result.push(...extractFields(value, path));
              }
            }
          }
          return result;
        };
        const extractedFields = extractFields(parsed);
        const seenNames = new Set<string>();
        for (const field of extractedFields) {
          if (!seenNames.has(field.name)) {
            seenNames.add(field.name);
            fields.push(field);
          }
        }
      } else {
        const delimiter = config.input_delimiter || ',';
        const lines = sample.split('\n').filter(l => l.trim());
        if (lines.length > 0) {
          const firstLine = lines[0];
          const firstLineValues = firstLine.split(delimiter).map(h => h.trim());
          
          if (config.has_header) {
            const dataLine = lines.length > 1 ? lines[1].split(delimiter) : [];
            firstLineValues.forEach((header, idx) => {
              if (header) {
                const sampleValue = dataLine[idx]?.trim() || '';
                const type = !isNaN(Number(sampleValue)) && sampleValue ? 'number' : 'string';
                fields.push({ name: header, type, sample: sampleValue });
              }
            });
          } else {
            firstLineValues.forEach((value, idx) => {
              const trimmedValue = value.trim();
              const type = !isNaN(Number(trimmedValue)) && trimmedValue ? 'number' : 'string';
              fields.push({ name: `Field${idx + 1}`, type, sample: trimmedValue });
            });
          }
        }
      }

      setConfig({ ...config, parsed_fields: fields });
    } catch (err: any) {
      setParseError(`Parse error: ${err.message}`);
    }
  };

  const addOutputMapping = () => {
    setConfig({
      ...config,
      output_mappings: [...config.output_mappings, { source: '', target: '' }],
    });
  };

  const removeOutputMapping = (index: number) => {
    setConfig({
      ...config,
      output_mappings: config.output_mappings.filter((_: any, i: number) => i !== index),
    });
  };

  const updateOutputMapping = (index: number, key: string, value: string) => {
    const updated = [...config.output_mappings];
    updated[index] = { ...updated[index], [key]: value };
    setConfig({ ...config, output_mappings: updated });
  };

  const addBlock = (type: TransformBlock['type']) => {
    const newBlock: TransformBlock = {
      id: `block-${Date.now()}`,
      type,
      config: {},
    };
    setConfig({
      ...config,
      transformation_blocks: [...config.transformation_blocks, newBlock],
    });
  };

  const removeBlock = (id: string) => {
    setConfig({
      ...config,
      transformation_blocks: config.transformation_blocks.filter((b: TransformBlock) => b.id !== id),
    });
  };

  const handleSave = () => {
    onSave(config);
  };

  // Build tree structure from flat fields
  interface TreeNode {
    _field: ParsedField | null;
    _children: Record<string, TreeNode>;
  }
  
  const buildTree = (fields: ParsedField[]): Record<string, TreeNode> => {
    const tree: Record<string, TreeNode> = {};
    const sortedFields = [...fields].sort((a, b) => 
      a.name.split('.').length - b.name.split('.').length
    );
    
    sortedFields.forEach(field => {
      const parts = field.name.split('.');
      let current = tree;
      
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;
        
        if (!current[part]) {
          current[part] = { _field: null, _children: {} };
        }
        
        if (isLast) {
          current[part]._field = field;
        }
        
        current = current[part]._children;
      }
    });
    
    return tree;
  };

  const renderTree = (node: Record<string, TreeNode>, depth = 0, parentPath = ''): React.ReactNode[] => {
    return Object.keys(node).map(key => {
      const item = node[key];
      const fullPath = parentPath ? `${parentPath}.${key}` : key;
      const field = item._field;
      const hasChildren = Object.keys(item._children).length > 0;
      const isSelected = config.selected_fields?.includes(field?.name);
      const indentPx = depth * 20;

      return (
        <Box key={fullPath}>
          <Box 
            sx={{ 
              display: 'flex', alignItems: 'center', gap: 0.5,
              py: 0.35, pr: 0.5, cursor: field ? 'pointer' : 'default',
              borderRadius: 0.5,
              bgcolor: isSelected ? 'rgba(139, 92, 246, 0.15)' : 'transparent',
              '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.08)' },
              paddingRight: `${indentPx + 4}px`,
            }}
            onClick={() => {
              if (field) {
                const selected = config.selected_fields || [];
                if (isSelected) {
                  setConfig({ ...config, selected_fields: selected.filter((n: string) => n !== field.name) });
                } else {
                  setConfig({ ...config, selected_fields: [...selected, field.name] });
                }
              }
            }}
          >
            {depth > 0 && (
              <Box sx={{ display: 'flex', alignItems: 'center', color: '#5a5a7a', fontSize: 9, fontFamily: 'monospace', userSelect: 'none' }}>
                {'│  '.repeat(depth - 1)}├─
              </Box>
            )}
            
            {field && (
              <Box sx={{ 
                width: 14, height: 14, borderRadius: 0.5, 
                border: '1.5px solid', borderColor: isSelected ? '#8b5cf6' : '#5a5a7a',
                bgcolor: isSelected ? '#8b5cf6' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                {isSelected && <Typography sx={{ fontSize: 9, color: '#fff', lineHeight: 1 }}>✓</Typography>}
              </Box>
            )}
            
            {hasChildren && (
              <Box 
                onClick={(e) => { e.stopPropagation(); toggleNode(fullPath); }}
                sx={{ cursor: 'pointer', display: 'flex', alignItems: 'center', px: 0.25, '&:hover': { color: '#8b5cf6' } }}
              >
                <Typography sx={{ fontSize: 10, color: '#6366f1' }}>
                  {expandedNodes[fullPath] ? '📂' : '📁'}
                </Typography>
              </Box>
            )}
            
            <Typography 
              onClick={(e) => { if (hasChildren) { e.stopPropagation(); toggleNode(fullPath); } }}
              sx={{ 
                fontSize: 10, color: field ? (isSelected ? '#fff' : '#c0c0e0') : '#7070a0',
                fontWeight: hasChildren ? 600 : 400, cursor: hasChildren ? 'pointer' : 'default',
                '&:hover': hasChildren ? { color: '#8b5cf6' } : {},
              }}
            >
              {key}
            </Typography>
            
            {field && (
              <Chip
                label={field.type}
                size="small"
                sx={{
                  height: 14,
                  bgcolor: field.type === 'number' ? 'rgba(59, 130, 246, 0.2)' : 
                           field.type === 'boolean' ? 'rgba(245, 158, 11, 0.2)' :
                           field.type === 'array' ? 'rgba(139, 92, 246, 0.2)' :
                           field.type === 'object' ? 'rgba(34, 197, 94, 0.2)' :
                           'rgba(100, 100, 140, 0.2)',
                  color: field.type === 'number' ? '#3b82f6' : 
                         field.type === 'boolean' ? '#f59e0b' :
                         field.type === 'array' ? '#8b5cf6' :
                         field.type === 'object' ? '#22c55e' : '#8080a0',
                  fontSize: 8, '& .MuiChip-label': { px: 0.5, py: 0 },
                }}
              />
            )}
          </Box>
          
          {hasChildren && expandedNodes[fullPath] && renderTree(item._children, depth + 1, fullPath)}
        </Box>
      );
    });
  };

  return (
    <Box sx={{ 
      display: 'flex', flexDirection: 'column', 
      height: isMaximized ? '100%' : '80vh', 
      maxHeight: isMaximized ? '100%' : 700,
      transition: 'all 0.3s ease'
    }}>
      {/* Header - Compact */}
      <Box sx={{ 
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        px: 2, py: 1, borderBottom: '1px solid #3a3a5a', 
        background: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)',
        flexShrink: 0,
      }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{
            width: 32, height: 32, borderRadius: 1.5,
            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16,
            boxShadow: '0 2px 8px rgba(99, 102, 241, 0.3)',
          }}>
            🔄
          </Box>
          <Box>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Configure Transform Data</Typography>
            <Typography sx={{ fontSize: 10, color: '#9090b0' }}>Input → Transform → Output</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <IconButton size="small" onClick={onToggleMaximize} sx={{ color: '#9090b0', '&:hover': { color: '#6366f1' } }} title={isMaximized ? 'Minimize' : 'Maximize'}>
            {isMaximized ? <Box sx={{ fontSize: 14, fontWeight: 'bold' }}>⊟</Box> : <Box sx={{ fontSize: 14, fontWeight: 'bold' }}>⊞</Box>}
          </IconButton>
          <IconButton size="small" onClick={onClose} sx={{ color: '#9090b0', '&:hover': { color: '#ef4444' } }}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>
      </Box>

      {/* Tabs */}
      <Box sx={{ borderBottom: '1px solid #3a3a5a', bgcolor: '#252540', px: 1 }}>
        <Tabs 
          value={activeTab} 
          onChange={(_, v) => setActiveTab(v)}
          variant="fullWidth"
          sx={{
            minHeight: 32,
            '& .MuiTab-root': { color: '#8080a0', fontWeight: 500, fontSize: 11, textTransform: 'none', minHeight: 32, py: 0.5, '&.Mui-selected': { color: '#fff' } },
            '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 2 },
          }}
        >
          <Tab icon={<Message sx={{ fontSize: 14 }} />} iconPosition="start" label="Input" sx={{ gap: 0.5 }} />
          <Tab icon={<DataObject sx={{ fontSize: 14 }} />} iconPosition="start" label="Output Fields" sx={{ gap: 0.5 }} />
          <Tab icon={<Code sx={{ fontSize: 14 }} />} iconPosition="start" label="Transformation" sx={{ gap: 0.5 }} />
          <Tab icon={<LocationOn sx={{ fontSize: 14 }} />} iconPosition="start" label="Location" sx={{ gap: 0.5 }} />
        </Tabs>
      </Box>

      {/* Content */}
      <Box sx={{ p: 2, flex: 1, overflowY: 'auto', '&::-webkit-scrollbar': { width: 6 }, '&::-webkit-scrollbar-track': { bgcolor: '#1a1a2e' }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 3, '&:hover': { bgcolor: '#6366f1' } } }}>
        {/* INPUT TAB */}
        {activeTab === 0 && (
          <Box>
            {/* Source Type */}
            <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 2, p: 0.5, mb: 2, border: '1px solid #3a3a5a' }}>
              {[
                { value: 'message', label: 'Message', icon: <Message sx={{ fontSize: 14 }} /> },
                { value: 'file', label: 'File', icon: <InsertDriveFile sx={{ fontSize: 14 }} /> },
                { value: 'db', label: 'Database', icon: <Storage sx={{ fontSize: 14 }} /> },
              ].map((opt) => (
                <Box
                  key={opt.value}
                  onClick={() => setConfig({ ...config, input_source: opt.value })}
                  sx={{
                    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                    py: 0.75, px: 1, borderRadius: 1.5, cursor: 'pointer', transition: 'all 0.2s',
                    bgcolor: config.input_source === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                    background: config.input_source === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                    '&:hover': { bgcolor: config.input_source === opt.value ? undefined : 'rgba(99, 102, 241, 0.1)' },
                  }}
                >
                  <Box sx={{ color: config.input_source === opt.value ? '#fff' : '#7070a0', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                  <Typography sx={{ fontSize: 11, fontWeight: config.input_source === opt.value ? 600 : 400, color: config.input_source === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                </Box>
              ))}
            </Box>

            {config.input_source === 'message' && (
              <>
                {/* Settings Row */}
                <Box sx={{ display: 'flex', gap: 1, mb: 2, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #3a3a5a' }}>
                  {/* Format */}
                  <Box sx={{ flex: 1, borderRight: '1px solid #3a3a5a', pr: 1.5 }}>
                    <Typography sx={{ fontSize: 10, color: '#7070a0', mb: 0.75, textAlign: 'center' }}>Format</Typography>
                    <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'center' }}>
                      {[{ value: 'json', label: 'JSON' }, { value: 'delimited', label: 'CSV' }].map(opt => (
                        <Box
                          key={opt.value}
                          onClick={() => setConfig({ ...config, input_format: opt.value, parsed_fields: [], selected_fields: [], input_sample: '' })}
                          sx={{
                            px: 1.5, py: 0.4, borderRadius: 1, cursor: 'pointer',
                            bgcolor: config.input_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                            background: config.input_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                            border: '1px solid', borderColor: config.input_format === opt.value ? '#8b5cf6' : '#3a3a5a',
                          }}
                        >
                          <Typography sx={{ fontSize: 10, fontWeight: config.input_format === opt.value ? 600 : 400, color: config.input_format === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>

                  {/* Records & Header */}
                  <Box sx={{ flex: 1, borderRight: '1px solid #3a3a5a', pr: 1.5 }}>
                    <Typography sx={{ fontSize: 10, color: '#7070a0', mb: 0.75, textAlign: 'center' }}>Sample Records</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'center' }}>
                      <TextField
                        size="small" type="number" value={config.sample_records || 10}
                        onChange={(e) => setConfig({ ...config, sample_records: parseInt(e.target.value) || 10 })}
                        sx={{ width: 50, '& .MuiOutlinedInput-root': { bgcolor: '#252540', '& input': { py: 0.4, px: 0.75, fontSize: 11, color: '#fff', textAlign: 'center' }, '& fieldset': { borderColor: '#3a3a5a' } } }}
                        inputProps={{ min: 1, max: 100 }}
                      />
                      <Box 
                        onClick={() => setConfig({ ...config, has_header: !config.has_header })}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', px: 1, py: 0.4, borderRadius: 1, bgcolor: config.has_header ? 'rgba(34, 197, 94, 0.15)' : '#252540', border: '1px solid', borderColor: config.has_header ? '#22c55e' : '#3a3a5a' }}
                      >
                        <Box sx={{ width: 12, height: 12, borderRadius: 0.5, bgcolor: config.has_header ? '#22c55e' : 'transparent', border: '1px solid', borderColor: config.has_header ? '#22c55e' : '#5a5a7a', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {config.has_header && <Typography sx={{ fontSize: 8, color: '#fff' }}>✓</Typography>}
                        </Box>
                        <Typography sx={{ fontSize: 9, color: config.has_header ? '#22c55e' : '#8080a0' }}>Header</Typography>
                      </Box>
                    </Box>
                  </Box>

                  {/* Delimiter */}
                  <Box sx={{ flex: 1, opacity: config.input_format === 'delimited' ? 1 : 0.3 }}>
                    <Typography sx={{ fontSize: 10, color: '#7070a0', mb: 0.75, textAlign: 'center' }}>Delimiter</Typography>
                    <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                      <FormControl size="small" sx={{ width: 90 }} disabled={config.input_format !== 'delimited'}>
                        <Select
                          value={config.input_delimiter || ','} onChange={(e) => setConfig({ ...config, input_delimiter: e.target.value })}
                          sx={{ bgcolor: '#252540', '& .MuiSelect-select': { py: 0.4, px: 1, fontSize: 10, color: '#fff' }, '& fieldset': { borderColor: '#3a3a5a' } }}
                          MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 10 } } } }}
                        >
                          <MenuItem value=",">, Comma</MenuItem>
                          <MenuItem value=";">; Semicolon</MenuItem>
                          <MenuItem value="\t">Tab</MenuItem>
                          <MenuItem value="|">| Pipe</MenuItem>
                        </Select>
                      </FormControl>
                    </Box>
                  </Box>
                </Box>

                {/* Sample Message Header */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>Sample Message</Typography>
                    {config.input_format === 'json' && config.input_sample && (
                      <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 1, p: 0.25, border: '1px solid #3a3a5a' }}>
                        <Button size="small" onClick={() => setSampleViewMode('tree')}
                          sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: 9, color: sampleViewMode === 'tree' ? '#fff' : '#7070a0', bgcolor: sampleViewMode === 'tree' ? '#6366f1' : 'transparent', borderRadius: 0.5, textTransform: 'none' }}>
                          Tree
                        </Button>
                        <Button size="small" onClick={() => setSampleViewMode('raw')}
                          sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: 9, color: sampleViewMode === 'raw' ? '#fff' : '#7070a0', bgcolor: sampleViewMode === 'raw' ? '#6366f1' : 'transparent', borderRadius: 0.5, textTransform: 'none' }}>
                          Text
                        </Button>
                      </Box>
                    )}
                  </Box>
                  <Button component="label" size="small" disabled={isLoadingFile}
                    startIcon={isLoadingFile ? <CircularProgress size={12} sx={{ color: '#8b5cf6' }} /> : <FolderOpen sx={{ fontSize: 14 }} />}
                    sx={{ color: '#8b5cf6', fontSize: 10, textTransform: 'none' }}>
                    {isLoadingFile ? 'Loading...' : 'Import from file'}
                    <input type="file" hidden accept=".json,.csv,.txt,.tsv"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          if (file.size > 5 * 1024 * 1024) {
                            setParseError(`File too large. Maximum: 5MB`);
                            e.target.value = '';
                            return;
                          }
                          setIsLoadingFile(true);
                          setParseError(null);
                          const maxRecords = config.sample_records || 10;
                          
                          if (config.input_format === 'delimited') {
                            const blob = file.slice(0, 100 * 1024);
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const content = event.target?.result as string;
                              const lines = content.split('\n');
                              const linesToKeep = config.has_header ? maxRecords + 1 : maxRecords;
                              setConfig({ ...config, input_sample: lines.slice(0, linesToKeep).join('\n') });
                              setIsLoadingFile(false);
                            };
                            reader.readAsText(blob);
                          } else {
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const content = event.target?.result as string;
                              setTimeout(() => {
                                try {
                                  const parsed = JSON.parse(content);
                                  let result = content;
                                  if (Array.isArray(parsed)) {
                                    result = JSON.stringify(parsed.slice(0, maxRecords), null, 2);
                                  }
                                  setConfig({ ...config, input_sample: result });
                                } catch {
                                  setConfig({ ...config, input_sample: content.slice(0, 50000) });
                                }
                                setIsLoadingFile(false);
                              }, 10);
                            };
                            reader.readAsText(file);
                          }
                        }
                        e.target.value = '';
                      }}
                    />
                  </Button>
                </Box>
                
                {/* Raw/Tree View */}
                {/* Show text input for: CSV always, or JSON when in raw mode, or JSON when no content yet */}
                {(sampleViewMode === 'raw' || config.input_format !== 'json' || !config.input_sample) && (
                  <TextField fullWidth multiline rows={5} value={config.input_sample}
                    onChange={(e) => setConfig({ ...config, input_sample: e.target.value })}
                    placeholder={config.input_format === 'json' ? '{\n  "name": "John",\n  "age": 30\n}' : 'name,age\nJohn,30'}
                    sx={{ ...inputSx, mb: 2, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12 } }}
                  />
                )}
                
                {sampleViewMode === 'tree' && config.input_format === 'json' && config.input_sample && (
                  <Box sx={{ mb: 2 }}>
                    <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                      <Button size="small" onClick={expandAllJson} sx={{ fontSize: 9, color: '#22c55e', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Expand All</Button>
                      <Button size="small" onClick={collapseAllJson} sx={{ fontSize: 9, color: '#7070a0', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Collapse All</Button>
                    </Box>
                    <Box sx={{ p: 2, bgcolor: '#2a2a42', borderRadius: 2, border: '1px solid #4a4a6a', maxHeight: 200, overflowY: 'auto', direction: 'ltr', textAlign: 'left', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-track': { bgcolor: '#1a1a2e', borderRadius: 2 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2, '&:hover': { bgcolor: '#6366f1' } } }}>
                      {(() => {
                        const sample = config.input_sample?.trim();
                        if (!sample) return <Typography sx={{ color: '#7070a0', fontSize: 11 }}>No data to display</Typography>;
                        try {
                          return renderJsonTree(JSON.parse(sample));
                        } catch (err: any) {
                          return <Typography sx={{ color: '#ef4444', fontSize: 11 }}>Invalid JSON: {err.message}</Typography>;
                        }
                      })()}
                    </Box>
                  </Box>
                )}

                {/* Parse Button */}
                <Button variant="contained" size="small" startIcon={<Refresh sx={{ fontSize: 16 }} />} onClick={parseSample}
                  sx={{ mb: 2, background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' }}>
                  Parse Fields
                </Button>

                {parseError && (
                  <Box sx={{ p: 1.5, bgcolor: 'rgba(239, 68, 68, 0.1)', borderRadius: 1, border: '1px solid #ef4444', mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#ef4444' }}>⚠️ {parseError}</Typography>
                  </Box>
                )}

                {/* Parsed Fields Tree */}
                {config.parsed_fields.length > 0 && (
                  <Box sx={{ p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3a3a5a', direction: 'ltr', textAlign: 'left' }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
                      <Typography sx={{ fontSize: 11, color: '#22c55e', fontWeight: 600 }}>✓ Found {config.parsed_fields.length} fields</Typography>
                      <Typography sx={{ fontSize: 10, color: '#8b5cf6' }}>Selected: {config.selected_fields?.length || 0}</Typography>
                    </Box>
                    
                    <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
                      <Button size="small" onClick={() => setConfig({ ...config, selected_fields: config.parsed_fields.map((f: ParsedField) => f.name) })}
                        sx={{ fontSize: 9, color: '#8b5cf6', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Select All</Button>
                      <Button size="small" onClick={() => setConfig({ ...config, selected_fields: [] })}
                        sx={{ fontSize: 9, color: '#7070a0', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Clear All</Button>
                      <Box sx={{ borderLeft: '1px solid #3a3a5a', height: 12, mx: 0.5 }} />
                      <Button size="small" onClick={expandAll} sx={{ fontSize: 9, color: '#22c55e', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Expand All</Button>
                      <Button size="small" onClick={collapseAll} sx={{ fontSize: 9, color: '#7070a0', textTransform: 'none', py: 0.25, minWidth: 'auto' }}>Collapse All</Button>
                    </Box>
                    
                    <Box sx={{ maxHeight: 200, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                      {renderTree(buildTree(config.parsed_fields))}
                    </Box>
                  </Box>
                )}
              </>
            )}
          </Box>
        )}

        {/* TRANSFORMATION TAB */}
        {activeTab === 2 && (
          <Box>
            {/* Mode Selection */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1.5, mb: 2 }}>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                {[{ value: 'blocks', label: 'Blocks', icon: <ViewModule sx={{ fontSize: 12 }} /> }, { value: 'code', label: 'Code', icon: <Code sx={{ fontSize: 12 }} /> }].map(opt => (
                  <Box key={opt.value} onClick={() => setConfig({ ...config, transformation_mode: opt.value })}
                    sx={{
                      px: 1.5, py: 0.4, borderRadius: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5,
                      bgcolor: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      background: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      border: '1px solid', borderColor: config.transformation_mode === opt.value ? '#8b5cf6' : '#3a3a5a',
                    }}>
                    <Box sx={{ color: config.transformation_mode === opt.value ? '#fff' : '#7070a0', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                    <Typography sx={{ fontSize: 10, fontWeight: config.transformation_mode === opt.value ? 600 : 400, color: config.transformation_mode === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: 10, color: '#7070a0' }}>Transformation Mode</Typography>
            </Box>

            {config.transformation_mode === 'blocks' ? (
              <Box>
                {config.selected_fields?.length > 0 && (
                  <Box sx={{ mb: 2, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a' }}>
                    <Typography sx={{ fontSize: 10, color: '#7070a0', mb: 1 }}>Selected fields ({config.selected_fields.length}):</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {config.selected_fields.map((fieldName: string, idx: number) => {
                        const field = config.parsed_fields.find((f: ParsedField) => f.name === fieldName);
                        return <Chip key={idx} label={fieldName} size="small" sx={{ bgcolor: field?.type === 'number' ? 'rgba(59, 130, 246, 0.2)' : field?.type === 'array' ? 'rgba(139, 92, 246, 0.2)' : '#3a3a5a', color: field?.type === 'number' ? '#3b82f6' : field?.type === 'array' ? '#8b5cf6' : '#e0e0e0', fontSize: 9, height: 20 }} />;
                      })}
                    </Box>
                  </Box>
                )}

                <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 1 }}>Add Block:</Typography>
                <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                  {[{ type: 'condition', label: '🔀 Condition', color: '#f59e0b' }, { type: 'set_value', label: '✏️ Set Value', color: '#22c55e' }, { type: 'transform', label: '🔄 Transform', color: '#3b82f6' }, { type: 'loop', label: '🔁 Loop', color: '#8b5cf6' }].map(block => (
                    <Button key={block.type} size="small" onClick={() => addBlock(block.type as TransformBlock['type'])}
                      sx={{ bgcolor: block.color + '20', color: block.color, border: `1px solid ${block.color}50`, fontSize: 11, '&:hover': { bgcolor: block.color + '30' } }}>
                      {block.label}
                    </Button>
                  ))}
                </Box>

                {config.transformation_blocks.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 4, color: '#505070' }}>
                    <Typography sx={{ fontSize: 32, mb: 1 }}>📦</Typography>
                    <Typography sx={{ fontSize: 12 }}>No blocks. Add a block above.</Typography>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {config.transformation_blocks.map((block: TransformBlock) => (
                      <Box key={block.id} sx={{ p: 1.5, borderRadius: 2, bgcolor: '#252540', border: '1px solid #3a3a5a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Typography sx={{ fontSize: 16 }}>{block.type === 'condition' ? '🔀' : block.type === 'set_value' ? '✏️' : block.type === 'transform' ? '🔄' : '🔁'}</Typography>
                          <Typography sx={{ fontSize: 12, color: '#e0e0e0' }}>{block.type === 'condition' ? 'Condition' : block.type === 'set_value' ? 'Set Value' : block.type === 'transform' ? 'Transform' : 'Loop'}</Typography>
                        </Box>
                        <IconButton size="small" onClick={() => removeBlock(block.id)} sx={{ color: '#ef4444' }}><Delete fontSize="small" /></IconButton>
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>
            ) : (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.5, fontWeight: 500, textAlign: 'right' }}>Transformation Code (JavaScript)</Typography>
                <Box sx={{ display: 'flex', gap: 2 }}>
                  {/* Sidebar */}
                  <Box sx={{ width: 180, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a', overflow: 'hidden', alignSelf: 'flex-start' }}>
                    {/* JS Functions */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, jsFunctions: !prev.jsFunctions }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#7070a0', transform: expandedNodes.jsFunctions ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Functions sx={{ fontSize: 14, color: '#8b5cf6' }} />
                        <Typography sx={{ fontSize: 10, color: '#b0b0d0', fontWeight: 500 }}>JS Functions</Typography>
                      </Box>
                      {expandedNodes.jsFunctions && (
                        <Box sx={{ maxHeight: 250, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { background: '#4a4a6a', borderRadius: 2 } }}>
                          {jsFunctionsConfig.categories.map((cat) => (
                            <Box key={cat.key}>
                              <Box onClick={() => setExpandedNodes(prev => ({ ...prev, [`fn_${cat.key}`]: !prev[`fn_${cat.key}`] }))}
                                sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.4, cursor: 'pointer', borderBottom: '1px solid #2a2a4a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                                <ChevronRight sx={{ fontSize: 12, color: cat.color, transform: expandedNodes[`fn_${cat.key}`] ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                                <Typography sx={{ fontSize: 9, color: cat.color, fontWeight: 500 }}>{cat.name}</Typography>
                                <Typography sx={{ fontSize: 8, color: '#5050a0', ml: 'auto' }}>({cat.functions.length})</Typography>
                              </Box>
                              {expandedNodes[`fn_${cat.key}`] && (
                                <Box sx={{ bgcolor: '#1a1a2e' }}>
                                  {cat.functions.map((fn, idx) => (
                                    <Tooltip key={idx} title={<Box sx={{ whiteSpace: 'pre-line', p: 0.5 }}><Typography sx={{ fontSize: 11, fontWeight: 600, color: '#fff', mb: 0.5 }}>{fn.name}</Typography><Typography sx={{ fontSize: 10, color: '#e0e0e0' }}>{fn.tip}</Typography></Box>} placement="left" arrow enterDelay={300}>
                                      <Box onDoubleClick={() => {
                                        const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                                        if (textarea) {
                                          const start = textarea.selectionStart;
                                          const end = textarea.selectionEnd;
                                          const text = config.transformation_code || '';
                                          setConfig({ ...config, transformation_code: text.substring(0, start) + fn.name + text.substring(end) });
                                        }
                                      }} sx={{ px: 1.5, py: 0.2, cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' } }}>
                                        <Typography sx={{ fontSize: 9, color: '#a78bfa', fontFamily: 'monospace' }}>{fn.name}</Typography>
                                        <Typography sx={{ fontSize: 7, color: '#5050a0' }}>{fn.desc}</Typography>
                                      </Box>
                                    </Tooltip>
                                  ))}
                                </Box>
                              )}
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Input Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, inputFields: !prev.inputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#7070a0', transform: expandedNodes.inputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Input sx={{ fontSize: 14, color: '#22c55e' }} />
                        <Typography sx={{ fontSize: 10, color: '#b0b0d0', fontWeight: 500 }}>Input Fields</Typography>
                      </Box>
                      {expandedNodes.inputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(config.selected_fields || []).length === 0 ? (
                            <Typography sx={{ fontSize: 8, color: '#6060a0', p: 1 }}>No fields selected</Typography>
                          ) : config.selected_fields.map((fieldName: string, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `input.${fieldName}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.25, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 9, color: '#4ade80', fontFamily: 'monospace' }}>input.{fieldName}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Output Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, outputFields: !prev.outputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#7070a0', transform: expandedNodes.outputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Output sx={{ fontSize: 14, color: '#f59e0b' }} />
                        <Typography sx={{ fontSize: 10, color: '#b0b0d0', fontWeight: 500 }}>Output Fields</Typography>
                      </Box>
                      {expandedNodes.outputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(config.output_mappings || []).length === 0 ? (
                            <Typography sx={{ fontSize: 8, color: '#6060a0', p: 1 }}>No output fields</Typography>
                          ) : config.output_mappings.map((mapping: any, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `output.${mapping.target}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.3, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 9, color: '#fbbf24', fontFamily: 'monospace' }}>output.{mapping.target}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>
                  </Box>

                  {/* Code Editor */}
                  <Box sx={{ flex: 1 }}>
                    <TextField fullWidth multiline rows={12} value={config.transformation_code}
                      onChange={(e) => setConfig({ ...config, transformation_code: e.target.value })}
                      placeholder={`// input - input object with all fields\n// output - output object to return\n\nconst result = {\n  fullName: input.firstName + ' ' + input.lastName,\n  isAdult: input.age >= 18,\n};\n\nreturn result;`}
                      sx={{ ...inputSx, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12, direction: 'ltr', textAlign: 'left' } }}
                    />
                  </Box>
                </Box>
              </Box>
            )}
          </Box>
        )}

        {/* OUTPUT FIELDS TAB */}
        {activeTab === 1 && (
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
              <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>Field Mappings (Input → Output)</Typography>
              <Button size="small" variant="outlined" onClick={() => {
                const selectedFields = config.selected_fields || [];
                if (selectedFields.length === 0) { setParseError('Please select fields in Input tab first'); return; }
                const newMappings = selectedFields.map((fieldName: string) => {
                  const parts = fieldName.split('.');
                  return { source: fieldName, target: parts[parts.length - 1] };
                });
                const newOutputFields = selectedFields.map((fieldName: string) => {
                  const field = config.parsed_fields.find((f: ParsedField) => f.name === fieldName);
                  const parts = fieldName.split('.');
                  return { name: parts[parts.length - 1], type: field?.type || 'string' };
                });
                setConfig({ ...config, output_mappings: newMappings, output_fields: newOutputFields });
              }} sx={{ fontSize: 10, color: '#22c55e', borderColor: '#22c55e', textTransform: 'none', py: 0.25 }}>
                🔄 Auto Map ({config.selected_fields?.length || 0} fields)
              </Button>
            </Box>
            
            {config.output_mappings.map((mapping: any, index: number) => (
              <Box key={index} sx={{ display: 'flex', gap: 1, mb: 1, alignItems: 'center' }}>
                <IconButton size="small" onClick={() => removeOutputMapping(index)} sx={{ color: '#ef4444' }}><Delete fontSize="small" /></IconButton>
                <FormControl size="small" sx={{ flex: 1 }}>
                  <Select value={mapping.source} onChange={(e) => updateOutputMapping(index, 'source', e.target.value)} displayEmpty sx={inputSx}
                    MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                    <MenuItem value="" disabled><em>Select source field</em></MenuItem>
                    {config.parsed_fields.map((f: ParsedField) => <MenuItem key={f.name} value={f.name}>{f.name}</MenuItem>)}
                  </Select>
                </FormControl>
                <Typography sx={{ color: '#6366f1' }}>→</Typography>
                <TextField size="small" value={mapping.target} onChange={(e) => updateOutputMapping(index, 'target', e.target.value)} placeholder="Output field name" sx={{ ...inputSx, flex: 1 }} />
              </Box>
            ))}
            
            <Button variant="text" size="small" startIcon={<Add />} onClick={addOutputMapping} sx={{ color: '#8b5cf6', mb: 3 }}>Add Mapping</Button>
          </Box>
        )}

        {/* LOCATION TAB */}
        {activeTab === 3 && (
          <Box>
            {/* Location Sub-Tabs */}
            <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 2, p: 0.5, mb: 2, border: '1px solid #3a3a5a' }}>
              {[
                { value: 0, label: 'Input', icon: <Download sx={{ fontSize: 14 }} /> },
                { value: 1, label: 'Output', icon: <Upload sx={{ fontSize: 14 }} /> },
              ].map((opt) => (
                <Box key={opt.value} onClick={() => setLocationSubTab(opt.value)}
                  sx={{
                    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                    py: 0.75, px: 1, borderRadius: 1.5, cursor: 'pointer', transition: 'all 0.2s',
                    bgcolor: locationSubTab === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                    background: locationSubTab === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                  }}>
                  <Box sx={{ color: locationSubTab === opt.value ? '#fff' : '#7070a0', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                  <Typography sx={{ fontSize: 11, fontWeight: locationSubTab === opt.value ? 600 : 400, color: locationSubTab === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                </Box>
              ))}
            </Box>

            {/* INPUT LOCATION SUB-TAB */}
            {locationSubTab === 0 && (
              <Box>
                <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 0.5 }}>
                  Input File Path (Landing Zone)
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1 }}>
                  <TextField
                    size="small"
                    fullWidth
                    value={config.input_file_path || ''}
                    onChange={(e) => setConfig({ ...config, input_file_path: e.target.value })}
                    placeholder={config.input_format === 'json' ? 'C:\\input\\data.json' : 'C:\\input\\data.csv'}
                    sx={{ ...inputSx, '& .MuiOutlinedInput-input': { py: 1, fontSize: 13, fontFamily: 'monospace' } }}
                  />
                  <FormControl size="small" sx={{ minWidth: 70 }}>
                    <Select
                      value={config.input_path_prefix || 'C:\\'}
                      onChange={(e) => setConfig({ ...config, input_path_prefix: e.target.value })}
                      sx={{ 
                        bgcolor: '#252540', 
                        '& .MuiSelect-select': { py: 0.75, px: 1, fontSize: 11, color: '#22c55e', fontFamily: 'monospace' },
                        '& fieldset': { borderColor: '#4a4a6a' },
                        '& .MuiSelect-icon': { color: '#7070a0' },
                      }}
                      MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 11 } } } }}
                    >
                      <MenuItem value="C:\">C:\</MenuItem>
                      <MenuItem value="D:\">D:\</MenuItem>
                      <MenuItem value="/">/ (Linux)</MenuItem>
                      <MenuItem value="./">./ (Relative)</MenuItem>
                    </Select>
                  </FormControl>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<FolderOpen sx={{ fontSize: 16 }} />}
                    onClick={async () => {
                      try {
                        // @ts-ignore
                        if (window.showDirectoryPicker) {
                          // @ts-ignore
                          const handle = await window.showDirectoryPicker();
                          const prefix = config.input_path_prefix || 'C:\\';
                          const ext = config.input_format === 'json' ? '.json' : '.csv';
                          setConfig({ ...config, input_file_path: prefix + handle.name + '/input' + ext });
                        } else {
                          alert('Browser does not support folder picker');
                        }
                      } catch (err: any) {
                        if (err.name !== 'AbortError') {
                          alert('Cannot select this folder. Try selecting a different folder.');
                        }
                      }
                    }}
                    sx={{ 
                      minWidth: 80, px: 1, py: 0.8, color: '#8b5cf6', borderColor: '#4a4a6a', fontSize: 11, whiteSpace: 'nowrap',
                      '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139, 92, 246, 0.1)' }
                    }}
                  >
                    Select
                  </Button>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
                  <Typography sx={{ fontSize: 9, color: '#7070a0', mr: 1 }}>Quick paths:</Typography>
                  {[
                    { label: 'C:\\input\\', path: 'C:\\input\\' },
                    { label: '/var/input/', path: '/var/input/' },
                    { label: './input/', path: './input/' },
                  ].map(p => (
                    <Chip 
                      key={p.label}
                      label={p.label} 
                      size="small"
                      onClick={() => {
                        const ext = config.input_format === 'json' ? 'data.json' : 'data.csv';
                        setConfig({ ...config, input_file_path: p.path + ext });
                      }}
                      sx={{ height: 18, fontSize: 9, bgcolor: '#252540', color: '#22c55e', cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' }, '& .MuiChip-label': { px: 0.75 } }} 
                    />
                  ))}
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                  <Typography sx={{ fontSize: 9, color: '#7070a0', mr: 1 }}>Wildcards:</Typography>
                  {[
                    { label: '*.json', desc: 'All JSON files' },
                    { label: '*.csv', desc: 'All CSV files' },
                    { label: '{{date}}', desc: 'Current date YYYY-MM-DD' },
                  ].map(p => (
                    <Tooltip key={p.label} title={p.desc} arrow>
                      <Chip 
                        label={p.label} 
                        size="small"
                        onClick={() => setConfig({ ...config, input_file_path: (config.input_file_path || '') + p.label })}
                        sx={{ height: 18, fontSize: 9, bgcolor: '#252540', color: '#a78bfa', cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' }, '& .MuiChip-label': { px: 0.75 } }} 
                      />
                    </Tooltip>
                  ))}
                </Box>
              </Box>
            )}

            {/* OUTPUT LOCATION SUB-TAB */}
            {locationSubTab === 1 && (
              <Box>
                {/* Output Destination */}
                <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 0.75 }}>Output Destination</Typography>
                <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 2, p: 0.5, mb: 2, border: '1px solid #3a3a5a' }}>
                  {[
                    { value: 'variable', label: 'Variable', icon: <Code sx={{ fontSize: 14 }} /> },
                    { value: 'file', label: 'File', icon: <InsertDriveFile sx={{ fontSize: 14 }} /> },
                  ].map((opt) => (
                    <Box key={opt.value} onClick={() => setConfig({ ...config, output_destination: opt.value })}
                      sx={{
                        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                        py: 0.75, px: 1, borderRadius: 1.5, cursor: 'pointer', transition: 'all 0.2s',
                        bgcolor: config.output_destination === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                        background: config.output_destination === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                      }}>
                      <Box sx={{ color: config.output_destination === opt.value ? '#fff' : '#7070a0', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                      <Typography sx={{ fontSize: 11, fontWeight: config.output_destination === opt.value ? 600 : 400, color: config.output_destination === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                    </Box>
                  ))}
                </Box>

                {/* Variable Name (when output to variable) */}
                {config.output_destination === 'variable' && (
                  <Box sx={{ mb: 2 }}>
                    <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 0.5 }}>Variable Name</Typography>
                    <TextField
                      size="small"
                      value={config.output_variable_name || 'TransformResult'}
                      onChange={(e) => setConfig({ ...config, output_variable_name: e.target.value })}
                      placeholder="TransformResult"
                      sx={{ ...inputSx, width: 200, '& .MuiOutlinedInput-input': { py: 0.75, fontSize: 12 } }}
                    />
                  </Box>
                )}

                {/* File Path (when output to file) */}
                {config.output_destination === 'file' && (
                  <Box sx={{ mb: 2 }}>
                    <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 0.5 }}>
                      Server File Path
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1 }}>
                      <TextField
                        size="small"
                        fullWidth
                        value={config.output_file_path || ''}
                        onChange={(e) => setConfig({ ...config, output_file_path: e.target.value })}
                        placeholder={config.output_format === 'json' ? 'C:\\output\\data.json' : 'C:\\output\\data.csv'}
                        sx={{ ...inputSx, '& .MuiOutlinedInput-input': { py: 1, fontSize: 13, fontFamily: 'monospace' } }}
                      />
                      <FormControl size="small" sx={{ minWidth: 70 }}>
                        <Select
                          value={config.output_path_prefix || 'C:\\'}
                          onChange={(e) => setConfig({ ...config, output_path_prefix: e.target.value })}
                          sx={{ 
                            bgcolor: '#252540', 
                            '& .MuiSelect-select': { py: 0.75, px: 1, fontSize: 11, color: '#22c55e', fontFamily: 'monospace' },
                            '& fieldset': { borderColor: '#4a4a6a' },
                            '& .MuiSelect-icon': { color: '#7070a0' },
                          }}
                          MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 11 } } } }}
                        >
                          <MenuItem value="C:\">C:\</MenuItem>
                          <MenuItem value="D:\">D:\</MenuItem>
                          <MenuItem value="/">/ (Linux)</MenuItem>
                          <MenuItem value="./">./ (Relative)</MenuItem>
                        </Select>
                      </FormControl>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<FolderOpen sx={{ fontSize: 16 }} />}
                        onClick={async () => {
                          try {
                            // @ts-ignore
                            if (window.showDirectoryPicker) {
                              // @ts-ignore
                              const handle = await window.showDirectoryPicker();
                              const prefix = config.output_path_prefix || 'C:\\';
                              const ext = config.output_format === 'json' ? '.json' : '.csv';
                              setConfig({ ...config, output_file_path: prefix + handle.name + '/output' + ext });
                            } else {
                              alert('Browser does not support folder picker');
                            }
                          } catch (err: any) {
                            if (err.name !== 'AbortError') {
                              alert('Cannot select this folder. Try selecting a different folder.');
                            }
                          }
                        }}
                        sx={{ 
                          minWidth: 80, px: 1, py: 0.8, color: '#8b5cf6', borderColor: '#4a4a6a', fontSize: 11, whiteSpace: 'nowrap',
                          '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139, 92, 246, 0.1)' }
                        }}
                      >
                        Select
                      </Button>
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
                      <Typography sx={{ fontSize: 9, color: '#7070a0', mr: 1 }}>Quick paths:</Typography>
                      {[
                        { label: 'C:\\output\\', path: 'C:\\output\\' },
                        { label: '/var/output/', path: '/var/output/' },
                        { label: './output/', path: './output/' },
                      ].map(p => (
                        <Chip 
                          key={p.label}
                          label={p.label} 
                          size="small"
                          onClick={() => {
                            const ext = config.output_format === 'json' ? 'data.json' : 'data.csv';
                            setConfig({ ...config, output_file_path: p.path + ext });
                          }}
                          sx={{ height: 18, fontSize: 9, bgcolor: '#252540', color: '#22c55e', cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' }, '& .MuiChip-label': { px: 0.75 } }} 
                        />
                      ))}
                    </Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      <Typography sx={{ fontSize: 9, color: '#7070a0', mr: 1 }}>Add to name:</Typography>
                      {[
                        { label: '{{date}}', desc: 'YYYY-MM-DD' },
                        { label: '{{time}}', desc: 'HH-MM-SS' },
                      ].map(p => (
                        <Tooltip key={p.label} title={p.desc} arrow>
                          <Chip 
                            label={p.label} 
                            size="small"
                            onClick={() => setConfig({ ...config, output_file_path: (config.output_file_path || '').replace(/\.(json|csv)$/, `_${p.label}.$1`) || p.label })}
                            sx={{ height: 18, fontSize: 9, bgcolor: '#252540', color: '#a78bfa', cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' }, '& .MuiChip-label': { px: 0.75 } }} 
                          />
                        </Tooltip>
                      ))}
                    </Box>
                  </Box>
                )}

                {/* Output Format */}
                <Typography sx={{ fontSize: 11, color: '#7070a0', mb: 0.75 }}>Output Format</Typography>
                <Box sx={{ display: 'flex', bgcolor: '#1a1a2e', borderRadius: 2, p: 0.5, mb: 2, border: '1px solid #3a3a5a' }}>
                  {[{ value: 'json', label: 'JSON', icon: <DataObject sx={{ fontSize: 14 }} /> }, { value: 'delimited', label: 'CSV/TSV', icon: <InsertDriveFile sx={{ fontSize: 14 }} /> }].map((opt) => (
                    <Box key={opt.value} onClick={() => setConfig({ ...config, output_format: opt.value })}
                      sx={{
                        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
                        py: 0.75, px: 1, borderRadius: 1.5, cursor: 'pointer', transition: 'all 0.2s',
                        bgcolor: config.output_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                        background: config.output_format === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                      }}>
                      <Box sx={{ color: config.output_format === opt.value ? '#fff' : '#7070a0', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                      <Typography sx={{ fontSize: 11, fontWeight: config.output_format === opt.value ? 600 : 400, color: config.output_format === opt.value ? '#fff' : '#8080a0' }}>{opt.label}</Typography>
                    </Box>
                  ))}
                </Box>

                {config.output_format === 'delimited' && (
                  <Box sx={{ mb: 3 }}>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.5, fontWeight: 500 }}>Output Delimiter</Typography>
                    <FormControl size="small" sx={{ width: 150 }}>
                      <Select value={config.output_delimiter} onChange={(e) => setConfig({ ...config, output_delimiter: e.target.value })} sx={inputSx}
                        MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                        <MenuItem value=",">, (Comma)</MenuItem>
                        <MenuItem value=";">; (Semicolon)</MenuItem>
                        <MenuItem value="\t">Tab</MenuItem>
                        <MenuItem value="|">| (Pipe)</MenuItem>
                      </Select>
                    </FormControl>
                  </Box>
                )}

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 1, fontWeight: 500 }}>Output Preview</Typography>
                <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #3a3a5a', fontFamily: 'monospace', fontSize: 11, color: '#c0c0e0', maxHeight: 200, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                  {config.output_format === 'json' ? (
                    <pre style={{ margin: 0 }}>{JSON.stringify(Object.fromEntries((config.output_mappings || []).map((m: any) => [m.target || 'field', `<${m.source || 'value'}>`])), null, 2)}</pre>
                  ) : (
                    <>
                      <Box sx={{ color: '#8b5cf6', mb: 0.5 }}>{(config.output_mappings || []).map((m: any) => m.target || 'field').join(config.output_delimiter || ',')}</Box>
                      <Box sx={{ color: '#7070a0' }}>{(config.output_mappings || []).map((m: any) => `<${m.source || 'value'}>`).join(config.output_delimiter || ',')}</Box>
                    </>
                  )}
                </Box>
              </Box>
            )}
          </Box>
        )}
      </Box>

      {/* Footer - Compact */}
      <Box sx={{ display: 'flex', gap: 1, px: 2, py: 1, borderTop: '1px solid #3a3a5a', bgcolor: '#252540', flexShrink: 0 }}>
        <Button variant="contained" size="small" startIcon={<Save sx={{ fontSize: 14 }} />} onClick={handleSave}
          sx={{ px: 2, py: 0.5, fontSize: 12, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontWeight: 600, boxShadow: '0 2px 8px rgba(99, 102, 241, 0.3)', '&:hover': { background: 'linear-gradient(135deg, #5558e8, #7c4fe0)' } }}>
          Save
        </Button>
        <Button variant="outlined" size="small" onClick={onClose} sx={{ px: 2, py: 0.5, fontSize: 12, color: '#a0a0c0', borderColor: '#4a4a6a', '&:hover': { borderColor: '#6a6a8a', bgcolor: 'rgba(100, 100, 140, 0.1)' } }}>
          Cancel
        </Button>
      </Box>
    </Box>
  );
}

