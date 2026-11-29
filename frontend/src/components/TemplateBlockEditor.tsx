/**
 * Visual Block Editor for Templates
 * Scratch-style drag & drop interface for building template display code
 */
import React, { useState, useCallback, useEffect } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  IconButton,
  TextField,
  Select,
  MenuItem,
  FormControl,
  Tooltip,
  Chip,
  Divider,
  Menu,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  Delete,
  Add,
  DragIndicator,
  Loop,
  Code,
  TextFields,
  Link as LinkIcon,
  Remove,
  KeyboardArrowUp,
  KeyboardArrowDown,
} from '@mui/icons-material';
import { useLabels } from '../contexts/LabelsContext';
import { API_BASE_URL } from '../config';

// Block types
type BlockType = 'text' | 'field' | 'loop' | 'condition' | 'link' | 'separator' | 'newline';

interface Block {
  id: string;
  type: BlockType;
  value: string;
  children?: Block[];
  // For conditions
  conditionField?: string;
  conditionOperator?: string;
  conditionValue?: string;
  // For links
  linkUrl?: string;
}

interface TemplateBlockEditorProps {
  availableFields: string[];
  arrayFields: string[];
  initialBlocks?: Block[];
  initialCode?: string; // If provided, will parse code into blocks
  onChange: (blocks: Block[], generatedCode: string) => void;
}

