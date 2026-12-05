/**
 * Workflow Components Registry
 * Central registry for all workflow component configurations
 */

import { ComponentConfig, ComponentCategory } from './types';

// Import all component configs
import { TriggerManualConfig } from './configs/TriggerManualConfig';
import { TriggerWebhookConfig } from './configs/TriggerWebhookConfig';
import { TriggerEventConfig } from './configs/TriggerEventConfig';
import { ApiRequestConfig } from './configs/ApiRequestConfig';
import { ConditionConfig } from './configs/ConditionConfig';
import { LoopConfig } from './configs/LoopConfig';
import { LoopEndConfig } from './configs/LoopEndConfig';
import { TransformConfig } from './configs/TransformConfig';
import { MergeConfig } from './configs/MergeConfig';
import { DelayConfig } from './configs/DelayConfig';
import { GptConfig } from './configs/GptConfig';
import { ClaudeConfig } from './configs/ClaudeConfig';
import { GeminiConfig } from './configs/GeminiConfig';
import { PerplexityConfig } from './configs/PerplexityConfig';
import { ImageGenConfig } from './configs/ImageGenConfig';
import { VideoGenConfig } from './configs/VideoGenConfig';
import { FirecrawlConfig } from './configs/FirecrawlConfig';
import { ChromeExtConfig } from './configs/ChromeExtConfig';
import { WebAgentConfig } from './configs/WebAgentConfig';
import { SearchApiConfig } from './configs/SearchApiConfig';
import { SlackConfig } from './configs/SlackConfig';
import { GoogleSheetsConfig } from './configs/GoogleSheetsConfig';
import { GmailConfig } from './configs/GmailConfig';
import { AirtableConfig } from './configs/AirtableConfig';
import { PipedreamConfig } from './configs/PipedreamConfig';
import { CustomCodeConfig } from './configs/CustomCodeConfig';
import { ReusableConfig } from './configs/ReusableConfig';
import { StateStoreConfig } from './configs/StateStoreConfig';
import { VectorSourceConfig } from './configs/VectorSourceConfig';
import { VectorVaultProjectorConfig } from './configs/VectorVaultProjectorConfig';
import { VectorTargetConfig } from './configs/VectorTargetConfig';
import { VectorVaultTrainerConfig } from './configs/VectorVaultTrainerConfig';
import { ModelTargetConfig } from './configs/ModelTargetConfig';
import { DocumentEmbedderConfig } from './configs/DocumentEmbedderConfig';
import { VectorFieldMapperConfig } from './configs/VectorFieldMapperConfig';
import { RawDataSourceConfig } from './configs/RawDataSourceConfig';
import { MCPSourceConfig } from './configs/MCPSourceConfig';
import { RdbSourceConfig } from './configs/RdbSourceConfig';
import { RdbTargetConfig } from './configs/RdbTargetConfig';
import { FileSourceConfig } from './configs/FileSourceConfig';
import { FileTargetConfig } from './configs/FileTargetConfig';


// Component Registry
export const componentRegistry: Record<string, ComponentConfig> = {
  // Triggers
  'trigger-manual': TriggerManualConfig,
  'trigger-webhook': TriggerWebhookConfig,
  'trigger-event': TriggerEventConfig,
  // Standard
  'api-request': ApiRequestConfig,
  'condition': ConditionConfig,
  'loop': LoopConfig,
  'loop_end': LoopEndConfig,
  'data-transform': TransformConfig,
  'merge': MergeConfig,
  'delay': DelayConfig,
  // AI/LLM
  'llm-gpt': GptConfig,
  'llm-claude': ClaudeConfig,
  'llm-gemini': GeminiConfig,
  'llm-perplexity': PerplexityConfig,
  'image-gen': ImageGenConfig,
  'video-gen': VideoGenConfig,
  // Scraping
  'firecrawl': FirecrawlConfig,
  'chrome-ext': ChromeExtConfig,
  'web-agent': WebAgentConfig,
  'searchapi': SearchApiConfig,
  // Integrations
  'slack': SlackConfig,
  'google-sheets': GoogleSheetsConfig,
  'gmail': GmailConfig,
  'airtable': AirtableConfig,
  'pipedream': PipedreamConfig,
  // Custom
  'custom-code': CustomCodeConfig,
  'reusable': ReusableConfig,
  'state-store': StateStoreConfig,
  // Vector / VectorVault
  'vector-source': VectorSourceConfig,
  'vectorvault-projector': VectorVaultProjectorConfig,
  'vector-target': VectorTargetConfig,
  'vectorvault-trainer': VectorVaultTrainerConfig,
  'vectorvault-model-target': ModelTargetConfig,
  'document-embedder': DocumentEmbedderConfig,
  'raw-data-source': RawDataSourceConfig,
  'mcp-source': MCPSourceConfig,
  'rdb-source': RdbSourceConfig,
  'rdb-target': RdbTargetConfig,
  'file-source': FileSourceConfig,
  'file-target': FileTargetConfig,
  'vector-field-mapper': VectorFieldMapperConfig,
};

// Get component by type
export function getComponent(type: string): ComponentConfig | undefined {
  return componentRegistry[type];
}

// Get all components
export function getAllComponents(): ComponentConfig[] {
  return Object.values(componentRegistry);
}

// Get components by category
export function getComponentsByCategory(category: ComponentCategory): ComponentConfig[] {
  return Object.values(componentRegistry).filter(c => c.category === category);
}

// Categories
export const categories: { id: ComponentCategory; label: string; icon: string }[] = [
  { id: 'trigger', label: 'Triggers', icon: '🚀' },
  { id: 'standard', label: 'Standard', icon: '⚙️' },
  { id: 'ai', label: 'AI/LLM', icon: '🤖' },
  { id: 'ai_transformation', label: 'AI Transformation', icon: '🧠' },
  { id: 'scraping', label: 'Web Scraping', icon: '🕷️' },
  { id: 'integrations', label: 'Integrations', icon: '🔌' },
  { id: 'custom', label: 'Custom', icon: '🔧' },
  { id: 'vector', label: 'Vector / VectorVault', icon: '🧬' },
];

// Export types
export * from './types';
