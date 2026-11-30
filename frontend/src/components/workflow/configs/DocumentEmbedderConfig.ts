import { ComponentConfig } from '../types';

export const DocumentEmbedderConfig: ComponentConfig = {
  type: 'document-embedder',
  category: 'ai_transformation',
  name: 'Document Embedder',
  description: 'Chunk & embed upstream records into a Vector Stream',
  icon: '🧬',
  tabs: [{ id: 'basic', label: 'Model' }, { id: 'chunking', label: 'Chunking' }],
  fields: [
    { name: 'embedding_model_id', label: 'Embedding Model', type: 'model', required: true, tab: 'basic' },
    { name: 'chunk_size', label: 'Chunk Size (chars)', type: 'number', default: 500, tab: 'chunking' },
    { name: 'chunk_overlap', label: 'Chunk Overlap (chars)', type: 'number', default: 80, tab: 'chunking' },
    { name: 'batch_size', label: 'Batch Size', type: 'number', default: 64, tab: 'chunking' },
  ],
};
