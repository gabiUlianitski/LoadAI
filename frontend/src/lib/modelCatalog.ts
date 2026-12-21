export type ProviderKey = 'huggingface' | 'openai' | 'cohere' | 'custom';

export interface CatalogModelItem {
  name: string;
  model_id: string;
  dimensions: number;
  note: string;
  base_url?: string;
}

export interface ProviderGuide {
  key: ProviderKey;
  label: string;
  badge: string;
  requiresKey: boolean;
  hasBaseUrl: boolean;
  defaultBaseUrl: string;
  keyPlaceholder: string;
  docsLabel: string;
  docsUrl: string;
  steps: string[];
  models: CatalogModelItem[];
}

export const PROVIDER_CATALOG: Record<ProviderKey, ProviderGuide> = {
  huggingface: {
    key: 'huggingface',
    label: 'Built-in Local',
    badge: 'No API Key ? Offline',
    requiresKey: false,
    hasBaseUrl: false,
    defaultBaseUrl: '',
    keyPlaceholder: '',
    docsLabel: 'Browse HuggingFace Sentence-Transformers',
    docsUrl: 'https://huggingface.co',
    steps: [
      'Runs 100% locally on your LoadAI server using FastEmbed / SentenceTransformers?no API key or internet billing required.',
      'Pick a preset below or enter any HuggingFace model ID (or local trained_models/ folder path).',
    ],
    models: [
      { name: 'BGE Small English v1.5', model_id: 'BAAI/bge-small-en-v1.5', dimensions: 384, note: 'Fast default English retrieval' },
      { name: 'BGE Base English v1.5', model_id: 'BAAI/bge-base-en-v1.5', dimensions: 768, note: 'Balanced accuracy and speed' },
      { name: 'BGE Large English v1.5', model_id: 'BAAI/bge-large-en-v1.5', dimensions: 1024, note: 'High-precision English retrieval' },
      { name: 'All-MiniLM-L6-v2', model_id: 'sentence-transformers/all-MiniLM-L6-v2', dimensions: 384, note: 'Lightweight general similarity' },
      { name: 'Multilingual E5 Large', model_id: 'intfloat/multilingual-e5-large', dimensions: 1024, note: '100+ languages (Hebrew, English, etc.)' },
      { name: 'Custom Domain Embedder v1', model_id: 'trained_models/custom-domain-embedder-v1', dimensions: 384, note: 'Your local fine-tuned model weights' },
    ],
  },
  openai: {
    key: 'openai',
    label: 'OpenAI',
    badge: 'Cloud BYOK',
    requiresKey: true,
    hasBaseUrl: false,
    defaultBaseUrl: '',
    keyPlaceholder: 'sk-proj-...',
    docsLabel: 'Get an OpenAI API Key',
    docsUrl: 'https://openai.com',
    steps: [
      'Open the OpenAI API Keys dashboard using the link above and sign in.',
      'Click "+ Create new secret key", copy the key starting with sk-..., and paste it below.',
      'Click "Test Connection" to verify your key before saving.',
    ],
    models: [
      { name: 'OpenAI text-embedding-3-small', model_id: 'text-embedding-3-small', dimensions: 1536, note: 'Fast, low-cost OpenAI standard' },
      { name: 'OpenAI text-embedding-3-large', model_id: 'text-embedding-3-large', dimensions: 3072, note: 'Highest accuracy OpenAI embeddings' },
      { name: 'OpenAI text-embedding-ada-002', model_id: 'text-embedding-ada-002', dimensions: 1536, note: 'Legacy OpenAI v2 embeddings' },
    ],
  },
  cohere: {
    key: 'cohere',
    label: 'Cohere',
    badge: 'Cloud BYOK',
    requiresKey: true,
    hasBaseUrl: false,
    defaultBaseUrl: '',
    keyPlaceholder: 'cohere-api-key-...',
    docsLabel: 'Get a Cohere API Key',
    docsUrl: 'https://cohere.com',
    steps: [
      'Open the Cohere Dashboard API Keys page using the link above.',
      'Copy your Trial or Production API key and paste it into the API Key field below.',
      'Click "Test Connection" to validate access.',
    ],
    models: [
      { name: 'Cohere Embed English v3.0', model_id: 'embed-english-v3.0', dimensions: 1024, note: 'English semantic search & RAG' },
      { name: 'Cohere Embed Multilingual v3.0', model_id: 'embed-multilingual-v3.0', dimensions: 1024, note: '100+ languages semantic search' },
      { name: 'Cohere Embed English Light v3.0', model_id: 'embed-english-light-v3.0', dimensions: 384, note: 'Low-latency English model' },
    ],
  },
  custom: {
    key: 'custom',
    label: 'Custom / Ollama',
    badge: 'Self-Hosted / OpenAI-Compatible',
    requiresKey: false,
    hasBaseUrl: true,
    defaultBaseUrl: 'http://localhost:11434/v1',
    keyPlaceholder: 'Optional (leave blank for local Ollama)',
    docsLabel: 'Browse Ollama Embedding Models',
    docsUrl: 'https://ollama.com',
    steps: [
      'For local Ollama: run "ollama pull nomic-embed-text" in your terminal and keep http://localhost:11434/v1.',
      'Click "Fetch from Endpoint" to auto-discover models running on your server, or pick a preset below.',
      'For vLLM, LM Studio, or OpenRouter: enter the /v1 Base URL and API key (if required).',
    ],
    models: [
      { name: 'Ollama Nomic Embed Text', model_id: 'nomic-embed-text', dimensions: 768, note: 'Popular local Ollama embedder', base_url: 'http://localhost:11434/v1' },
      { name: 'Ollama MxBai Embed Large', model_id: 'mxbai-embed-large', dimensions: 1024, note: 'High-accuracy local Ollama model', base_url: 'http://localhost:11434/v1' },
      { name: 'Ollama BGE-M3 (Multilingual)', model_id: 'bge-m3', dimensions: 1024, note: 'Multilingual self-hosted embedder', base_url: 'http://localhost:11434/v1' },
      { name: 'Ollama All-MiniLM', model_id: 'all-minilm', dimensions: 384, note: 'Fast 384D local Ollama model', base_url: 'http://localhost:11434/v1' },
    ],
  },
};