// Generate unique ID
const generateBlockId = () => `block-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

/**
 * Parse Handlebars code into Block structures
 * Supports: {{#each}}, {{#if}}, {{field}}, [text](url), ---, newlines
 */
const parseCodeToBlocks = (code: string): Block[] => {
  if (!code || code.trim() === '') return [];
  
  const blocks: Block[] = [];
  let remaining = code;
  
  const parseContent = (content: string): Block[] => {
    const result: Block[] = [];
    let rest = content;
    
    while (rest.length > 0) {
      // Check for {{#each ARRAY}}...{{/each}}
      const eachMatch = rest.match(/^\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/);
      if (eachMatch) {
        result.push({
          id: generateBlockId(),
          type: 'loop',
          value: eachMatch[1],
          children: parseContent(eachMatch[2].trim()),
        });
        rest = rest.slice(eachMatch[0].length);
        continue;
      }
      
      // Check for {{#if CONDITION}}...{{/if}} or {{#if CONDITION}}...{{else}}...{{/if}}
      const ifMatch = rest.match(/^\{\{#if\s+([^}]+)\}\}([\s\S]*?)\{\{\/if\}\}/);
      if (ifMatch) {
        result.push({
          id: generateBlockId(),
          type: 'condition',
          value: '',
          conditionField: ifMatch[1].trim(),
          children: parseContent(ifMatch[2].replace(/\{\{else\}\}[\s\S]*$/, '').trim()),
        });
        rest = rest.slice(ifMatch[0].length);
        continue;
      }
      
      // Check for [text](url) - markdown links
      const linkMatch = rest.match(/^\[([^\]]*)\]\(([^)]*)\)/);
      if (linkMatch) {
        result.push({
          id: generateBlockId(),
          type: 'link',
          value: linkMatch[1],
          linkUrl: linkMatch[2],
        });
        rest = rest.slice(linkMatch[0].length);
        continue;
      }
      
      // Check for {{field}} - simple field reference
      const fieldMatch = rest.match(/^\{\{([^#/][^}]*)\}\}/);
      if (fieldMatch) {
        result.push({
          id: generateBlockId(),
          type: 'field',
          value: fieldMatch[1].trim(),
        });
        rest = rest.slice(fieldMatch[0].length);
        continue;
      }
      
      // Check for separator (---, ───, etc.)
      const sepMatch = rest.match(/^[\-─]{3,}/);
      if (sepMatch) {
        result.push({
          id: generateBlockId(),
          type: 'separator',
          value: '---',
        });
        rest = rest.slice(sepMatch[0].length);
        continue;
      }
      
      // Check for newline
      if (rest.startsWith('\n')) {
        result.push({
          id: generateBlockId(),
          type: 'newline',
          value: '',
        });
        rest = rest.slice(1);
        continue;
      }
      
      // Otherwise, it's text - collect until next special pattern
      const nextSpecial = rest.search(/\{\{|^\[.*\]\(|\n|[\-─]{3,}/);
      if (nextSpecial === -1) {
        // Rest is all text
        if (rest.trim()) {
          result.push({
            id: generateBlockId(),
            type: 'text',
            value: rest,
          });
        }
        break;
      } else if (nextSpecial === 0) {
        // Should not happen, but handle by taking one char
        result.push({
          id: generateBlockId(),
          type: 'text',
          value: rest.charAt(0),
        });
        rest = rest.slice(1);
      } else {
        // Text before next special
        const textPart = rest.slice(0, nextSpecial);
        if (textPart.trim()) {
          result.push({
            id: generateBlockId(),
            type: 'text',
            value: textPart,
          });
        }
        rest = rest.slice(nextSpecial);
      }
    }
    
    return result;
  };
  
  return parseContent(remaining);
};

// Block colors matching advanced workflow style
const blockColors: Record<BlockType, { bg: string; border: string; icon: string }> = {
  text: { bg: '#22c55e', border: '#16a34a', icon: '📝' },
  field: { bg: '#3b82f6', border: '#2563eb', icon: '🔤' },
  loop: { bg: '#f59e0b', border: '#d97706', icon: '🔄' },
  condition: { bg: '#8b5cf6', border: '#7c3aed', icon: '❓' },
  link: { bg: '#ec4899', border: '#db2777', icon: '🔗' },
  separator: { bg: '#6b7280', border: '#4b5563', icon: '➖' },
  newline: { bg: '#6b7280', border: '#4b5563', icon: '↵' },
};

// Block label keys for i18n - actual text loaded from useLabels
const blockLabelKeys: Record<BlockType, string> = {
  text: 'block_text',
  field: 'block_field',
  loop: 'block_loop',
  condition: 'block_condition',
  link: 'block_link',
  separator: 'block_separator',
  newline: 'block_newline',
};

// Link template interface
interface LinkTemplate {
  key: string;
  name: string;
  pattern: string;
  icon: string;
  paramName: string | null;
}

// Default link templates (fallback if API fails)
const DEFAULT_LINK_TEMPLATES: LinkTemplate[] = [
  { key: 'link_home', name: 'Home', pattern: '/', icon: '🏠', paramName: null },
  { key: 'link_flow_editor', name: 'Flow editor', pattern: '/advanced-workflow', icon: '🧩', paramName: null },
  { key: 'link_state_flows', name: 'State flows', pattern: '/state-machine', icon: '🔀', paramName: null },
  { key: 'link_external', name: 'External link', pattern: 'https://{{url}}', icon: '🌐', paramName: 'url' },
];

export const TemplateBlockEditor: React.FC<TemplateBlockEditorProps> = ({
  availableFields,
  arrayFields,
  initialBlocks = [],
  initialCode,
  onChange,
}) => {
  const { t } = useLabels();
  
  // Initialize blocks - prefer parsing from code if provided
  const [blocks, setBlocks] = useState<Block[]>(() => {
    if (initialCode && initialCode.trim()) {
      const parsedBlocks = parseCodeToBlocks(initialCode);
      if (parsedBlocks.length > 0) {
        return parsedBlocks;
      }
    }
    return initialBlocks;
  });
  
  // Track if we need to re-parse when code changes externally
  const [lastParsedCode, setLastParsedCode] = useState<string>(initialCode || '');
  
  // Re-parse blocks when initialCode changes significantly
  useEffect(() => {
    if (initialCode && initialCode !== lastParsedCode) {
      const parsedBlocks = parseCodeToBlocks(initialCode);
      if (parsedBlocks.length > 0) {
        setBlocks(parsedBlocks);
        setLastParsedCode(initialCode);
      }
    }
  }, [initialCode, lastParsedCode]);
  const [draggedBlock, setDraggedBlock] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<{ el: HTMLElement; parentId: string } | null>(null);
  const [linkMenuAnchor, setLinkMenuAnchor] = useState<{ el: HTMLElement; blockId: string } | null>(null);
  const [linkTemplates, setLinkTemplates] = useState<LinkTemplate[]>(DEFAULT_LINK_TEMPLATES);


  // Use the top-level generateBlockId function

  // Add new block
  const addBlock = (type: BlockType, parentId?: string) => {
    const newBlock: Block = {
      id: generateBlockId(),
      type,
      value: type === 'text' ? t('new_text', 'New text') : 
             type === 'field' ? (availableFields[0] || 'field') :
             type === 'loop' ? (arrayFields[0] || 'items') :
             type === 'separator' ? '---' :
             type === 'newline' ? '' : '',
      children: type === 'loop' || type === 'condition' ? [] : undefined,
    };

    if (parentId) {
      setBlocks(prev => updateBlockChildren(prev, parentId, children => [...children, newBlock]));
    } else {
      setBlocks(prev => [...prev, newBlock]);
    }
  };

  // Update block children helper
  const updateBlockChildren = (
    blockList: Block[],
    parentId: string,
    updater: (children: Block[]) => Block[]
  ): Block[] => {
    return blockList.map(block => {
      if (block.id === parentId) {
        return { ...block, children: updater(block.children || []) };
      }
      if (block.children) {
        return { ...block, children: updateBlockChildren(block.children, parentId, updater) };
      }
      return block;
    });
  };

  // Update block
  const updateBlock = (blockId: string, updates: Partial<Block>) => {
    const updateInList = (list: Block[]): Block[] => {
      return list.map(block => {
        if (block.id === blockId) {
          return { ...block, ...updates };
        }
        if (block.children) {
          return { ...block, children: updateInList(block.children) };
        }
        return block;
      });
    };
    setBlocks(prev => updateInList(prev));
  };

  // Delete block
  const deleteBlock = (blockId: string) => {
    const deleteFromList = (list: Block[]): Block[] => {
      return list
        .filter(block => block.id !== blockId)
        .map(block => {
          if (block.children) {
            return { ...block, children: deleteFromList(block.children) };
          }
          return block;
        });
    };
    setBlocks(prev => deleteFromList(prev));
  };

  // Move block up/down
  const moveBlock = (blockId: string, direction: 'up' | 'down') => {
    const moveInList = (list: Block[]): Block[] => {
      const index = list.findIndex(b => b.id === blockId);
      if (index === -1) {
        return list.map(block => {
          if (block.children) {
            return { ...block, children: moveInList(block.children) };
          }
          return block;
        });
      }
      
      const newIndex = direction === 'up' ? index - 1 : index + 1;
      if (newIndex < 0 || newIndex >= list.length) return list;
      
      const newList = [...list];
      [newList[index], newList[newIndex]] = [newList[newIndex], newList[index]];
      return newList;
    };
    setBlocks(prev => moveInList(prev));
  };

  // Generate Handlebars code from blocks
  const generateCode = useCallback((blockList: Block[]): string => {
    return blockList.map(block => {
      switch (block.type) {
        case 'text':
          return block.value;
        case 'field':
          return `{{${block.value}}}`;
        case 'loop':
          const loopContent = block.children ? generateCode(block.children) : '';
          return `{{#each ${block.value}}}\n${loopContent}\n{{/each}}`;
        case 'condition':
          const condContent = block.children ? generateCode(block.children) : '';
          if (block.conditionOperator && block.conditionValue) {
            return `{{#if (${block.conditionOperator} ${block.conditionField} "${block.conditionValue}")}}\n${condContent}\n{{/if}}`;
          }
          return `{{#if ${block.conditionField}}}\n${condContent}\n{{/if}}`;
        case 'link':
          return `[${block.value}](${block.linkUrl || ''})`;
        case 'separator':
          return '---';
        case 'newline':
          return '\n';
        default:
          return '';
      }
    }).join('');
  }, []);

  // Update parent when blocks change
  React.useEffect(() => {
    const code = generateCode(blocks);
    onChange(blocks, code);
  }, [blocks, generateCode, onChange]);

  // Render a single block
  const renderBlock = (block: Block, depth: number = 0) => {
    const colors = blockColors[block.type];
    const isContainer = block.type === 'loop' || block.type === 'condition';

    return (
      <Box key={block.id} sx={{ mb: 1, ml: depth * 2 }}>
        <Paper
          sx={{
            bgcolor: colors.bg,
            border: `2px solid ${colors.border}`,
            borderRadius: 2,
            p: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            cursor: 'grab',
            transition: 'all 0.2s',
            '&:hover': {
              boxShadow: `0 0 0 2px ${colors.border}`,
            },
          }}
        >
          {/* Drag handle */}
          <DragIndicator sx={{ color: 'rgba(255,255,255,0.7)', fontSize: 18 }} />
          
          {/* Icon */}
          <Typography sx={{ fontSize: 16 }}>{colors.icon}</Typography>
          
          {/* Block content based on type */}
          {block.type === 'text' && (
            <TextField
              size="small"
              value={block.value}
              onChange={(e) => updateBlock(block.id, { value: e.target.value })}
              sx={{
                flex: 1,
                '& .MuiOutlinedInput-root': {
                  bgcolor: 'rgba(255,255,255,0.9)',
                  fontSize: 12,
                  '& fieldset': { borderColor: 'transparent' },
                },
                '& .MuiOutlinedInput-input': { py: 0.5, px: 1 },
              }}
            />
          )}

          {block.type === 'field' && (
            <FormControl size="small" sx={{ flex: 1 }}>
              <Select
                value={block.value}
                onChange={(e) => updateBlock(block.id, { value: e.target.value })}
                sx={{
                  bgcolor: 'rgba(255,255,255,0.9)',
                  fontSize: 12,
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'transparent' },
                  '& .MuiSelect-select': { py: 0.5, px: 1 },
                }}
              >
                {availableFields.map(field => (
                  <MenuItem key={field} value={field} sx={{ fontSize: 12 }}>{field}</MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {block.type === 'loop' && (
            <FormControl size="small" sx={{ flex: 1 }}>
              <Select
                value={block.value}
                onChange={(e) => updateBlock(block.id, { value: e.target.value })}
                sx={{
                  bgcolor: 'rgba(255,255,255,0.9)',
                  fontSize: 12,
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'transparent' },
                  '& .MuiSelect-select': { py: 0.5, px: 1 },
                }}
              >
                {arrayFields.map(field => (
                  <MenuItem key={field} value={field} sx={{ fontSize: 12 }}>
                    {t('for_each_item_in', 'For each item in ')}{field}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {block.type === 'link' && (
            <>
              <TextField
                size="small"
                placeholder={t('text_placeholder', 'Text')}
                value={block.value}
                onChange={(e) => updateBlock(block.id, { value: e.target.value })}
                sx={{
                  width: 100,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: 'rgba(255,255,255,0.9)',
                    fontSize: 12,
                    '& fieldset': { borderColor: 'transparent' },
                  },
                  '& .MuiOutlinedInput-input': { py: 0.5, px: 1 },
                }}
              />
              {/* Link type selector button */}
              <Button
                size="small"
                onClick={(e) => setLinkMenuAnchor({ el: e.currentTarget, blockId: block.id })}
                sx={{
                  bgcolor: 'rgba(255,255,255,0.9)',
                  color: '#333',
                  fontSize: 11,
                  py: 0.5,
                  px: 1,
                  minWidth: 'auto',
                  textTransform: 'none',
                  '&:hover': { bgcolor: 'rgba(255,255,255,1)' },
                }}
              >
                {block.linkUrl ? 
                  linkTemplates.find(lt => block.linkUrl?.includes(lt.pattern.split('{{')[0]))?.icon || '🔗' 
                  : t('select_link_type', 'Select link type')}
              </Button>
              <TextField
                size="small"
                placeholder="URL"
                value={block.linkUrl || ''}
                onChange={(e) => updateBlock(block.id, { linkUrl: e.target.value })}
                sx={{
                  flex: 1,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: 'rgba(255,255,255,0.9)',
                    fontSize: 12,
                    '& fieldset': { borderColor: 'transparent' },
                  },
                  '& .MuiOutlinedInput-input': { py: 0.5, px: 1 },
                }}
              />
            </>
          )}

          {(block.type === 'separator' || block.type === 'newline') && (
            <Typography sx={{ color: 'white', fontSize: 12, flex: 1 }}>
              {t(blockLabelKeys[block.type])}
            </Typography>
          )}

          {/* Action buttons */}
          <Box sx={{ display: 'flex', gap: 0.25 }}>
            <IconButton size="small" onClick={() => moveBlock(block.id, 'up')} sx={{ color: 'white', p: 0.25 }}>
              <KeyboardArrowUp sx={{ fontSize: 16 }} />
            </IconButton>
            <IconButton size="small" onClick={() => moveBlock(block.id, 'down')} sx={{ color: 'white', p: 0.25 }}>
              <KeyboardArrowDown sx={{ fontSize: 16 }} />
            </IconButton>
            <IconButton size="small" onClick={() => deleteBlock(block.id)} sx={{ color: 'white', p: 0.25 }}>
              <Delete sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>
        </Paper>

        {/* Children for containers */}
        {isContainer && (
          <Box sx={{ 
            ml: 2, 
            mt: 0.5, 
            pl: 1.5, 
            borderLeft: `3px solid ${colors.border}`,
            minHeight: 40,
          }}>
            {block.children?.map(child => renderBlock(child, depth + 1))}
            
            {/* Add button inside container - opens menu */}
            <Button
              size="small"
              startIcon={<Add />}
              onClick={(e) => setMenuAnchor({ el: e.currentTarget, parentId: block.id })}
              sx={{ 
                color: colors.border, 
                fontSize: 10, 
                mt: 0.5,
                '&:hover': { bgcolor: `${colors.bg}20` },
              }}
            >
              + {t('add_to_loop', 'Add inside loop')}
            </Button>
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', gap: 2, height: '100%' }}>
      {/* Toolbox */}
      <Paper sx={{ 
        width: 160, 
        bgcolor: '#1a1a2e', 
        border: '1px solid #3d3d54', 
        borderRadius: 2,
        p: 1.5,
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
      }}>
        <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 1 }}>
          🧩 {t('blocks_title', 'Blocks')}
        </Typography>
        
        {(Object.keys(blockColors) as BlockType[]).map(type => (
          <Button
            key={type}
            size="small"
            startIcon={<span>{blockColors[type].icon}</span>}
            onClick={() => addBlock(type)}
            sx={{
              justifyContent: 'flex-start',
              bgcolor: blockColors[type].bg,
              color: 'white',
              fontSize: 11,
              py: 0.5,
              '&:hover': { 
                bgcolor: blockColors[type].border,
                boxShadow: `0 0 0 2px ${blockColors[type].border}`,
              },
            }}
          >
            {t(blockLabelKeys[type])}
          </Button>
        ))}
      </Paper>

      {/* Canvas */}
      <Box sx={{ 
        flex: 1, 
        bgcolor: '#0f0f1e', 
        border: '1px solid #3d3d54', 
        borderRadius: 2,
        p: 2,
        overflowY: 'auto',
        backgroundImage: 'linear-gradient(#1a1a2e 1px, transparent 1px), linear-gradient(90deg, #1a1a2e 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}>
        {blocks.length === 0 ? (
          <Box sx={{ 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            height: '100%',
            color: '#505070',
            flexDirection: 'column',
            gap: 1,
          }}>
            <Typography sx={{ fontSize: 32 }}>🧩</Typography>
            <Typography sx={{ fontSize: 12 }}>{t('click_to_add', 'Click a block to add')}</Typography>
          </Box>
        ) : (
          blocks.map(block => renderBlock(block))
        )}
      </Box>

      {/* Preview */}
      <Paper sx={{ 
        width: 200, 
        bgcolor: '#1a1a2e', 
        border: '1px solid #3d3d54', 
        borderRadius: 2,
        p: 1.5,
        display: 'flex',
        flexDirection: 'column',
      }}>
        <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 1 }}>
          👁️ {t('preview_title', 'Preview')}
        </Typography>
        <Box sx={{ 
          flex: 1, 
          bgcolor: '#0f0f1e', 
          borderRadius: 1, 
          p: 1,
          overflowY: 'auto',
        }}>
          <Typography sx={{ 
            fontSize: 10, 
            color: '#a0a0c0', 
            fontFamily: 'monospace',
            whiteSpace: 'pre-wrap',
          }}>
            {generateCode(blocks) || `(${t('empty', 'Empty')})`}
          </Typography>
        </Box>
      </Paper>

      {/* Menu for adding blocks inside containers */}
      <Menu
        anchorEl={menuAnchor?.el}
        open={Boolean(menuAnchor)}
        onClose={() => setMenuAnchor(null)}
        PaperProps={{
          sx: {
            bgcolor: '#1a1a2e',
            border: '1px solid #3d3d54',
            minWidth: 160,
          }
        }}
      >
        {(['text', 'field', 'link', 'separator', 'newline'] as BlockType[]).map(type => (
          <MenuItem
            key={type}
            onClick={() => {
              if (menuAnchor) {
                addBlock(type, menuAnchor.parentId);
                setMenuAnchor(null);
              }
            }}
            sx={{
              py: 1,
              '&:hover': { bgcolor: `${blockColors[type].bg}30` },
            }}
          >
            <ListItemIcon sx={{ minWidth: 32 }}>
              <Box
                sx={{
                  width: 24,
                  height: 24,
                  borderRadius: 1,
                  bgcolor: blockColors[type].bg,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                }}
              >
                {blockColors[type].icon}
              </Box>
            </ListItemIcon>
            <ListItemText 
              primary={t(blockLabelKeys[type])} 
              sx={{ '& .MuiTypography-root': { color: 'white', fontSize: 12 } }}
            />
          </MenuItem>
        ))}
      </Menu>

      {/* Menu for selecting link type */}
      <Menu
        anchorEl={linkMenuAnchor?.el}
        open={Boolean(linkMenuAnchor)}
        onClose={() => setLinkMenuAnchor(null)}
        PaperProps={{
          sx: {
            bgcolor: 'white',
            border: '1px solid #ddd',
            minWidth: 200,
            maxHeight: 400,
          }
        }}
      >
        <Typography sx={{ px: 2, py: 1, fontSize: 11, color: '#666', fontWeight: 600 }}>
          {t('select_link_type', 'Select link type')}:
        </Typography>
        <Divider />
        {linkTemplates.map((linkTpl) => (
          <MenuItem
            key={linkTpl.key || linkTpl.name}
            onClick={() => {
              if (linkMenuAnchor) {
                updateBlock(linkMenuAnchor.blockId, { linkUrl: linkTpl.pattern });
                setLinkMenuAnchor(null);
              }
            }}
            sx={{
              py: 1.5,
              '&:hover': { bgcolor: '#f5f5f5' },
            }}
          >
            <ListItemIcon sx={{ minWidth: 36, fontSize: 20 }}>
              {linkTpl.icon}
            </ListItemIcon>
            <Box>
              <Typography sx={{ fontSize: 13, fontWeight: 500, color: '#333' }}>
                {linkTpl.name}
              </Typography>
              <Typography sx={{ fontSize: 10, fontFamily: 'monospace', color: '#888' }}>
                {linkTpl.pattern}
              </Typography>
            </Box>
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
};

export default TemplateBlockEditor;

