import React from 'react';
import { Box, Typography, Chip } from '@mui/material';
import { ChevronRight } from '@mui/icons-material';

export interface ParsedField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  sample?: string;
}

export function JsonTreeView({
  data, expandedJsonNodes, toggleJsonNode,
}: {
  data: any;
  expandedJsonNodes: Set<string>;
  toggleJsonNode: (path: string) => void;
}) {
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
              fontSize: 13.5, 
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
                      <span style={{ color: '#cbd5e1', marginRight: 4 }}>{key}:</span>
                      {renderJsonTree(value, childPath, depth + 1)}
                    </Box>
                  ) : (
                    <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                      <span style={{ color: '#f8fafc', marginRight: 4 }}>"{key}":</span>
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
  return <>{renderJsonTree(data)}</>;
}

export function ParsedFieldsTreeView({
  parsedFields, selectedFields, onChangeSelected, expandedNodes, toggleNode,
}: {
  parsedFields: ParsedField[];
  selectedFields: string[];
  onChangeSelected: (next: string[]) => void;
  expandedNodes: Record<string, boolean>;
  toggleNode: (path: string) => void;
}) {
  const config = { parsed_fields: parsedFields, selected_fields: selectedFields };
  const setConfig = (next: any) => onChangeSelected(next.selected_fields || []);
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
                const selected: string[] = config.selected_fields || [];
                const prefix1 = `${field.name}.`;
                const prefix2 = `${fullPath}.`;
                const isTargetOrDescendant = (name: string) =>
                  name === field.name || name.startsWith(prefix1) || name.startsWith(prefix2);

                if (isSelected) {
                  setConfig({
                    ...config,
                    selected_fields: selected.filter((n: string) => !isTargetOrDescendant(n)),
                  });
                } else {
                  const descendants = (config.parsed_fields || [])
                    .map((f: ParsedField) => f.name)
                    .filter((n: string) => isTargetOrDescendant(n));
                  const merged = Array.from(new Set([...selected, field.name, ...descendants]));
                  setConfig({ ...config, selected_fields: merged });
                }
              }
            }}
          >
            {depth > 0 && (
              <Box sx={{ display: 'flex', alignItems: 'center', color: '#5a5a7a', fontSize: 11.5, fontFamily: 'monospace', userSelect: 'none' }}>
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
                {isSelected && <Typography sx={{ fontSize: 11.5, color: '#fff', lineHeight: 1 }}>✓</Typography>}
              </Box>
            )}
            
            {hasChildren && (
              <Box 
                onClick={(e) => { e.stopPropagation(); toggleNode(fullPath); }}
                sx={{ cursor: 'pointer', display: 'flex', alignItems: 'center', px: 0.25, '&:hover': { color: '#8b5cf6' } }}
              >
                <Typography sx={{ fontSize: 13.5, color: '#6366f1' }}>
                  {expandedNodes[fullPath] ? '📂' : '📁'}
                </Typography>
              </Box>
            )}
            
            <Typography 
              onClick={(e) => { if (hasChildren) { e.stopPropagation(); toggleNode(fullPath); } }}
              sx={{ 
                fontSize: 13.5, color: field ? (isSelected ? '#fff' : '#c0c0e0') : '#cbd5e1',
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
                         field.type === 'object' ? '#22c55e' : '#e2e8f0',
                  fontSize: 12.5, '& .MuiChip-label': { px: 0.5, py: 0 },
                }}
              />
            )}
          </Box>
          
          {hasChildren && expandedNodes[fullPath] && renderTree(item._children, depth + 1, fullPath)}
        </Box>
      );
    });
  };

  return <>{renderTree(buildTree(parsedFields))}</>;
}
