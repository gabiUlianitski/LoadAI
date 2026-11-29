import { ComponentConfig } from '../types';

export const VectorTargetConfig: ComponentConfig = {
  type: 'vector-target',
  category: 'vector',
  name: 'Vector Target',
  description: 'Bulk-upsert vectors into a DB / file connector',
  icon: '📤',
  tabs: [{ id: 'basic', label: 'Target' }],
  fields: [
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
      name: 'embedding_model_id',
      label: 'Embedding Model',
      type: 'model',
      modelDimensionsFrom: 'self',
      helpText: 'Model space of the target vectors (Embedding Models page). A connected VectorVault Projector projects into it',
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
