import { ComponentConfig } from '../types';

export const FileSourceConfig: ComponentConfig = {
  type: 'file-source',
  category: 'vector',
  name: 'File / Storage Source',
  description: 'Read records from a PDF, CSV, JSON, or TXT file/storage connector',
  icon: '📂',
  tabs: [{ id: 'basic', label: 'Source' }],
  fields: [
    { name: 'node_name', label: 'Node Name (Display Label)', type: 'text', placeholder: 'e.g. Customer Profile Source', tab: 'basic' },
    { name: 'connector_id', label: 'File / Storage Connector', type: 'connector', connectorCategories: ['file', 'storage'], required: true, tab: 'basic' },
    { name: 'max_records', label: 'Max Records (0 = all)', type: 'number', default: 0, tab: 'basic' },
  ],
};
