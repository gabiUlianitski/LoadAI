import { ComponentConfig } from '../types';

export const VectorSourceConfig: ComponentConfig = {
  type: 'vector-source',
  category: 'vector',
  name: 'Vector Source',
  description: 'Stream vectors from a DB / file connector',
  icon: '📥',
  tabs: [
    { id: 'basic', label: 'Source' },
    { id: 'advanced', label: 'Advanced' },
  ],
  fields: [
    {
      name: 'connector_id',
      label: 'Source Connector',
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
      helpText: 'Model that produced these vectors (Embedding Models page). Used by a connected VectorVault Projector',
      tab: 'basic',
    },
    {
      name: 'batch_size',
      label: 'Batch Size',
      type: 'number',
      default: 5000,
      helpText: 'Vectors per streamed batch (memory-safe)',
      tab: 'basic',
    },
    {
      name: 'max_vectors',
      label: 'Max Vectors',
      type: 'number',
      default: 0,
      helpText: '0 = stream everything',
      tab: 'advanced',
    },
  ],
};