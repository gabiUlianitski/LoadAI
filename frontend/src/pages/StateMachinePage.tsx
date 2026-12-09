import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { useState, useEffect, useCallback, useRef } from 'react';
import ReactFlow, {
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  Node,
  Panel,
  ReactFlowInstance,
  Handle,
  Position,
} from 'reactflow';
import 'reactflow/dist/style.css';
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
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  List,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Divider,
  IconButton,
  Chip,
  Tabs,
  Tab,
  CircularProgress,
  Tooltip,
} from '@mui/material';
import {
  Add,
  Delete,
  Save,
  PlayArrow,
  Stop,
  Refresh,
  ContentCopy,
  Edit,
  Close,
  Minimize,
  OpenInFull,
  Send,
  Chat as ChatIcon,
  // Node type icons
  PlayCircle,
  StopCircle,
  Message,
  HourglassEmpty,
  Api,
  CallSplit,
  TouchApp,
  ViewModule,
  Code,
  DataObject,
  Functions,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';
import { useLabels } from '../contexts/LabelsContext';

// Define node types with Hebrew labels and icons
const SYSTEM_COMPONENTS = [
  { type: 'start', label: 'Start', color: '#4caf50', iconType: 'start' },
  { type: 'end', label: 'End', color: '#f44336', iconType: 'end' },
  { type: 'message', label: 'Send message', color: '#2196f3', iconType: 'message' },
  { type: 'wait_input', label: 'Wait for input', color: '#ff9800', iconType: 'wait_input' },
  { type: 'api_call', label: 'Run API', color: '#9c27b0', iconType: 'api_call' },
  { type: 'condition', label: 'Condition', color: '#795548', iconType: 'condition' },
  { type: 'action', label: 'Action', color: '#607d8b', iconType: 'action' },
];

// Template type icons
const TEMPLATE_ICONS: Record<string, string> = {
  'api_based': 'api',
  'value_based': 'data',
  'function_based': 'function',
};

// Helper function to get icon component based on type
const getNodeIcon = (iconType: string, size: number = 20) => {
  const iconStyle = { fontSize: size, color: 'inherit' };
  switch (iconType) {
    case 'start': return <PlayCircle sx={iconStyle} />;
    case 'end': return <StopCircle sx={iconStyle} />;
    case 'message': return <Message sx={iconStyle} />;
    case 'wait_input': return <HourglassEmpty sx={iconStyle} />;
    case 'api_call': return <Api sx={iconStyle} />;
    case 'condition': return <CallSplit sx={iconStyle} />;
    case 'action': return <TouchApp sx={iconStyle} />;
    case 'template': return <ViewModule sx={iconStyle} />;
    case 'api': return <Api sx={iconStyle} />;
    case 'data': return <DataObject sx={iconStyle} />;
    case 'function': return <Functions sx={iconStyle} />;
    default: return <Code sx={iconStyle} />;
  }
};

// Custom node component with icon
const CustomNodeWithIcon = ({ data }: { data: any }) => {
  const iconType = data.iconType || data.nodeType || 'action';
  return (
    <>
      <Handle type="target" position={Position.Top} style={{ background: '#555' }} />
      <Box sx={{ 
        display: 'flex', 
        alignItems: 'center', 
        gap: 1,
        color: 'inherit',
        minWidth: 80,
        justifyContent: 'center',
      }}>
        {getNodeIcon(iconType, 18)}
        <span>{data.label}</span>
      </Box>
      <Handle type="source" position={Position.Bottom} style={{ background: '#555' }} />
    </>
  );
};

// Define custom node types for ReactFlow
const nodeTypes = {
  customNode: CustomNodeWithIcon,
};

interface FlowData {
  id: number;
  flow_name: string;
  description?: string;
  is_main: boolean;
  states: any;
  edges: any;
  variables?: any;
}

interface FlowVariable {
  name: string;
  defaultValue: string;
  currentValue?: string;
}

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user' | 'system';
  text: string;
  timestamp: Date;
}

