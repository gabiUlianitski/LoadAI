import { ComponentConfig } from '../types';

export const ApiRequestConfig: ComponentConfig = {
  type: 'api-request',
  category: 'standard',
  name: 'API Request',
  description: 'Internal or External API calls',
  icon: '🌐',
  tabs: [
    { id: 'type', label: 'API Type' },
    { id: 'internal', label: 'Internal API' },
    { id: 'external_basic', label: 'Basic' },
    { id: 'external_auth', label: 'Auth' },
    { id: 'external_advanced', label: 'Advanced' },
  ],
  fields: [
    // API Type Selection (first tab)
    {
      name: 'api_mode',
      label: 'API Mode',
      type: 'select',
      options: ['Internal API', 'External API'],
      default: 'Internal API',
      helpText: 'Internal: Select from existing APIs. External: Make HTTP requests to any URL.',
      tab: 'type',
    },
    
    // Internal API tab fields
    {
      name: 'internal_api_key',
      label: 'Select API',
      type: 'select',
      options: [], // Will be populated dynamically
      placeholder: 'Choose an API from the system',
      helpText: 'Select an existing API from your API registry',
      tab: 'internal',
    },
    {
      name: 'internal_params',
      label: 'API Parameters (JSON)',
      type: 'json',
      placeholder: '{\n  "param1": "{{variable1}}"\n}',
      helpText: 'Parameters to pass to the API. Use {{variableName}} for flow variables.',
      tab: 'internal',
    },
    {
      name: 'output_variable',
      label: 'Store Result In Variable',
      type: 'text',
      placeholder: 'api_result',
      helpText: 'Variable name to store the API response',
      tab: 'internal',
    },
    {
      name: 'output_mappings',
      label: 'Field Mappings (JSON)',
      type: 'json',
      placeholder: '[\n  {"apiField": "data.id", "variable": "result_id"},\n  {"apiField": "data.name", "variable": "result_name"}\n]',
      helpText: 'Map specific API response fields to flow variables',
      tab: 'internal',
    },
    
    // External API - Basic tab
    {
      name: 'url',
      label: 'URL',
      type: 'text',
      placeholder: 'https://api.example.com/data',
      required: true,
      tab: 'external_basic',
    },
    {
      name: 'method',
      label: 'Method',
      type: 'select',
      options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      default: 'GET',
      tab: 'external_basic',
    },
    {
      name: 'headers',
      label: 'Headers (JSON)',
      type: 'json',
      default: '{\n  "Content-Type": "application/json"\n}',
      tab: 'external_basic',
    },
    {
      name: 'body',
      label: 'Body (JSON)',
      type: 'json',
      placeholder: '{\n  "key": "{{input.value}}"\n}',
      helpText: 'Request body for POST/PUT/PATCH',
      tab: 'external_basic',
    },
    
    // External API - Auth tab
    {
      name: 'auth_type',
      label: 'Auth Type',
      type: 'select',
      options: ['None', 'Bearer Token', 'API Key', 'Basic Auth'],
      default: 'None',
      tab: 'external_auth',
    },
    {
      name: 'auth_token',
      label: 'Token/Key',
      type: 'password',
      placeholder: 'Your API key or token',
      tab: 'external_auth',
    },
    {
      name: 'auth_header',
      label: 'Auth Header Name',
      type: 'text',
      placeholder: 'X-API-Key',
      default: 'Authorization',
      tab: 'external_auth',
    },
    
    // External API - Advanced tab
    {
      name: 'timeout',
      label: 'Timeout (seconds)',
      type: 'number',
      default: 30,
      tab: 'external_advanced',
    },
    {
      name: 'retries',
      label: 'Retries',
      type: 'number',
      default: 3,
      tab: 'external_advanced',
    },
    {
      name: 'follow_redirects',
      label: 'Follow Redirects',
      type: 'boolean',
      default: true,
      tab: 'external_advanced',
    },
    {
      name: 'external_output_variable',
      label: 'Store Result In Variable',
      type: 'text',
      placeholder: 'api_response',
      helpText: 'Variable name to store the response',
      tab: 'external_advanced',
    },
  ],
};
