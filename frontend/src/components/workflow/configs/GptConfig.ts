import { ComponentConfig } from '../types';

export const GptConfig: ComponentConfig = {
  type: 'llm-gpt',
  category: 'ai',
  name: 'GPT-4/5',
  description: 'OpenAI text generation',
  icon: '✨',
  tabs: [
    { id: 'model', label: 'Model' },
    { id: 'prompts', label: 'Prompts' },
    { id: 'advanced', label: 'Advanced' },
  ],
  fields: [
    // Model tab
    {
      name: 'model',
      label: 'Model',
      type: 'select',
      options: [
        'gpt-5',
        'gpt-5-mini',
        'gpt-5-nano',
        'gpt-4.1',
        'gpt-4.1-mini',
        'gpt-4o',
        'gpt-4o-mini',
        'gpt-4-turbo',
      ],
      default: 'gpt-4o',
      tab: 'model',
    },
    {
      name: 'reasoning_effort',
      label: 'Reasoning Effort',
      type: 'select',
      options: ['minimal', 'low', 'medium', 'high'],
      default: 'minimal',
      helpText: "⚠️ Use 'minimal' for max_tokens < 2048",
      tab: 'model',
    },
    {
      name: 'max_tokens',
      label: 'Max Tokens',
      type: 'number',
      default: 2048,
      tab: 'model',
    },
    // Prompts tab
    {
      name: 'system_prompt',
      label: 'System Prompt',
      type: 'textarea',
      default: 'You are a helpful AI assistant...',
      tab: 'prompts',
    },
    {
      name: 'user_prompt',
      label: 'User Prompt',
      type: 'textarea',
      placeholder: 'Analyze: {{input.data}}',
      required: true,
      tab: 'prompts',
    },
    // Advanced tab
    {
      name: 'temperature',
      label: 'Temperature',
      type: 'number',
      default: 0.7,
      helpText: '0 = deterministic, 2 = creative',
      tab: 'advanced',
    },
    {
      name: 'output_format',
      label: 'Output Format',
      type: 'select',
      options: ['Text', 'JSON (Structured)', 'Markdown'],
      default: 'Text',
      tab: 'advanced',
    },
    {
      name: 'fallback_model',
      label: 'Fallback Model',
      type: 'select',
      options: ['None', 'gpt-4o-mini', 'gpt-3.5-turbo'],
      default: 'None',
      tab: 'advanced',
    },
  ],
};








