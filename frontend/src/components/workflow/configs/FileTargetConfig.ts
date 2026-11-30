import { ComponentConfig } from '../types';

export const FileTargetConfig: ComponentConfig = {
  type: 'file-target',
  category: 'vector',
  name: 'File / Storage Target',
  description: 'Write upstream records to a JSON, JSONL, or CSV file connector',
  icon: '📤',
  tabs: [{ id: 'basic', label: 'Target' }],
  fields: [
    { name: 'connector_id', label: 'File / Storage Connector', type: 'connector', connectorCategories: ['file', 'storage'], required: true, tab: 'basic' },
    { name: 'filename', label: 'Output Filename (if folder connector)', type: 'text', default: 'output.jsonl', tab: 'basic' },
  ],
};
