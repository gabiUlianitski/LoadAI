import { ComponentConfig } from '../types';

export const AirtableSourceConfig: ComponentConfig = {
  type: 'airtable-source',
  category: 'vector',
  name: 'Airtable Source',
  description: 'Read records from an Airtable table',
  icon: '\u{1F4CB}',
  fields: [
    { name: 'connector_id', label: 'Airtable Connector', type: 'connector', connectorCategories: ['integrations'], connectorProviders: ['airtable'], required: true, helpText: 'Select a saved Airtable connector' },
    { name: 'table_name', label: 'Table', type: 'text', placeholder: 'Select a table...', required: false },
    { name: 'view', label: 'View Name (optional)', type: 'text', placeholder: 'Grid view' },
    { name: 'filter_formula', label: 'Filter Formula (optional)', type: 'text', placeholder: "{Status} = 'Active'" },
    { name: 'max_records', label: 'Max Records', type: 'number', default: 100 },
  ],
  outputFields: [
    { name: 'records', type: 'array', description: 'Flattened Airtable table records' },
    { name: 'records[].id', type: 'string', description: 'Airtable record ID (rec...)' },
    { name: 'records[].createdTime', type: 'string', description: 'Record creation timestamp' },
    { name: 'records[].text', type: 'string', description: 'Normalized text content for embedding' },
    { name: 'count', type: 'number', description: 'Total records returned' },
    { name: 'base_id', type: 'string', description: 'Resolved Base ID' },
    { name: 'table_name', type: 'string', description: 'Resolved Table Name' },
  ],
};

export const AirtableTargetConfig: ComponentConfig = {
  type: 'airtable-target',
  category: 'vector',
  name: 'Airtable Target',
  description: 'Write or update records in an Airtable table',
  icon: '\u{1F4E4}',
  fields: [
    { name: 'connector_id', label: 'Airtable Connector', type: 'connector', connectorCategories: ['integrations'], connectorProviders: ['airtable'], required: true, helpText: 'Select a saved Airtable connector' },
    { name: 'table_name', label: 'Table', type: 'text', placeholder: 'Select a table...', required: false },
    { name: 'mode', label: 'Write Mode', type: 'select', options: ['Create Records', 'Update Record'], default: 'Create Records' },
    { name: 'record_id', label: 'Record ID (for Update)', type: 'text', placeholder: 'recXXXXXXXXXXXXXX' },
    { name: 'fields', label: 'Fields JSON (optional if upstream records provided)', type: 'json', placeholder: '{"Name": "{{input.name}}"}' },
  ],
};

export const AirtableConfig: ComponentConfig = { ...AirtableTargetConfig, type: 'airtable' };
