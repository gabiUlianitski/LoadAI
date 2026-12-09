import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { useState, useEffect } from 'react';
import { useLabels } from '../contexts/LabelsContext';
import {
  Box,
  Paper,
  Typography,
  Button,
  TextField,
  Select,
  MenuItem,
  Menu,
  FormControl,
  InputLabel,
  IconButton,
  Chip,
  Card,
  CardContent,
  CardActions,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Divider,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  Tab,
  Alert,
  CircularProgress,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { TemplateBlockEditor } from '../components/TemplateBlockEditor';
import {
  Add,
  Delete,
  Edit,
  Save,
  Refresh,
  ContentCopy,
  Api,
  List as ListIcon,
  Code,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';

interface Template {
  id: number;
  name: string;
  description?: string;
  type: string;
  config: any;
  is_active: boolean;
}

interface ApiItem {
  api_key: string;
  display_name: string;
  method: string;
  endpoint?: string;
}

interface ValueOption {
  label: string;
  value: string;
}

const TEMPLATE_TYPES = [
  { value: 'api_based', label: 'API-based', icon: <Api />, color: '#9c27b0' },
  { value: 'value_based', label: 'Value-based', icon: <ListIcon />, color: '#2196f3' },
  { value: 'function_based', label: 'Function-based', icon: <Code />, color: '#4caf50' },
];

// Link template interface
interface LinkTemplateItem {
  key?: string;
  name: string;
  pattern: string;
  description?: string;
  icon: string;
  paramName: string | null;
}

// Default link templates (fallback if API fails)
const DEFAULT_LINK_TEMPLATES: LinkTemplateItem[] = [
  { key: 'link_home', name: 'Home', pattern: '/', description: 'Go to home page', icon: '🏠', paramName: null },
  { key: 'link_flow_editor', name: 'Flow editor', pattern: '/advanced-workflow', description: 'Open the workflow builder', icon: '🧩', paramName: null },
  { key: 'link_state_flows', name: 'State flows', pattern: '/state-machine', description: 'Open the state flow editor', icon: '🔀', paramName: null },
  { key: 'link_external', name: 'External link', pattern: 'https://{{url}}', description: 'Link to an external site', icon: '🌐', paramName: 'url' },
];

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [availableApis, setAvailableApis] = useState<ApiItem[]>([]);
  const [apiFields, setApiFields] = useState<string[]>([]);
  const [loadingFields, setLoadingFields] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<Template | null>(null);
  const [filterType, setFilterType] = useState('all');
  const [linkMenuAnchor, setLinkMenuAnchor] = useState<null | HTMLElement>(null);
  const [linkTemplates, setLinkTemplates] = useState<LinkTemplateItem[]>(DEFAULT_LINK_TEMPLATES);
  const { t, direction: uiDirection } = useLabels();


  // Form state
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    type: 'api_based',
    config: {
      // Common - output variable mapping
      output_variable: '',
      output_mappings: [] as { field: string; variable: string }[],
      // API based
      api_key: '',
      display_template: '',
      // Value based
      prompt: '',
      options: [] as ValueOption[],
      // Function based
      js_code: '',
    } as Record<string, any>,
    is_active: true,
  });

  // New mapping being added
  const [newMapping, setNewMapping] = useState({ field: '', variable: '' });

  // Value option being edited
  const [newOption, setNewOption] = useState({ label: '', value: '' });

  useEffect(() => {
    fetchTemplates();
    fetchApis();
  }, []);

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}/state-templates`);
      if (response.ok) {
        const data = await response.json();
        setTemplates(data.templates || []);
      }
    } catch (error) {
      console.error('Error fetching templates:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchApis = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis`);
      if (response.ok) {
        const data = await response.json();
        setAvailableApis(data.apis || []);
      }
    } catch (error) {
      console.error('Error fetching APIs:', error);
    }
  };

  const fetchApiFields = async (apiKey: string) => {
    if (!apiKey) return;
    setLoadingFields(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/fields`);
      if (response.ok) {
        const data = await response.json();
        setApiFields(data.fields || []);
      }
    } catch (error) {
      console.error('Error fetching API fields:', error);
    } finally {
      setLoadingFields(false);
    }
  };

  const handleSave = async () => {
    try {
      const url = editingTemplate 
        ? `${API_BASE_URL}/state-templates/${editingTemplate.id}`
        : `${API_BASE_URL}/state-templates`;
      
      // Map form data to API format
      const payload = {
        name: formData.name,
        description: formData.description,
        template_type: formData.type,  // API expects template_type
        config: formData.config,
        output_variable: formData.config.output_variable,
        output_mappings: formData.config.output_mappings,
        is_active: formData.is_active,
      };
      
      const response = await fetch(url, {
        method: editingTemplate ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        await fetchTemplates();
        setDialogOpen(false);
        resetForm();
      }
    } catch (error) {
      console.error('Error saving template:', error);
    }
  };

  const handleDelete = async (id: number) => {
    if (!await confirmDialog('Delete the template?')) return;
    
    try {
      const response = await fetch(`${API_BASE_URL}/state-templates/${id}`, {
        method: 'DELETE',
      });
      if (response.ok) {
        await fetchTemplates();
      }
    } catch (error) {
      console.error('Error deleting template:', error);
    }
  };

  const handleDuplicate = async (template: Template) => {
    try {
      const response = await fetch(`${API_BASE_URL}/state-templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `${template.name} (copy)`,
          description: template.description,
          template_type: template.type,
          config: template.config,
          output_variable: template.config?.output_variable || '',
          output_mappings: template.config?.output_mappings || [],
          is_active: true,
        }),
      });

      if (response.ok) {
        await fetchTemplates();
      }
    } catch (error) {
      console.error('Error duplicating template:', error);
    }
  };

  const resetForm = () => {
    setFormData({
      name: '',
      description: '',
      type: 'api_based',
      config: {
        output_variable: '',
        output_mappings: [],
        api_key: '',
        display_template: '',
        prompt: '',
        options: [],
        js_code: '',
      },
      is_active: true,
    });
    setEditingTemplate(null);
    setApiFields([]);
    setNewOption({ label: '', value: '' });
    setNewMapping({ field: '', variable: '' });
  };

  const openEditDialog = (template: Template) => {
    setEditingTemplate(template);
    setFormData({
      name: template.name,
      description: template.description || '',
      type: template.type,
      config: {
        output_variable: template.config?.output_variable || '',
        output_mappings: template.config?.output_mappings || [],
        api_key: template.config?.api_key || '',
        display_template: template.config?.display_template || '',
        prompt: template.config?.prompt || '',
        options: template.config?.options || [],
        js_code: template.config?.js_code || '',
      },
      is_active: template.is_active,
    });
    
    // Fetch API fields if it's an API-based template
    if (template.type === 'api_based' && template.config?.api_key) {
      fetchApiFields(template.config.api_key);
    }
    
    setDialogOpen(true);
    setNewMapping({ field: '', variable: '' });
  };

  const getTypeInfo = (type: string) => {
    return TEMPLATE_TYPES.find(t => t.value === type) || { label: type, color: '#999', icon: null };
  };

  const addValueOption = () => {
    if (!newOption.label || !newOption.value) return;
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        options: [...(formData.config.options || []), { ...newOption }],
      },
    });
    setNewOption({ label: '', value: '' });
  };

  const removeValueOption = (index: number) => {
    const options = [...(formData.config.options || [])];
    options.splice(index, 1);
    setFormData({
      ...formData,
      config: { ...formData.config, options },
    });
  };

  const insertFieldToTemplate = (field: string) => {
    const template = formData.config.display_template || '';
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        display_template: template + `{{${field}}}`,
      },
    });
  };

  // Insert a template pattern
  const insertPattern = (pattern: string) => {
    const template = formData.config.display_template || '';
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        display_template: template + pattern,
      },
    });
  };

  // Insert a link template
  const insertLinkTemplate = (linkTemplate: LinkTemplateItem, fieldName?: string) => {
    const template = formData.config.display_template || '';
    let pattern = linkTemplate.pattern;
    
    // If a field name is provided, replace the parameter placeholder
    if (fieldName && linkTemplate.paramName) {
      pattern = pattern.replace(`{{${linkTemplate.paramName}}}`, `{{${fieldName}}}`);
    }
    
    // Create markdown link with the title field or a default text
    const linkText = fieldName ? `{{${fieldName}}}` : linkTemplate.name;
    const fullLink = `[${linkText}](${pattern})`;
    
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        display_template: template + fullLink,
      },
    });
  };

  // Generate a basic template from available fields
  const generateBasicTemplate = () => {
    if (apiFields.length === 0) return;
    
    // Find the array field (e.g., "listings", "clients", etc.)
    const arrayField = apiFields.find(f => f.includes('[]'))?.split('[]')[0] || 'results';
    
    // Get field names without the array prefix
    const itemFields = apiFields
      .filter(f => f.includes('[]'))
      .map(f => f.split('[].')[1])
      .filter(f => f && !f.includes('_at') && !f.includes('_id') && !f.includes('_url'));
    
    // Pick the most useful fields (title, name, city, price, etc.)
    const priorityFields = ['title', 'name', 'city', 'price', 'address', 'rooms', 'size_sqm', 'status'];
    const selectedFields = priorityFields.filter(f => itemFields.includes(f)).slice(0, 4);
    
    if (selectedFields.length === 0) {
      // Just use first 4 fields
      selectedFields.push(...itemFields.slice(0, 4));
    }
    
    // Build template
    let template = `Found {{${arrayField}.length}} results:\n\n`;
    template += `{{#each ${arrayField}}}\n`;
    template += `📍 `;
    
    if (selectedFields.includes('title') || selectedFields.includes('name')) {
      template += `{{${selectedFields.includes('title') ? 'title' : 'name'}}}`;
    }
    if (selectedFields.includes('city')) {
      template += ` - {{city}}`;
    }
    if (selectedFields.includes('price')) {
      template += ` | ₪{{price}}`;
    }
    if (selectedFields.includes('rooms')) {
      template += ` | {{rooms}} rooms`;
    }
    template += `\n`;
    template += `{{/each}}`;
    
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        display_template: template,
      },
    });
  };

  const addOutputMapping = () => {
    if (!newMapping.field || !newMapping.variable) return;
    setFormData({
      ...formData,
      config: {
        ...formData.config,
        output_mappings: [...(formData.config.output_mappings || []), { ...newMapping }],
      },
    });
    setNewMapping({ field: '', variable: '' });
  };

  const removeOutputMapping = (index: number) => {
    const mappings = [...(formData.config.output_mappings || [])];
    mappings.splice(index, 1);
    setFormData({
      ...formData,
      config: { ...formData.config, output_mappings: mappings },
    });
  };

  // Filter templates
  const filteredTemplates = filterType === 'all' 
    ? templates 
    : templates.filter(t => t.type === filterType);

  return (
    <Box sx={{ p: 3, direction: uiDirection }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h4">Component templates</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button startIcon={<Refresh />} onClick={fetchTemplates}>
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
            New template
          </Button>
        </Box>
      </Box>

      {/* Type Filter */}
      <Paper sx={{ p: 2, mb: 3 }}>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Chip 
            label="All" 
            onClick={() => setFilterType('all')}
            color={filterType === 'all' ? 'primary' : 'default'}
          />
          {TEMPLATE_TYPES.map(type => (
            <Chip 
              key={type.value}
              label={type.label}
              icon={type.icon}
              onClick={() => setFilterType(type.value)}
              sx={{ 
                bgcolor: filterType === type.value ? type.color : undefined,
                color: filterType === type.value ? 'white' : undefined,
                '& .MuiChip-icon': { color: filterType === type.value ? 'white' : undefined },
              }}
            />
          ))}
        </Box>
      </Paper>

      {/* Templates Grid */}
      <Grid container spacing={2}>
        {filteredTemplates.map((template) => {
          const typeInfo = getTypeInfo(template.type);
          return (
            <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={template.id}>
              <Card 
                sx={{ 
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  borderTop: `4px solid ${typeInfo.color}`,
                  opacity: template.is_active ? 1 : 0.6,
                }}
              >
                <CardContent sx={{ flex: 1 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                    <Typography variant="h6" component="div">
                      {template.name}
                    </Typography>
                    <Chip 
                      label={typeInfo.label} 
                      size="small"
                      sx={{ bgcolor: typeInfo.color, color: 'white' }}
                    />
                  </Box>
                  
                  {template.description && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                      {template.description}
                    </Typography>
                  )}

                  {/* Show config summary */}
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                    {template.type === 'api_based' && template.config?.api_key && (
                      <Chip 
                        label={`API: ${template.config.api_key.substring(0, 20)}...`} 
                        size="small" 
                        variant="outlined"
                      />
                    )}
                    {template.type === 'value_based' && template.config?.options?.length > 0 && (
                      <Chip 
                        label={`${template.config.options.length} options`} 
                        size="small" 
                        variant="outlined"
                      />
                    )}
                    {template.config?.output_variable && (
                      <Chip 
                        label={`→ ${template.config.output_variable}`} 
                        size="small" 
                        color="success"
                        variant="outlined"
                      />
                    )}
                    {template.config?.output_mappings?.length > 0 && (
                      <Chip 
                        label={`${template.config.output_mappings.length} mappings`} 
                        size="small" 
                        color="success"
                        variant="outlined"
                      />
                    )}
                  </Box>
                  
                  {!template.is_active && (
                    <Chip label="Inactive" size="small" color="warning" sx={{ mt: 1 }} />
                  )}
                </CardContent>
                
                <Divider />
                
                <CardActions sx={{ justifyContent: 'flex-end' }}>
                  <IconButton size="small" onClick={() => handleDuplicate(template)} title="Duplicate">
                    <ContentCopy fontSize="small" />
                  </IconButton>
                  <IconButton size="small" onClick={() => openEditDialog(template)} title="Edit">
                    <Edit fontSize="small" />
                  </IconButton>
                  <IconButton size="small" color="error" onClick={() => handleDelete(template.id)} title="Delete">
                    <Delete fontSize="small" />
                  </IconButton>
                </CardActions>
              </Card>
            </Grid>
          );
        })}
        
        {filteredTemplates.length === 0 && (
          <Grid size={{ xs: 12 }}>
            <Paper sx={{ p: 4, textAlign: 'center' }}>
              <Typography color="text.secondary">
                {loading ? 'Loading...' : 'No templates yet'}
              </Typography>
            </Paper>
          </Grid>
        )}
      </Grid>

      {/* Edit/Create Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle>
          {editingTemplate ? `Edit template: ${editingTemplate.name}` : 'New template'}
        </DialogTitle>
        <DialogContent>
          <Grid container spacing={2} sx={{ mt: 1 }}>
            {/* Basic Info */}
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField
                fullWidth
                label="Template name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <FormControl fullWidth>
                <InputLabel>Template type</InputLabel>
                <Select
                  value={formData.type}
                  label="Template type"
                  onChange={(e) => {
                    setFormData({ ...formData, type: e.target.value });
                    setApiFields([]);
                  }}
                >
                  {TEMPLATE_TYPES.map(type => (
                    <MenuItem key={type.value} value={type.value}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ color: type.color }}>{type.icon}</Box>
                        {type.label}
                      </Box>
                    </MenuItem>
                  ))}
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
              <Divider sx={{ my: 2 }} />
            </Grid>

            {/* API Based Config */}
            {formData.type === 'api_based' && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Alert severity="info" sx={{ mb: 2 }}>
                    An API-based template runs a call and displays the results according to the template you define
                  </Alert>
                </Grid>
                <Grid size={{ xs: 12, md: 6 }}>
                  <FormControl fullWidth>
                    <InputLabel>Select API</InputLabel>
                    <Select
                      value={formData.config.api_key}
                      label="Select API"
                      onChange={(e) => {
                        setFormData({
                          ...formData,
                          config: { ...formData.config, api_key: e.target.value },
                        });
                        fetchApiFields(e.target.value);
                      }}
                    >
                      {availableApis.map((api) => (
                        <MenuItem key={api.api_key} value={api.api_key}>
                          {api.display_name} ({api.method})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Grid>
                <Grid size={{ xs: 12, md: 6 }}>
                  <Button
                    variant="outlined"
                    onClick={() => fetchApiFields(formData.config.api_key)}
                    disabled={!formData.config.api_key || loadingFields}
                    startIcon={loadingFields ? <CircularProgress size={16} /> : <Refresh />}
                  >
                    Load fields from API
                  </Button>
                </Grid>

                <Grid size={{ xs: 12, md: 8 }}>
                  {/* Template Editor with Tabs */}
                  <Paper sx={{ border: 1, borderColor: 'divider' }}>
                    <Tabs 
                      value={formData.config.editorTab || 0}
                      onChange={(_, v) => setFormData({
                        ...formData,
                        config: { ...formData.config, editorTab: v },
                      })}
                      sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 36 }}
                    >
                      <Tab label={`🧩 ${t('tab_block_editor', 'Block Editor')}`} sx={{ minHeight: 36, py: 0 }} />
                      <Tab label={`📝 ${t('tab_template_code', 'Template Code')}`} sx={{ minHeight: 36, py: 0 }} />
                      <Tab label={`👁️ ${t('tab_preview', 'Preview')}`} sx={{ minHeight: 36, py: 0 }} />
                    </Tabs>
                    
                    {/* Block Editor Tab */}
                    {(formData.config.editorTab || 0) === 0 && (
                      <Box sx={{ height: 350, p: 1 }}>
                        <TemplateBlockEditor
                          availableFields={apiFields.filter(f => f.includes('[].'))
                            .map(f => f.split('[].')[1])}
                          arrayFields={[...new Set(apiFields.filter(f => f.includes('[].'))
                            .map(f => f.split('[].')[0]))]}
                          initialBlocks={formData.config.templateBlocks || []}
                          initialCode={formData.config.display_template || ''}
                          onChange={(blocks, code) => {
                            setFormData({
                              ...formData,
                              config: {
                                ...formData.config,
                                templateBlocks: blocks,
                                display_template: code,
                              },
                            });
                          }}
                        />
                      </Box>
                    )}
                    
                    {/* Code Tab */}
                    {(formData.config.editorTab || 0) === 1 && (
                      <Box sx={{ display: 'flex', height: 350 }}>
                        {/* Sidebar with code snippets */}
                        <Paper sx={{ 
                          width: 160, 
                          bgcolor: '#1a1a2e', 
                          borderRadius: 0,
                          p: 1.5,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 0.5,
                          overflowY: 'auto',
                        }}>
                          <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 1 }}>
                            🧩 {t('code_snippets', 'Code Snippets')}
                          </Typography>
                          
                          {/* Loop */}
                          <Button
                            size="small"
                            startIcon={<span>🔄</span>}
                            onClick={() => insertPattern('\n{{#each ARRAY}}\n  \n{{/each}}')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#3b82f6',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#2563eb' },
                            }}
                          >
                            {t('snippet_loop', 'Loop')}
                          </Button>
                          
                          {/* Count */}
                          <Button
                            size="small"
                            startIcon={<span>📊</span>}
                            onClick={() => insertPattern('{{ARRAY.length}}')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#8b5cf6',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#7c3aed' },
                            }}
                          >
                            {t('snippet_count', 'Count')}
                          </Button>
                          
                          {/* Condition */}
                          <Button
                            size="small"
                            startIcon={<span>❓</span>}
                            onClick={() => insertPattern('\n{{#if CONDITION}}\n  Yes\n{{else}}\n  No\n{{/if}}')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#f59e0b',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#d97706' },
                            }}
                          >
                            {t('snippet_condition', 'Condition')}
                          </Button>
                          
                          {/* Field */}
                          <Button
                            size="small"
                            startIcon={<span>🔤</span>}
                            onClick={() => insertPattern('{{FIELD}}')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#22c55e',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#16a34a' },
                            }}
                          >
                            {t('snippet_field', 'Field')}
                          </Button>
                          
                          {/* Links */}
                          <Button
                            size="small"
                            startIcon={<span>🔗</span>}
                            onClick={(e) => setLinkMenuAnchor(e.currentTarget)}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#ec4899',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#db2777' },
                            }}
                          >
                            {t('snippet_links', 'Links')} ▼
                          </Button>
                          
                          <Divider sx={{ borderColor: '#3d3d54', my: 0.5 }} />
                          
                          {/* Separator */}
                          <Button
                            size="small"
                            startIcon={<span>|</span>}
                            onClick={() => insertPattern(' | ')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#4b5563',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#374151' },
                            }}
                          >
                            {t('snippet_separator', 'Separator')}
                          </Button>
                          
                          {/* Line */}
                          <Button
                            size="small"
                            startIcon={<span>—</span>}
                            onClick={() => insertPattern('\n─────────────\n')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#4b5563',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#374151' },
                            }}
                          >
                            {t('snippet_line', 'Line')}
                          </Button>
                          
                          {/* New Line */}
                          <Button
                            size="small"
                            startIcon={<span>↵</span>}
                            onClick={() => insertPattern('\n')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#4b5563',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#374151' },
                            }}
                          >
                            {t('snippet_newline', 'New Line')}
                          </Button>
                          
                          {/* Bullet */}
                          <Button
                            size="small"
                            startIcon={<span>•</span>}
                            onClick={() => insertPattern('• ')}
                            sx={{
                              justifyContent: 'flex-start',
                              bgcolor: '#4b5563',
                              color: 'white',
                              fontSize: 11,
                              py: 0.5,
                              '&:hover': { bgcolor: '#374151' },
                            }}
                          >
                            {t('snippet_bullet', 'Bullet')}
                          </Button>
                          
                          <Box sx={{ flexGrow: 1 }} />
                          
                          {/* Auto Generate */}
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            startIcon={<span>✨</span>}
                            onClick={generateBasicTemplate}
                            disabled={apiFields.length === 0}
                            sx={{
                              fontSize: 10,
                              py: 0.5,
                            }}
                          >
                            {t('auto_generate', 'Auto Generate')}
                          </Button>
                        </Paper>
                        
                        {/* Code Editor */}
                        <Box sx={{ flex: 1, bgcolor: '#0f0f1e' }}>
                          <TextField
                            fullWidth
                            multiline
                            rows={14}
                            value={formData.config.display_template}
                            onChange={(e) => setFormData({
                              ...formData,
                              config: { 
                                ...formData.config, 
                                display_template: e.target.value,
                              },
                            })}
                            placeholder={`Example:
Found {{ARRAY.length}} results:

{{#each ARRAY}}
• {{field1}} - {{field2}}
{{/each}}`}
                            sx={{ 
                              height: '100%',
                              '& .MuiInputBase-root': { 
                                height: '100%',
                                alignItems: 'flex-start',
                                borderRadius: 0,
                                fontFamily: 'monospace',
                                fontSize: '0.85rem',
                                bgcolor: '#0f0f1e',
                                color: '#e0e0e0',
                              },
                              '& .MuiInputBase-input': {
                                color: '#e0e0e0',
                              },
                              '& fieldset': { border: 'none' },
                            }}
                          />
                        </Box>
                      </Box>
                    )}
                    
                    {/* Preview Tab */}
                    {(formData.config.editorTab || 0) === 2 && (
                      <Box sx={{ p: 2, minHeight: 200, bgcolor: 'grey.50' }}>
                        <Typography variant="subtitle2" color="text.secondary" gutterBottom>
                          {t('preview_with_sample', 'Preview (with sample data)')}:
                        </Typography>
                        <Paper sx={{ p: 2, bgcolor: 'white', whiteSpace: 'pre-wrap', fontFamily: 'inherit' }}>
                          {(() => {
                            // Generate preview with sample data
                            let preview = formData.config.display_template || 'No template';
                            
                            // Replace {{ARRAY.length}} with sample number
                            preview = preview.replace(/\{\{(\w+)\.length\}\}/g, '5');
                            
                            // Replace {{#each ARRAY}}...{{/each}} with sample items
                            const eachMatch = preview.match(/\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/);
                            if (eachMatch) {
                              const itemTemplate = eachMatch[2];
                              // Create 3 sample items
                              const sampleItems = [1, 2, 3].map(i => {
                                return itemTemplate
                                  .replace(/\{\{(\w+)\}\}/g, (_, field) => `[${field}${i}]`)
                                  .trim();
                              }).join('\n');
                              preview = preview.replace(eachMatch[0], sampleItems);
                            }
                            
                            // Replace remaining {{field}} with placeholders
                            preview = preview.replace(/\{\{(\w+)\}\}/g, '[$1]');
                            
                            // Replace {{#if}}...{{/if}}
                            preview = preview.replace(/\{\{#if[^}]*\}\}([\s\S]*?)\{\{else\}\}[\s\S]*?\{\{\/if\}\}/g, '$1');
                            preview = preview.replace(/\{\{#if[^}]*\}\}([\s\S]*?)\{\{\/if\}\}/g, '$1');
                            
                            return preview || 'The template is empty';
                          })()}
                        </Paper>
                      </Box>
                    )}
                  </Paper>
                  
                  <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                    💡 Replace ARRAY, FIELD, CONDITION with the real names from the fields on the left
                  </Typography>
                  
                  {/* Link Templates Menu */}
                  <Menu
                    anchorEl={linkMenuAnchor}
                    open={Boolean(linkMenuAnchor)}
                    onClose={() => setLinkMenuAnchor(null)}
                  >
                    <MenuItem disabled>
                      <Typography variant="caption" fontWeight="bold">Select link type:</Typography>
                    </MenuItem>
                    <Divider />
                    {linkTemplates.map((linkTpl) => (
                      <MenuItem 
                        key={linkTpl.key || linkTpl.name}
                        onClick={() => {
                          // Get the ID field from API fields
                          const idField = apiFields.find(f => f.includes('[].id'))?.split('[].')[1] || 'id';
                          const titleField = apiFields.find(f => f.includes('[].title') || f.includes('[].name'))?.split('[].')[1] || 'title';
                          
                          // Build the link
                          const template = formData.config.display_template || '';
                          let pattern = linkTpl.pattern;
                          if (linkTpl.paramName) {
                            pattern = pattern.replace(`{{${linkTpl.paramName}}}`, `{{${idField}}}`);
                          }
                          const fullLink = `[{{${titleField}}}](${pattern})`;
                          
                          setFormData({
                            ...formData,
                            config: {
                              ...formData.config,
                              display_template: template + fullLink,
                            },
                          });
                          setLinkMenuAnchor(null);
                        }}
                      >
                        <ListItemIcon sx={{ minWidth: 30 }}>{linkTpl.icon}</ListItemIcon>
                        <ListItemText 
                          primary={linkTpl.name} 
                          secondary={linkTpl.pattern}
                          secondaryTypographyProps={{ fontSize: '0.7rem', fontFamily: 'monospace' }}
                        />
                      </MenuItem>
                    ))}
                  </Menu>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <Paper sx={{ p: 2, bgcolor: 'grey.50', maxHeight: 350, overflow: 'auto' }}>
                    <Typography variant="subtitle2" gutterBottom>
                      Available fields from API:
                    </Typography>
                    {loadingFields && <CircularProgress size={20} />}
                    {!loadingFields && apiFields.length === 0 && (
                      <Typography variant="body2" color="text.secondary">
                        Select API and load fields
                      </Typography>
                    )}
                    
                    {/* Array fields - for use inside {{#each}} */}
                    {apiFields.some(f => f.includes('[]')) && (
                      <>
                        <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 1, fontWeight: 'bold' }}>
                          📋 Item fields (inside the loop):
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                          {apiFields
                            .filter(f => f.includes('[].'))
                            .map(f => f.split('[].')[1])
                            .filter((v, i, a) => a.indexOf(v) === i) // unique
                            .map((field) => (
                              <Chip
                                key={field}
                                label={field}
                                size="small"
                                color="primary"
                                variant="outlined"
                                onClick={() => insertFieldToTemplate(field)}
                                sx={{ cursor: 'pointer', fontSize: '0.7rem' }}
                              />
                            ))}
                        </Box>
                        
                        <Typography variant="caption" color="secondary" sx={{ display: 'block', mt: 1.5, fontWeight: 'bold' }}>
                          📦 Array name (for the loop):
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                          {apiFields
                            .filter(f => f.includes('[]'))
                            .map(f => f.split('[]')[0])
                            .filter((v, i, a) => a.indexOf(v) === i)
                            .map((arrayName) => (
                              <Chip
                                key={arrayName}
                                label={`{{#each ${arrayName}}}`}
                                size="small"
                                color="secondary"
                                onClick={() => insertPattern(`\n{{#each ${arrayName}}}\n\n{{/each}}`)}
                                sx={{ cursor: 'pointer', fontSize: '0.65rem' }}
                              />
                            ))}
                        </Box>
                      </>
                    )}
                    
                    {/* Simple fields */}
                    {apiFields.some(f => !f.includes('[]')) && (
                      <>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5, fontWeight: 'bold' }}>
                          🔤 Simple fields:
                        </Typography>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                          {apiFields
                            .filter(f => !f.includes('[]'))
                            .map((field) => (
                              <Chip
                                key={field}
                                label={field}
                                size="small"
                                onClick={() => insertFieldToTemplate(field)}
                                sx={{ cursor: 'pointer', fontSize: '0.7rem' }}
                              />
                            ))}
                        </Box>
                      </>
                    )}
                  </Paper>
                </Grid>
              </>
            )}

            {/* Value Based Config */}
            {formData.type === 'value_based' && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Alert severity="info" sx={{ mb: 2 }}>
                    A value-based template shows a list of options to choose from
                  </Alert>
                </Grid>
                
                <Grid size={{ xs: 12, md: 6 }}>
                  <TextField
                    fullWidth
                    label="Message/question to display"
                    value={formData.config.prompt}
                    onChange={(e) => setFormData({
                      ...formData,
                      config: { ...formData.config, prompt: e.target.value },
                    })}
                    placeholder="For example: Which city are you looking in?"
                  />
                </Grid>
                
                <Grid size={{ xs: 12, md: 3 }}>
                  <FormControl fullWidth>
                    <InputLabel>Display type</InputLabel>
                    <Select
                      value={formData.config.display_type || 'buttons'}
                      onChange={(e) => setFormData({
                        ...formData,
                        config: { ...formData.config, display_type: e.target.value },
                      })}
                      label="Display type"
                    >
                      <MenuItem value="buttons">🔘 Buttons</MenuItem>
                      <MenuItem value="dropdown">📋 Dropdown list</MenuItem>
                      <MenuItem value="date">📅 Date picker</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                
                
                {/* Show options only for buttons and dropdown (not for date) */}
                {(formData.config.display_type || 'buttons') !== 'date' && (
                <Grid size={{ xs: 12 }}>
                  <Typography variant="subtitle2" gutterBottom sx={{ mt: 2 }}>
                    Options to choose from:
                  </Typography>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Label (what is displayed)</TableCell>
                        <TableCell>Value (what is saved)</TableCell>
                        <TableCell width={50}></TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {(formData.config.options || []).map((opt: ValueOption, idx: number) => (
                        <TableRow key={idx}>
                          <TableCell>{opt.label}</TableCell>
                          <TableCell sx={{ fontFamily: 'monospace' }}>{opt.value}</TableCell>
                          <TableCell>
                            <IconButton size="small" color="error" onClick={() => removeValueOption(idx)}>
                              <Delete fontSize="small" />
                            </IconButton>
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow>
                        <TableCell>
                          <TextField
                            size="small"
                            fullWidth
                            placeholder="Label"
                            value={newOption.label}
                            onChange={(e) => setNewOption({ ...newOption, label: e.target.value })}
                          />
                        </TableCell>
                        <TableCell>
                          <TextField
                            size="small"
                            fullWidth
                            placeholder="Value"
                            value={newOption.value}
                            onChange={(e) => setNewOption({ ...newOption, value: e.target.value })}
                          />
                        </TableCell>
                        <TableCell>
                          <IconButton 
                            size="small" 
                            color="primary" 
                            onClick={addValueOption}
                            disabled={!newOption.label || !newOption.value}
                          >
                            <Add fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </Grid>
                )}
                
                {/* Date picker info */}
                {formData.config.display_type === 'date' && (
                  <Grid size={{ xs: 12 }}>
                    <Alert severity="info" sx={{ mt: 2 }}>
                      📅 The date picker shows the user a calendar to choose a date. The selected date will be saved to the variable you defined.
                    </Alert>
                  </Grid>
                )}
              </>
            )}

            {/* Function Based Config */}
            {formData.type === 'function_based' && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Alert severity="info" sx={{ mb: 2 }}>
                    A function-based template lets you write custom JavaScript code
                  </Alert>
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="subtitle2" gutterBottom>
                    Code JavaScript:
                  </Typography>
                  <TextField
                    fullWidth
                    multiline
                    rows={12}
                    value={formData.config.js_code}
                    onChange={(e) => setFormData({
                      ...formData,
                      config: { ...formData.config, js_code: e.target.value },
                    })}
                    placeholder={`// The function receives the data and returns HTML or text
// context contains: variables, user_input, api_results

function render(context) {
  const { variables, user_input } = context;
  
  // Example: Building a list
  let html = '<ul>';
  for (const item of context.api_results || []) {
    html += '<li>' + item.title + '</li>';
  }
  html += '</ul>';
  
  return html;
}`}
                    sx={{
                      '& .MuiInputBase-input': {
                        fontFamily: 'monospace',
                        fontSize: '0.85rem',
                      },
                    }}
                  />
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Paper sx={{ p: 2, bgcolor: 'grey.900', color: 'grey.100' }}>
                    <Typography variant="subtitle2" gutterBottom>
                      Available variables:
                    </Typography>
                    <Typography variant="body2" component="pre" sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
{`context = {
  variables: {},    // Flow variables
  user_input: "",   // Last input from the user
  api_results: [],  // Latest API results
  flow_id: 1,       // Flow ID
  node_id: "",      // Current component ID
}`}
                    </Typography>
                  </Paper>
                </Grid>
              </>
            )}

            {/* Output Variable Mapping - Common for all types */}
            <Grid size={{ xs: 12 }}>
              <Divider sx={{ my: 2 }} />
              <Typography variant="h6" gutterBottom sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                📤 Map results to variables
              </Typography>
              <Alert severity="info" sx={{ mb: 2 }}>
                Define which flow variables will receive the template results
              </Alert>
            </Grid>

            {/* Output variable for value_based is now in the config section above */}

            {/* Multiple field mappings for API based */}
            {formData.type === 'api_based' && (
              <Grid size={{ xs: 12 }}>
                <Typography variant="subtitle2" gutterBottom>
                  Map API fields to variables:
                </Typography>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Field from API</TableCell>
                      <TableCell>→</TableCell>
                      <TableCell>Flow variable</TableCell>
                      <TableCell width={50}></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(formData.config.output_mappings || []).map((mapping: { field: string; variable: string }, idx: number) => (
                      <TableRow key={idx}>
                        <TableCell sx={{ fontFamily: 'monospace' }}>{mapping.field}</TableCell>
                        <TableCell>→</TableCell>
                        <TableCell sx={{ fontFamily: 'monospace' }}>{mapping.variable}</TableCell>
                        <TableCell>
                          <IconButton size="small" color="error" onClick={() => removeOutputMapping(idx)}>
                            <Delete fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow>
                      <TableCell>
                        <FormControl size="small" fullWidth>
                          <Select
                            value={newMapping.field}
                            displayEmpty
                            onChange={(e) => setNewMapping({ ...newMapping, field: e.target.value })}
                          >
                            <MenuItem value="" disabled>Select field</MenuItem>
                            {apiFields.map((field) => (
                              <MenuItem key={field} value={field}>{field}</MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </TableCell>
                      <TableCell>→</TableCell>
                      <TableCell>
                        <TextField
                          size="small"
                          fullWidth
                          placeholder="Variable name"
                          value={newMapping.variable}
                          onChange={(e) => setNewMapping({ ...newMapping, variable: e.target.value })}
                        />
                      </TableCell>
                      <TableCell>
                        <IconButton 
                          size="small" 
                          color="primary" 
                          onClick={addOutputMapping}
                          disabled={!newMapping.field || !newMapping.variable}
                        >
                          <Add fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
                {apiFields.length === 0 && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    Load fields from the API to see the options
                  </Typography>
                )}
              </Grid>
            )}

            {/* Output variable for function based */}
            {formData.type === 'function_based' && (
              <Grid size={{ xs: 12 }}>
                <TextField
                  fullWidth
                  label="Variable name to store the result"
                  value={formData.config.output_variable}
                  onChange={(e) => setFormData({
                    ...formData,
                    config: { ...formData.config, output_variable: e.target.value },
                  })}
                  placeholder="For example: function_result"
                  helperText="The result returned by the function will be stored in this variable"
                />
              </Grid>
            )}
          </Grid>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSave} startIcon={<Save />}>
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
