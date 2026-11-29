import { ComponentConfig } from '../types';

export const ClaudeConfig: ComponentConfig = {
  type: 'llm-claude',
  category: 'ai',
  name: 'Claude',
  description: 'Anthropic reasoning AI',
  icon: '🧠',
  tabs: [
    { id: 'model', label: 'Model' },
    { id: 'prompts', label: 'Prompts' },
    { id: 'thinking', label: 'Extended Thinking' },
  ],
  fields: [
    // Model tab
    {
      name: 'model',
      label: 'Model',
      type: 'select',
      options: [
        'claude-opus-4.5',
        'claude-sonnet-4.5',
        'claude-haiku-4.5',
        'claude-3-opus',
        'claude-3-sonnet',
        'claude-3-haiku',
      ],
      default: 'claude-sonnet-4.5',
      tab: 'model',
    },
    {
      name: 'max_tokens',
      label: 'Max Tokens',
      type: 'number',
      default: 4096,
      tab: 'model',
    },
    // Prompts tab
    {
      name: 'system_prompt',
      label: 'System Prompt',
      type: 'textarea',
      default: 'You are an expert analyst...',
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
    // Thinking tab
    {
      name: 'enable_thinking',
      label: 'Enable Extended Thinking',
      type: 'boolean',
      default: false,
      helpText: 'Claude shows its reasoning process',
      tab: 'thinking',
    },
    {
      name: 'thinking_budget',
      label: 'Thinking Budget (tokens)',
      type: 'number',
      default: 10000,
      helpText: 'Min: 1000, Max: 32000',
      tab: 'thinking',
    },
  ],
};








