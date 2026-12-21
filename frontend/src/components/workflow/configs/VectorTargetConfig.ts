import { ComponentConfig } from '../types';

export const VectorTargetConfig: ComponentConfig = {
  type: 'vector-target',
  category: 'vector',
  name: 'Vector Target',
  description: 'Bulk-upsert vectors into a DB / file connector',
  icon: '📤',
  tabs: [{ id: 'basic', label: 'Target' }],
  fields: [
    { name: 'node_name', label: 'Node Name (Display Label)', type: 'text', placeholder: 'e.g. Customer Profile Source', tab: 'basic' },
    {
      name: 'connector_id',
      label: 'Target Connector',
      type: 'connector',
      connectorCategories: ['db', 'file'],
      required: true,
      helpText: 'Saved database or file connector (Connectors page)',
      tab: 'basic',
    },
    {
      name: 'write_mode',
    label: 'Write Mode',
    type: 'select',
    default: 'append',
    options: ['append', 'overwrite'],
  },
  {
    name: 'collection',
      label: 'Target Table / Collection',
      type: 'text',
      placeholder: 'Select or enter target table name...',
      helpText: 'Existing table from the connector or a new table name to create',
      tab: 'basic',
    },
    {
      name: 'create_if_missing',
      label: 'Create table / collection if missing',
      type: 'boolean',
      default: true,
      helpText: 'pgvector table, Qdrant collection or SQLite table',
      tab: 'basic',
    },
  ],
};