export default function StateMachinePage() {
  const { direction: uiDirection } = useLabels();
  // React Flow states
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);
  
  // Flow management states
  const [flows, setFlows] = useState<FlowData[]>([]);
  const [selectedFlow, setSelectedFlow] = useState<FlowData | null>(null);
  const [availableApis, setAvailableApis] = useState<any[]>([]);
  
  // Node editing states
  const [nodeDialogOpen, setNodeDialogOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<Node | null>(null);
  const [nodeDialogMinimized, setNodeDialogMinimized] = useState(false);
  const [nodeDialogPosition, setNodeDialogPosition] = useState({ x: 100, y: 100 });
  
  // Edge editing states
  const [edgeDialogOpen, setEdgeDialogOpen] = useState(false);
  const [editingEdge, setEditingEdge] = useState<Edge | null>(null);
  const [edgeDialogMinimized, setEdgeDialogMinimized] = useState(false);
  const [edgeDialogPosition, setEdgeDialogPosition] = useState({ x: 200, y: 100 });
  
  // Dialog dragging
  const [dialogDragging, setDialogDragging] = useState<string | null>(null);
  const [dialogDragOffset, setDialogDragOffset] = useState({ x: 0, y: 0 });
  
  // Sidebar states
  const [sidebarTab, setSidebarTab] = useState(0);
  const [templates, setTemplates] = useState<any[]>([]);
  
  // Variables states
  const [flowVariables, setFlowVariables] = useState<FlowVariable[]>([]);
  const [variableDialogOpen, setVariableDialogOpen] = useState(false);
  const [editingVariable, setEditingVariable] = useState<FlowVariable | null>(null);
  const [newVariableName, setNewVariableName] = useState('');
  const [newVariableDefault, setNewVariableDefault] = useState('');
  
  // API Response fields states
  const [apiResponseFields, setApiResponseFields] = useState<Record<string, string[]>>({});
  const [loadingApiFields, setLoadingApiFields] = useState(false);
  
  // API Response mapping for node config
  const [responseMappings, setResponseMappings] = useState<{ variable: string; apiField: string }[]>([]);
  
  // Chat states
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMinimized, setChatMinimized] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [chatPosition, setChatPosition] = useState({ x: window.innerWidth - 420, y: window.innerHeight - 520 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  
  // Flow execution states
  const [currentNodeId, setCurrentNodeId] = useState<string | null>(null);
  const [waitingForInput, setWaitingForInput] = useState(false);
  const [flowVariableValues, setFlowVariableValues] = useState<Record<string, any>>({});
  
  const chatRef = useRef<HTMLDivElement>(null);

  // Fetch data on mount
  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      // Fetch flows
      const flowsRes = await fetch(`${API_BASE_URL}/state-flows`);
      if (flowsRes.ok) {
        const data = await flowsRes.json();
        setFlows(data.flows || []);
        if (data.flows?.length > 0) {
          setSelectedFlow(data.flows[0]);
          loadFlowToCanvas(data.flows[0]);
        }
      }
      
      // Fetch APIs
      const apisRes = await fetch(`${API_BASE_URL}/custom-apis`);
      if (apisRes.ok) {
        const data = await apisRes.json();
        setAvailableApis(data.apis || []);
      }
      
      // Fetch templates
      const templatesRes = await fetch(`${API_BASE_URL}/state-templates`);
      if (templatesRes.ok) {
        const data = await templatesRes.json();
        setTemplates(data.templates || []);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    }
  };

  const loadFlowToCanvas = (flow: FlowData) => {
    try {
      const flowStates = typeof flow.states === 'string' ? JSON.parse(flow.states) : flow.states;
      const flowEdges = typeof flow.edges === 'string' ? JSON.parse(flow.edges) : flow.edges;
      const flowVars = typeof flow.variables === 'string' ? JSON.parse(flow.variables) : flow.variables;
      
      setNodes(flowStates || []);
      setEdges((flowEdges || []).map((e: Edge) => ({
        ...e,
        label: typeof e.data?.condition === 'string' ? e.data.condition : 
               (e.data?.condition && typeof e.data.condition === 'object' ? '' : (e.label || ''))
      })));
      setFlowVariables(flowVars || []);
    } catch (error) {
      console.error('Error loading flow:', error);
      setNodes([]);
      setEdges([]);
      setFlowVariables([]);
    }
  };

  const onConnect = useCallback((params: Connection) => {
    setEdges((eds) => addEdge(params, eds));
  }, [setEdges]);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    
    const type = event.dataTransfer.getData('application/reactflow-type');
    const dataStr = event.dataTransfer.getData('application/reactflow-data');
    
    if (!type || !reactFlowInstance) return;
    
    const position = reactFlowInstance.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    
    const component = SYSTEM_COMPONENTS.find(c => c.type === type);
    let data: any = {};
    
    try {
      if (dataStr) data = JSON.parse(dataStr);
    } catch (e) {}
    
    // For templates, use the template name; for system components, use the component label
    const nodeLabel = data.name || component?.label || type;
    const nodeColor = component?.color || data.color || '#607d8b';
    const nodeIconType = data.iconType || component?.iconType || TEMPLATE_ICONS[type] || type;
    
    const newNode: Node = {
      id: `${type}_${Date.now()}`,
      type: 'customNode',
      position,
      data: { 
        label: nodeLabel,
        nodeType: type,
        iconType: nodeIconType,
        config: data,
        templateId: data.id, // Keep reference to original template
        ...data
      },
      style: {
        background: nodeColor,
        color: 'white',
        borderRadius: 8,
        padding: 10,
      }
    };
    
    setNodes((nds) => nds.concat(newNode));
  }, [reactFlowInstance, setNodes]);

  const onNodeDoubleClick = useCallback((event: React.MouseEvent, node: Node) => {
    setEditingNode(node);
    setNodeDialogOpen(true);
    setNodeDialogMinimized(false);
    
    // Load response mappings from node config
    const mappings = node.data?.config?.responseMappings || [];
    setResponseMappings(mappings);
  }, []);

  const onEdgeDoubleClick = useCallback((event: React.MouseEvent, edge: Edge) => {
    setEditingEdge(edge);
    setEdgeDialogOpen(true);
    setEdgeDialogMinimized(false);
  }, []);

  const saveNodeConfig = () => {
    if (!editingNode) return;
    
    setNodes((nds) => nds.map((n) => {
      if (n.id === editingNode.id) {
        return {
          ...n,
          data: {
            ...n.data,
            ...editingNode.data,
            config: {
              ...editingNode.data.config,
              responseMappings: responseMappings
            }
          }
        };
      }
      return n;
    }));
    
    setNodeDialogOpen(false);
    setEditingNode(null);
    setResponseMappings([]);
  };

  const saveEdgeConfig = () => {
    if (!editingEdge) return;
    
    setEdges((eds) => eds.map((e) => {
      if (e.id === editingEdge.id) {
        return {
          ...e,
          ...editingEdge,
          label: editingEdge.data?.label || editingEdge.label,
        };
      }
      return e;
    }));
    
    setEdgeDialogOpen(false);
    setEditingEdge(null);
  };

  const deleteSelectedNodes = () => {
    const selectedNodeIds = nodes.filter(n => n.selected).map(n => n.id);
    setNodes(nds => nds.filter(n => !n.selected));
    setEdges(eds => eds.filter(e => 
      !selectedNodeIds.includes(e.source) && !selectedNodeIds.includes(e.target)
    ));
  };

  const saveFlow = async () => {
    if (!selectedFlow) return;
    
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          states: nodes,
          edges: edges,
          variables: flowVariables,
        }),
      });
      
      if (response.ok) {
        // Update the flows state with the saved data
        setFlows(prevFlows => prevFlows.map(f => 
          f.id === selectedFlow.id 
            ? { ...f, states: nodes, edges: edges, variables: flowVariables }
            : f
        ));
        // Also update selectedFlow
        setSelectedFlow(prev => prev ? { ...prev, states: nodes, edges: edges, variables: flowVariables } : null);
        showToast('Flow saved successfully!');
      }
    } catch (error) {
      console.error('Error saving flow:', error);
      showToast('Error saving the flow');
    }
  };

  const createNewFlow = async () => {
    const flowName = await promptDialog('New flow name:');
    if (!flowName) return;
    
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flow_name: flowName,
          description: '',
          states: [],
          edges: [],
          variables: [],
        }),
      });
      
      if (response.ok) {
        await fetchData();
      }
    } catch (error) {
      console.error('Error creating flow:', error);
    }
  };

  const deleteFlow = async () => {
    if (!selectedFlow) return;
    if (!await confirmDialog(`Delete the flow "${selectedFlow.flow_name}"?`)) return;
    
    try {
      const response = await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, {
        method: 'DELETE',
      });
      
      if (response.ok) {
        await fetchData();
      }
    } catch (error) {
      console.error('Error deleting flow:', error);
    }
  };

  // Fetch API response fields dynamically
  const fetchApiFields = async (apiKey: string) => {
    if (!apiKey) return;
    
    setLoadingApiFields(true);
    try {
      const response = await fetch(`${API_BASE_URL}/custom-apis/${apiKey}/fields`);
      if (response.ok) {
        const data = await response.json();
        if (data.fields && data.fields.length > 0) {
          setApiResponseFields(prev => ({ ...prev, [apiKey]: data.fields }));
        } else {
          setApiResponseFields(prev => ({ 
            ...prev, 
            [apiKey]: ['data', 'result', 'id', 'name', 'status', 'message'] 
          }));
        }
      }
    } catch (error) {
      console.error('Error fetching API fields:', error);
      setApiResponseFields(prev => ({ 
        ...prev, 
        [apiKey]: ['data', 'result', 'id', 'name', 'status'] 
      }));
    } finally {
      setLoadingApiFields(false);
    }
  };

  // Variable management
  const addVariable = () => {
    if (!newVariableName.trim()) return;
    
    const newVar: FlowVariable = {
      name: newVariableName.trim(),
      defaultValue: newVariableDefault,
      currentValue: newVariableDefault,
    };
    
    setFlowVariables(prev => [...prev, newVar]);
    setNewVariableName('');
    setNewVariableDefault('');
    setVariableDialogOpen(false);
  };

  const deleteVariable = (name: string) => {
    setFlowVariables(prev => prev.filter(v => v.name !== name));
  };

  const copyVariableRef = (name: string) => {
    navigator.clipboard.writeText(`{{${name}}}`);
  };

  // Render message with clickable links
  // Supports markdown-style links: [text](url)
  const renderMessageWithLinks = (text: string): React.ReactNode => {
    if (!text) return text;
    
    // Match markdown links: [text](url)
    const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
    const parts: React.ReactNode[] = [];
    let lastIndex = 0;
    let match;
    let keyIndex = 0;
    
    while ((match = linkRegex.exec(text)) !== null) {
      // Add text before the link
      if (match.index > lastIndex) {
        parts.push(text.substring(lastIndex, match.index));
      }
      
      // Add the link
      const linkText = match[1];
      const linkUrl = match[2];
      
      parts.push(
        <a
          key={keyIndex++}
          href={linkUrl}
          onClick={(e) => {
            e.preventDefault();
            // If it's an internal link, use navigation
            if (linkUrl.startsWith('/')) {
              window.location.href = linkUrl;
            } else {
              window.open(linkUrl, '_blank');
            }
          }}
          style={{
            color: '#1976d2',
            textDecoration: 'underline',
            cursor: 'pointer',
          }}
        >
          {linkText}
        </a>
      );
      
      lastIndex = match.index + match[0].length;
    }
    
    // Add remaining text
    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex));
    }
    
    return parts.length > 0 ? parts : text;
  };

  // Chat functions
  const addChatMessage = (sender: 'bot' | 'user' | 'system', text: string) => {
    setChatMessages(prev => [...prev, {
      id: Date.now().toString(),
      sender,
      text,
      timestamp: new Date(),
    }]);
  };

  const handleChatSubmit = async () => {
    if (!chatInput.trim()) return;
    
    const userInput = chatInput;
    addChatMessage('user', userInput);
    setChatInput('');
    
    // If we're waiting for input during flow execution
    if (waitingForInput && currentNodeId && isRunning) {
      setWaitingForInput(false);
      
      // Store the input in the configured variable
      const currentNode = nodes.find(n => n.id === currentNodeId);
      if (currentNode?.data?.config?.variable) {
        setFlowVariableValues(prev => ({
          ...prev,
          [currentNode.data.config.variable]: userInput
        }));
      }
      
      // Continue to next node
      const nextNode = getNextNode(currentNodeId);
      if (nextNode) {
        await executeNode(nextNode);
      } else {
        addChatMessage('system', '⚠️ The flow has no continuation');
        setIsRunning(false);
        setCurrentNodeId(null);
      }
    } else if (!isRunning) {
      // Not running a flow - just echo
      setTimeout(() => {
        addChatMessage('bot', 'The flow is not running right now. Click ▶️ to run.');
      }, 300);
    }
  };

  // Get the next node following edges from the current node
  const getNextNode = (currentId: string, conditionResult?: boolean): Node | null => {
    // Find all outgoing edges from current node
    const outgoingEdges = edges.filter(e => e.source === currentId);
    
    if (outgoingEdges.length === 0) return null;
    
    // For condition nodes, check edge labels/data to find correct path
    if (conditionResult !== undefined) {
      const trueEdge = outgoingEdges.find(e => 
        e.label === 'Yes' || e.label === 'true' || e.data?.condition === true
      );
      const falseEdge = outgoingEdges.find(e => 
        e.label === 'No' || e.label === 'false' || e.data?.condition === false
      );
      const targetEdge = conditionResult ? trueEdge : falseEdge;
      if (targetEdge) {
        return nodes.find(n => n.id === targetEdge.target) || null;
      }
    }
    
    // Default: take the first edge
    const targetId = outgoingEdges[0].target;
    return nodes.find(n => n.id === targetId) || null;
  };

  // Format template output using the display_template
  const formatTemplateOutput = (templateConfig: any, apiResponse: any): string => {
    // Look for display_template in various locations
    const displayTemplate = 
      templateConfig?.display_template || 
      templateConfig?.config?.display_template ||
      null;
    
    if (!displayTemplate) {
      // If no template, just show JSON (limited)
      if (Array.isArray(apiResponse)) {
        return `Found ${apiResponse.length} results`;
      }
      return JSON.stringify(apiResponse, null, 2).substring(0, 500) + '...';
    }
    
    let output = displayTemplate;
    
    // Handle {{array.length}} pattern - e.g., {{listings.length}}
    const lengthMatches = output.match(/\{\{(\w+)\.length\}\}/g);
    if (lengthMatches) {
      lengthMatches.forEach((match: string) => {
        const arrayName = match.replace(/\{\{(\w+)\.length\}\}/, '$1');
        const arr = apiResponse[arrayName];
        if (Array.isArray(arr)) {
          output = output.replace(match, String(arr.length));
        }
      });
    }
    
    // Handle {{#each arrayName}} ... {{/each}} pattern
    const eachMatch = output.match(/\{\{#each\s+(\w+)\}\}([\s\S]*?)\{\{\/each\}\}/);
    if (eachMatch) {
      const arrayName = eachMatch[1];
      let itemTemplate = eachMatch[2];
      const items = apiResponse[arrayName] || apiResponse || [];
      
      // Remove only the first newline after {{#each}} and last newline before {{/each}}
      if (itemTemplate.startsWith('\n')) {
        itemTemplate = itemTemplate.substring(1);
      }
      if (itemTemplate.endsWith('\n')) {
        itemTemplate = itemTemplate.substring(0, itemTemplate.length - 1);
      }
      
      if (Array.isArray(items)) {
        const renderedItems = items.slice(0, 15).map((item: any, idx: number) => {
          let itemOutput = itemTemplate;
          // Replace all {{field}} with actual values
          if (typeof item === 'object') {
            Object.keys(item).forEach(key => {
              const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
              const value = item[key];
              // Format numbers with commas for readability
              const formattedValue = typeof value === 'number' 
                ? value.toLocaleString('he-IL') 
                : (value ?? '');
              itemOutput = itemOutput.replace(regex, formattedValue);
            });
          }
          // Don't trim - preserve the template structure!
          return itemOutput;
        }).join('\n');
        
        output = output.replace(eachMatch[0], renderedItems);
      }
    }
    
    // Replace simple {{field}} placeholders with top-level values
    if (typeof apiResponse === 'object' && !Array.isArray(apiResponse)) {
      Object.keys(apiResponse).forEach(key => {
        const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
        const value = apiResponse[key];
        if (!Array.isArray(value)) {
          output = output.replace(regex, value ?? '');
        }
      });
    }
    
    // Replace {{count}} with array length (fallback)
    if (Array.isArray(apiResponse)) {
      output = output.replace(/\{\{count\}\}/g, String(apiResponse.length));
    }
    
    return output;
  };

  // Execute a single node
  const executeNode = async (node: Node): Promise<void> => {
    const nodeType = node.data?.nodeType;
    const config = node.data?.config || {};
    
    console.log('Executing node:', node.id, nodeType, node.data?.label);
    setCurrentNodeId(node.id);
    
    switch (nodeType) {
      case 'start':
        // Just move to next node
        addChatMessage('system', `Started from: ${node.data?.label}`);
        break;
        
      case 'end':
        addChatMessage('system', '🏁 The flow has finished.');
        setIsRunning(false);
        setCurrentNodeId(null);
        return;
        
      case 'message':
        // Display the configured message
        const message = config.message || node.data?.label || 'Message';
        addChatMessage('bot', message);
        break;
        
      case 'wait_input':
        // Wait for user input
        const prompt = config.prompt || 'Please enter input:';
        addChatMessage('bot', prompt);
        setWaitingForInput(true);
        return; // Stop execution, will continue when user inputs
        
      case 'api_call':
        // Execute API call
        if (config.api_key) {
          try {
            addChatMessage('system', `Running API: ${config.api_key}...`);
            const response = await fetch(`${API_BASE_URL}/custom-apis/execute/${config.api_key}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ params: flowVariableValues }),
            });
            if (response.ok) {
              const result = await response.json();
              addChatMessage('bot', `API result:\n${JSON.stringify(result, null, 2)}`);
              
              // Store mappings in variables
              if (config.responseMappings) {
                config.responseMappings.forEach((mapping: any) => {
                  if (mapping.variable && mapping.apiField) {
                    setFlowVariableValues(prev => ({
                      ...prev,
                      [mapping.variable]: result[mapping.apiField]
                    }));
                  }
                });
              }
            } else {
              addChatMessage('system', `❌ Error running API`);
            }
          } catch (error) {
            addChatMessage('system', `❌ Error: ${error}`);
          }
        }
        break;
        
      case 'api_based':
        // This is a template - execute the template's API and format output
        try {
          const apiKey = config.api_key || config.config?.api_key;
          if (apiKey) {
            addChatMessage('system', `Running template: ${node.data?.label}...`);
            
            // Find the API endpoint
            const apiInfo = availableApis.find(a => a.api_key === apiKey);
            if (apiInfo) {
              // Execute the API
              const apiUrl = `${API_BASE_URL}${apiInfo.endpoint}`;
              const response = await fetch(apiUrl, {
                method: apiInfo.method || 'GET',
                headers: { 'Content-Type': 'application/json' },
              });
              
              if (response.ok) {
                const result = await response.json();
                // Format using template's display_template
                const formattedOutput = formatTemplateOutput(config, result);
                addChatMessage('bot', formattedOutput);
                
                // Store in output variable if configured
                if (config.output_variable) {
                  setFlowVariableValues(prev => ({
                    ...prev,
                    [config.output_variable]: result
                  }));
                }
              } else {
                addChatMessage('system', `❌ Error running API: ${response.status}`);
              }
            } else {
              addChatMessage('system', `❌ not found API: ${apiKey}`);
            }
          } else {
            addChatMessage('system', `❌ The template is not configured with an API`);
          }
        } catch (error) {
          addChatMessage('system', `❌ Error: ${error}`);
        }
        break;
        
      case 'value_based':
        // Display configured values
        const values = config.values || [];
        if (values.length > 0) {
          const valueText = values.map((v: any) => `${v.label}: ${v.value}`).join('\n');
          addChatMessage('bot', valueText);
        }
        break;
        
      case 'condition':
        // Evaluate condition and proceed
        const conditionExpr = config.condition || '';
        // Simple evaluation - in real implementation, would parse and evaluate
        let conditionResult = true;
        try {
          // Replace variables in condition
          let evalExpr = conditionExpr;
          Object.keys(flowVariableValues).forEach(key => {
            evalExpr = evalExpr.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), JSON.stringify(flowVariableValues[key]));
          });
          // eslint-disable-next-line no-eval
          conditionResult = eval(evalExpr);
        } catch (e) {
          console.error('Condition evaluation error:', e);
        }
        
        addChatMessage('system', `Condition: ${conditionExpr} = ${conditionResult ? 'Yes' : 'No'}`);
        const nextAfterCondition = getNextNode(node.id, conditionResult);
        if (nextAfterCondition) {
          await executeNode(nextAfterCondition);
        }
        return;
        
      case 'action':
        // Perform action
        addChatMessage('system', `Performing action: ${node.data?.label}`);
        break;
        
      default:
        // For templates or unknown types, check if it has API config
        if (config.api_key || config.config?.api_key) {
          // Treat as API-based template
          try {
            const apiKey = config.api_key || config.config?.api_key;
            addChatMessage('system', `Running template: ${node.data?.label}...`);
            
            const apiInfo = availableApis.find(a => a.api_key === apiKey);
            if (apiInfo) {
              const apiUrl = `${API_BASE_URL}${apiInfo.endpoint}`;
              const response = await fetch(apiUrl, {
                method: apiInfo.method || 'GET',
                headers: { 'Content-Type': 'application/json' },
              });
              
              if (response.ok) {
                const result = await response.json();
                const formattedOutput = formatTemplateOutput(config, result);
                addChatMessage('bot', formattedOutput);
              }
            }
          } catch (error) {
            addChatMessage('system', `❌ Error: ${error}`);
          }
        } else {
          addChatMessage('system', `Passing through: ${node.data?.label}`);
        }
    }
    
    // Move to next node
    const nextNode = getNextNode(node.id);
    if (nextNode) {
      // Small delay for visual effect
      await new Promise(resolve => setTimeout(resolve, 500));
      await executeNode(nextNode);
    } else if (nodeType !== 'end') {
      addChatMessage('system', '⚠️ The flow has no continuation');
      setIsRunning(false);
      setCurrentNodeId(null);
    }
  };

  const runFlow = async () => {
    setIsRunning(true);
    setChatOpen(true);
    setChatMessages([]);
    setWaitingForInput(false);
    setFlowVariableValues({});
    
    // Initialize variables with defaults
    const initialValues: Record<string, any> = {};
    flowVariables.forEach(v => {
      initialValues[v.name] = v.defaultValue || '';
    });
    setFlowVariableValues(initialValues);
    
    addChatMessage('system', '🚀 The flow started running...');
    
    // Find start node
    const startNode = nodes.find(n => n.data?.nodeType === 'start');
    if (startNode) {
      await executeNode(startNode);
    } else {
      addChatMessage('system', '❌ No start point found');
      setIsRunning(false);
    }
  };

  const stopFlow = () => {
    setIsRunning(false);
    setWaitingForInput(false);
    setCurrentNodeId(null);
    addChatMessage('system', '⏹️ The flow was stopped.');
  };

  // Chat drag handlers
  const handleChatDragStart = (e: React.MouseEvent) => {
    setIsDragging(true);
    setDragOffset({
      x: e.clientX - chatPosition.x,
      y: e.clientY - chatPosition.y,
    });
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDragging) {
        setChatPosition({
          x: e.clientX - dragOffset.x,
          y: e.clientY - dragOffset.y,
        });
      }
      if (dialogDragging === 'node') {
        setNodeDialogPosition({
          x: e.clientX - dialogDragOffset.x,
          y: e.clientY - dialogDragOffset.y,
        });
      }
      if (dialogDragging === 'edge') {
        setEdgeDialogPosition({
          x: e.clientX - dialogDragOffset.x,
          y: e.clientY - dialogDragOffset.y,
        });
      }
    };
    
    const handleMouseUp = () => {
      setIsDragging(false);
      setDialogDragging(null);
    };
    
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, dialogDragging, dragOffset, dialogDragOffset]);

  const handleDialogDragStart = (e: React.MouseEvent, dialogType: 'node' | 'edge') => {
    setDialogDragging(dialogType);
    const pos = dialogType === 'node' ? nodeDialogPosition : edgeDialogPosition;
    setDialogDragOffset({
      x: e.clientX - pos.x,
      y: e.clientY - pos.y,
    });
  };

  return (
    <Box sx={{ display: 'flex', height: 'calc(100vh - 64px)', direction: uiDirection }}>
      {/* Sidebar */}
      <Paper sx={{ width: 280, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <Tabs 
          value={sidebarTab} 
          onChange={(_, v) => setSidebarTab(v)}
          variant="fullWidth"
          sx={{ borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab label="Components" />
          <Tab label="Templates" />
          <Tab label="Variables" />
        </Tabs>
        
        <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
          {sidebarTab === 0 && (
            <List dense>
              {SYSTEM_COMPONENTS.map((comp) => (
                <ListItemButton
                  key={comp.type}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/reactflow-type', comp.type);
                    e.dataTransfer.setData('application/reactflow-data', JSON.stringify({ iconType: comp.iconType }));
                  }}
                  sx={{
                    mb: 0.5,
                    borderRadius: 1,
                    bgcolor: comp.color,
                    color: 'white',
                    '&:hover': { bgcolor: comp.color, opacity: 0.9 },
                  }}
                >
                  <ListItemIcon sx={{ color: 'white', minWidth: 36 }}>
                    {getNodeIcon(comp.iconType)}
                  </ListItemIcon>
                  <ListItemText primary={comp.label} />
                </ListItemButton>
              ))}
            </List>
          )}
          
          {sidebarTab === 1 && (
            <List dense>
              {templates.map((template) => {
                const iconType = TEMPLATE_ICONS[template.type] || 'template';
                return (
                  <ListItemButton
                    key={template.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/reactflow-type', template.type || 'template');
                      e.dataTransfer.setData('application/reactflow-data', JSON.stringify({
                        ...template,
                        iconType: iconType,
                      }));
                    }}
                    sx={{ mb: 0.5, borderRadius: 1, border: '1px solid #ddd' }}
                  >
                    <ListItemIcon sx={{ minWidth: 36, color: 'primary.main' }}>
                      {getNodeIcon(iconType)}
                    </ListItemIcon>
                    <ListItemText primary={template.name} secondary={template.description} />
                  </ListItemButton>
                );
              })}
            </List>
          )}
          
          {sidebarTab === 2 && (
            <Box>
              <Button
                fullWidth
                startIcon={<Add />}
                onClick={() => setVariableDialogOpen(true)}
                sx={{ mb: 2 }}
              >
                Add variable
              </Button>
              
              <List dense>
                {flowVariables.map((variable) => (
                  <Box
                    key={variable.name}
                    sx={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: 0.5, 
                      mb: 1,
                      p: 1,
                      bgcolor: '#f5f5f5',
                      borderRadius: 1,
                    }}
                  >
                    <IconButton size="small" onClick={() => copyVariableRef(variable.name)}>
                      <ContentCopy fontSize="small" />
                    </IconButton>
                    <IconButton size="small" onClick={() => {
                      setEditingVariable(variable);
                      setNewVariableName(variable.name);
                      setNewVariableDefault(variable.defaultValue);
                      setVariableDialogOpen(true);
                    }}>
                      <Edit fontSize="small" />
                    </IconButton>
                    <IconButton size="small" color="error" onClick={() => deleteVariable(variable.name)}>
                      <Delete fontSize="small" />
                    </IconButton>
                    <Box sx={{ flex: 1, mr: 1 }}>
                      <Typography variant="body2" fontWeight="bold">{variable.name}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Default: {variable.defaultValue || '(empty)'}
                      </Typography>
                    </Box>
                  </Box>
                ))}
              </List>
            </Box>
          )}
        </Box>
      </Paper>
      
      {/* Main Canvas */}
      <Box sx={{ flex: 1, position: 'relative' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onInit={setReactFlowInstance}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onNodeDoubleClick={onNodeDoubleClick}
          onEdgeDoubleClick={onEdgeDoubleClick}
          nodeTypes={nodeTypes}
          deleteKeyCode={['Backspace', 'Delete']}
          fitView
        >
          <Controls />
          <MiniMap />
          <Background />
          
          {/* Top Panel with Flows and Actions */}
          <Panel position="top-center">
            <Paper sx={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: 1, 
              p: 1,
              maxWidth: '80vw',
            }}>
              {/* Flow Tabs */}
              <Box sx={{ 
                display: 'flex', 
                gap: 0.5, 
                overflowX: 'auto', 
                maxWidth: 400,
                '&::-webkit-scrollbar': { height: 4 },
                '&::-webkit-scrollbar-thumb': { bgcolor: '#ccc', borderRadius: 2 },
              }}>
                {flows.map((flow) => (
                  <Chip
                    key={flow.id}
                    label={flow.flow_name}
                    onClick={() => {
                      setSelectedFlow(flow);
                      loadFlowToCanvas(flow);
                    }}
                    color={selectedFlow?.id === flow.id ? 'primary' : 'default'}
                    variant={selectedFlow?.id === flow.id ? 'filled' : 'outlined'}
                    size="small"
                  />
                ))}
              </Box>
              
              <Divider orientation="vertical" flexItem />
              
              {/* Action Buttons */}
              <Tooltip title="New">
                <IconButton size="small" onClick={createNewFlow}>
                  <Add />
                </IconButton>
              </Tooltip>
              <Tooltip title="Save">
                <IconButton size="small" color="primary" onClick={saveFlow}>
                  <Save />
                </IconButton>
              </Tooltip>
              <Tooltip title="Delete">
                <IconButton size="small" color="error" onClick={deleteFlow}>
                  <Delete />
                </IconButton>
              </Tooltip>
              <Tooltip title={isRunning ? 'Stop' : 'Run'}>
                <IconButton 
                  size="small" 
                  color={isRunning ? 'error' : 'success'}
                  onClick={isRunning ? stopFlow : runFlow}
                >
                  {isRunning ? <Stop /> : <PlayArrow />}
                </IconButton>
              </Tooltip>
              <Tooltip title="Chat">
                <IconButton size="small" onClick={() => setChatOpen(!chatOpen)}>
                  <ChatIcon />
                </IconButton>
              </Tooltip>
            </Paper>
          </Panel>
        </ReactFlow>
      </Box>
      
      {/* Node Edit Dialog */}
      {nodeDialogOpen && editingNode && (
        <Paper
          sx={{
            position: 'fixed',
            top: nodeDialogPosition.y,
            left: nodeDialogPosition.x,
            width: nodeDialogMinimized ? 200 : 400,
            zIndex: 1300,
            direction: uiDirection,
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              p: 1,
              bgcolor: 'primary.main',
              color: 'white',
              cursor: 'move',
            }}
            onMouseDown={(e) => handleDialogDragStart(e, 'node')}
          >
            <Typography variant="subtitle2" sx={{ flex: 1 }}>
              Edit component: {editingNode.data?.label}
            </Typography>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setNodeDialogMinimized(!nodeDialogMinimized)}>
              {nodeDialogMinimized ? <OpenInFull fontSize="small" /> : <Minimize fontSize="small" />}
            </IconButton>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setNodeDialogOpen(false)}>
              <Close fontSize="small" />
            </IconButton>
          </Box>
          
          {!nodeDialogMinimized && (
            <>
              <Box sx={{ p: 2, maxHeight: 400, overflow: 'auto' }}>
                <TextField
                  fullWidth
                  label="Component name"
                  value={editingNode.data?.label || ''}
                  onChange={(e) => setEditingNode({
                    ...editingNode,
                    data: { ...editingNode.data, label: e.target.value }
                  })}
                  sx={{ mb: 2 }}
                />
                
                <Chip 
                  label={`Type: ${editingNode.data?.nodeType}`} 
                  size="small" 
                  sx={{ mb: 2 }} 
                />
                
                {/* API Call specific config */}
                {editingNode.data?.nodeType === 'api_call' && (
                  <>
                    <FormControl fullWidth sx={{ mb: 2 }}>
                      <InputLabel>Select API</InputLabel>
                      <Select
                        value={editingNode.data?.config?.api_key || ''}
                        label="Select API"
                        onChange={(e) => {
                          setEditingNode({
                            ...editingNode,
                            data: {
                              ...editingNode.data,
                              config: { ...editingNode.data.config, api_key: e.target.value }
                            }
                          });
                        }}
                      >
                        {availableApis.map((api) => (
                          <MenuItem key={api.api_key} value={api.api_key}>
                            {api.display_name} ({api.method})
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    
                    {editingNode.data?.config?.api_key && (
                      <Box sx={{ mb: 2 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => fetchApiFields(editingNode.data?.config?.api_key)}
                          disabled={loadingApiFields}
                          startIcon={loadingApiFields ? <CircularProgress size={16} /> : <Refresh />}
                        >
                          {loadingApiFields ? 'Loading...' : 'Load fields from API'}
                        </Button>
                        {apiResponseFields[editingNode.data?.config?.api_key] && (
                          <Chip 
                            label={`${apiResponseFields[editingNode.data?.config?.api_key].length} fields loaded`} 
                            size="small" 
                            color="success"
                            sx={{ mr: 1 }}
                          />
                        )}
                      </Box>
                    )}
                    
                    <Divider sx={{ my: 2 }} />
                    
                    <Typography variant="subtitle2" gutterBottom>
                      Map results to variables
                    </Typography>
                    
                    {responseMappings.map((mapping, index) => (
                      <Box key={index} sx={{ display: 'flex', gap: 1, mb: 1, alignItems: 'center' }}>
                        <IconButton 
                          size="small" 
                          color="error"
                          onClick={() => setResponseMappings(prev => prev.filter((_, i) => i !== index))}
                        >
                          <Delete fontSize="small" />
                        </IconButton>
                        
                        <FormControl size="small" sx={{ flex: 1 }}>
                          <InputLabel>Field from API</InputLabel>
                          <Select
                            value={mapping.apiField}
                            label="Field from API"
                            onChange={(e) => {
                              const updated = [...responseMappings];
                              updated[index].apiField = e.target.value;
                              setResponseMappings(updated);
                            }}
                          >
                            {(apiResponseFields[editingNode.data?.config?.api_key] || ['Load fields...'])
                              .map((field) => (
                                <MenuItem key={field} value={field}>{field}</MenuItem>
                              ))
                            }
                          </Select>
                        </FormControl>
                        
                        <Typography>←</Typography>
                        
                        <FormControl size="small" sx={{ flex: 1 }}>
                          <InputLabel>Variable</InputLabel>
                          <Select
                            value={mapping.variable}
                            label="Variable"
                            onChange={(e) => {
                              const updated = [...responseMappings];
                              updated[index].variable = e.target.value;
                              setResponseMappings(updated);
                            }}
                          >
                            {flowVariables.map((v) => (
                              <MenuItem key={v.name} value={v.name}>{v.name}</MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      </Box>
                    ))}
                    
                    <Button
                      size="small"
                      startIcon={<Add />}
                      onClick={() => setResponseMappings(prev => [...prev, { variable: '', apiField: '' }])}
                    >
                      Add mapping
                    </Button>
                  </>
                )}
                
                {/* Message node config */}
                {editingNode.data?.nodeType === 'message' && (
                  <TextField
                    fullWidth
                    multiline
                    rows={3}
                    label="Message content"
                    value={editingNode.data?.config?.message || ''}
                    onChange={(e) => setEditingNode({
                      ...editingNode,
                      data: {
                        ...editingNode.data,
                        config: { ...editingNode.data.config, message: e.target.value }
                      }
                    })}
                    helperText="You can use variables: {{variable_name}}"
                  />
                )}
              </Box>
              
              <Box sx={{ p: 1, display: 'flex', gap: 1, borderTop: 1, borderColor: 'divider' }}>
                <Button variant="contained" onClick={saveNodeConfig}>Save</Button>
                <Button 
                  color="error" 
                  onClick={() => {
                    setNodes(nds => nds.filter(n => n.id !== editingNode.id));
                    setEdges(eds => eds.filter(e => 
                      e.source !== editingNode.id && e.target !== editingNode.id
                    ));
                    setNodeDialogOpen(false);
                  }}
                >
                  Delete component
                </Button>
                <Button onClick={() => setNodeDialogOpen(false)}>Cancel</Button>
              </Box>
            </>
          )}
        </Paper>
      )}
      
      {/* Edge Edit Dialog */}
      {edgeDialogOpen && editingEdge && (
        <Paper
          sx={{
            position: 'fixed',
            top: edgeDialogPosition.y,
            left: edgeDialogPosition.x,
            width: edgeDialogMinimized ? 200 : 350,
            zIndex: 1300,
            direction: uiDirection,
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              p: 1,
              bgcolor: 'secondary.main',
              color: 'white',
              cursor: 'move',
            }}
            onMouseDown={(e) => handleDialogDragStart(e, 'edge')}
          >
            <Typography variant="subtitle2" sx={{ flex: 1 }}>
              Edit connection
            </Typography>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setEdgeDialogMinimized(!edgeDialogMinimized)}>
              {edgeDialogMinimized ? <OpenInFull fontSize="small" /> : <Minimize fontSize="small" />}
            </IconButton>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setEdgeDialogOpen(false)}>
              <Close fontSize="small" />
            </IconButton>
          </Box>
          
          {!edgeDialogMinimized && (
            <>
              <Box sx={{ p: 2 }}>
                <TextField
                  fullWidth
                  label="Label"
                  value={editingEdge.label || ''}
                  onChange={(e) => setEditingEdge({ ...editingEdge, label: e.target.value })}
                  sx={{ mb: 2 }}
                />
                
                <FormControl fullWidth sx={{ mb: 2 }}>
                  <InputLabel>Field to check</InputLabel>
                  <Select
                    value={editingEdge.data?.conditionField || ''}
                    label="Field to check"
                    onChange={(e) => setEditingEdge({
                      ...editingEdge,
                      data: { ...editingEdge.data, conditionField: e.target.value }
                    })}
                  >
                    {flowVariables.map((v) => (
                      <MenuItem key={v.name} value={v.name}>{v.name}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                
                <FormControl fullWidth sx={{ mb: 2 }}>
                  <InputLabel>Operator</InputLabel>
                  <Select
                    value={editingEdge.data?.operator || '=='}
                    label="Operator"
                    onChange={(e) => setEditingEdge({
                      ...editingEdge,
                      data: { ...editingEdge.data, operator: e.target.value }
                    })}
                  >
                    <MenuItem value="==">equals</MenuItem>
                    <MenuItem value="!=">not equal to</MenuItem>
                    <MenuItem value=">">greater than</MenuItem>
                    <MenuItem value="<">less than</MenuItem>
                    <MenuItem value=">=">greater than or equal to</MenuItem>
                    <MenuItem value="<=">less than or equal to</MenuItem>
                    <MenuItem value="contains">contains</MenuItem>
                  </Select>
                </FormControl>
                
                <TextField
                  fullWidth
                  label="Value to compare"
                  value={editingEdge.data?.conditionValue || ''}
                  onChange={(e) => setEditingEdge({
                    ...editingEdge,
                    data: { ...editingEdge.data, conditionValue: e.target.value }
                  })}
                />
              </Box>
              
              <Box sx={{ p: 1, display: 'flex', gap: 1, borderTop: 1, borderColor: 'divider' }}>
                <Button variant="contained" onClick={saveEdgeConfig}>Save</Button>
                <Button 
                  color="error" 
                  onClick={() => {
                    setEdges(eds => eds.filter(e => e.id !== editingEdge.id));
                    setEdgeDialogOpen(false);
                  }}
                >
                  Delete connection
                </Button>
                <Button onClick={() => setEdgeDialogOpen(false)}>Cancel</Button>
              </Box>
            </>
          )}
        </Paper>
      )}
      
      {/* Variable Dialog */}
      <Dialog open={variableDialogOpen} onClose={() => setVariableDialogOpen(false)}>
        <DialogTitle>
          {editingVariable ? 'Edit variable' : 'Add new variable'}
        </DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            label="Variable name"
            value={newVariableName}
            onChange={(e) => setNewVariableName(e.target.value)}
            sx={{ mt: 1, mb: 2 }}
          />
          <TextField
            fullWidth
            label="Default value"
            value={newVariableDefault}
            onChange={(e) => setNewVariableDefault(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => {
            setVariableDialogOpen(false);
            setEditingVariable(null);
            setNewVariableName('');
            setNewVariableDefault('');
          }}>
            Cancel
          </Button>
          <Button variant="contained" onClick={addVariable}>
            {editingVariable ? 'Update' : 'Add'}
          </Button>
        </DialogActions>
      </Dialog>
      
      {/* Chat Panel */}
      {chatOpen && (
        <Paper
          ref={chatRef}
          sx={{
            position: 'fixed',
            top: chatPosition.y,
            left: chatPosition.x,
            width: chatMinimized ? 200 : 380,
            height: chatMinimized ? 'auto' : 450,
            zIndex: 1200,
            display: 'flex',
            flexDirection: 'column',
            direction: uiDirection,
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              p: 1,
              bgcolor: 'primary.main',
              color: 'white',
              cursor: 'move',
            }}
            onMouseDown={handleChatDragStart}
          >
            <ChatIcon sx={{ mr: 1 }} />
            <Typography variant="subtitle2" sx={{ flex: 1 }}>
              Simulation chat
            </Typography>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setChatMinimized(!chatMinimized)}>
              {chatMinimized ? <OpenInFull fontSize="small" /> : <Minimize fontSize="small" />}
            </IconButton>
            <IconButton size="small" sx={{ color: 'white' }} onClick={() => setChatOpen(false)}>
              <Close fontSize="small" />
            </IconButton>
          </Box>
          
          {!chatMinimized && (
            <>
              <Box sx={{ flex: 1, overflow: 'auto', p: 1, bgcolor: '#f5f5f5' }}>
                {chatMessages.map((msg) => (
                  <Box
                    key={msg.id}
                    sx={{
                      display: 'flex',
                      justifyContent: msg.sender === 'user' ? 'flex-start' : 'flex-end',
                      mb: 1,
                    }}
                  >
                    <Paper
                      sx={{
                        p: 1,
                        maxWidth: '80%',
                        bgcolor: msg.sender === 'user' ? 'primary.light' : 
                                 msg.sender === 'system' ? 'grey.300' : 'white',
                        color: msg.sender === 'user' ? 'white' : 'text.primary',
                      }}
                    >
                      <Typography 
                        variant="body2" 
                        component="div"
                        sx={{ whiteSpace: 'pre-wrap' }}
                      >
                        {renderMessageWithLinks(msg.text)}
                      </Typography>
                    </Paper>
                  </Box>
                ))}
              </Box>
              
              <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider', display: 'flex', gap: 1 }}>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Type a message..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleChatSubmit()}
                />
                <IconButton color="primary" onClick={handleChatSubmit}>
                  <Send />
                </IconButton>
              </Box>
            </>
          )}
        </Paper>
      )}
    </Box>
  );
}
