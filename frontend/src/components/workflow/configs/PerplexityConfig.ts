import { ComponentConfig } from '../types';

export const PerplexityConfig: ComponentConfig = {
  type: 'llm-perplexity',
  category: 'ai',
  name: 'Perplexity',
  description: 'Real-time AI search',
  icon: '🔍',
  fields: [
    {
      name: 'model',
      label: 'Model',
      type: 'select',
      options: ['sonar-pro', 'sonar-reasoning', 'sonar'],
      default: 'sonar-pro',
    },
    {
      name: 'query',
      label: 'Search Query',
      type: 'textarea',
      placeholder: '{{input.question}}',
      required: true,
    },
    {
      name: 'search_domain_filter',
      label: 'Domain Filter',
      type: 'text',
      placeholder: 'site:example.com',
      helpText: 'Limit search to specific domains',
    },
    {
      name: 'return_citations',
      label: 'Include Citations',
      type: 'boolean',
      default: true,
    },
  ],
};








