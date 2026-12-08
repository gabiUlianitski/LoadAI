import { ComponentConfig } from '../types';

export const RawDataSourceConfig: ComponentConfig = {
  type: 'raw-data-source',
  category: 'vector',
  name: 'Raw Data Source',
  description: 'Read raw rows or documents from a file, storage, or relational DB connector',
  icon: '📄',
  tabs: [{ id: 'basic', label: 'Source' }],
  fields: [
    { name: 'node_name', label: 'Node Name (Display Label)', type: 'text', placeholder: 'e.g. Customer Profile Source', tab: 'basic' },
    { name: 'connector_id', label: 'Raw Data Connector', type: 'connector', connectorCategories: ['file', 'storage', 'rdb'], required: true, tab: 'basic' },
    { name: 'max_records', label: 'Max Source Records (0 = all)', type: 'number', default: 0, placeholder: '0', tab: 'basic' },
  ],
};
