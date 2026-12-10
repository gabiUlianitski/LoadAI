import { ComponentConfig } from '../types';

export const DocumentEmbedderConfig: ComponentConfig = {
  type: 'document-embedder',
  category: 'ai_transformation',
  name: 'Generate Vectors',
  description: 'Chunk & embed upstream records into a Vector Stream',
  icon: '🧬',
  tabs: [
    { id: 'fields', label: 'Fields' },
    { id: 'model', label: 'Model' },
    { id: 'mapping', label: 'Mapping' },
  ],
  fields: [
    { name: 'id_field', label: 'Record ID', type: 'text', default: null, tab: 'fields' },
    { name: 'embed_fields', label: 'Embed Fields', type: 'json', default: [], tab: 'fields' },
    { name: 'metadata_fields', label: 'Metadata Fields', type: 'json', default: [], tab: 'fields' },
    {
      name: 'embedding_model_id',
      label: 'Embedding Model',
      type: 'model',
      required: true,
      default: 'BAAI/bge-small-en-v1.5',
      tab: 'model',
    },
    { name: 'chunk_size', label: 'Chunk Size (chars)', type: 'number', default: 500, tab: 'model' },
    { name: 'chunk_overlap', label: 'Chunk Overlap (chars)', type: 'number', default: 80, tab: 'model' },
    { name: 'batch_size', label: 'Batch Size', type: 'number', default: 64, tab: 'model' },
  ],
};
