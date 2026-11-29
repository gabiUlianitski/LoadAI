import { ComponentConfig } from '../types';

export const GeminiConfig: ComponentConfig = {
  type: 'llm-gemini',
  category: 'ai',
  name: 'Gemini',
  description: 'Google multimodal AI',
  icon: '💎',
  fields: [
    {
      name: 'model',
      label: 'Model',
      type: 'select',
      options: [
        'gemini-2.5-pro',
        'gemini-2.5-flash',
        'gemini-2.0-flash-thinking',
        'gemini-1.5-pro',
        'gemini-1.5-flash',
      ],
      default: 'gemini-2.5-flash',
    },
    {
      name: 'prompt',
      label: 'Prompt',
      type: 'textarea',
      placeholder: 'Analyze: {{input.data}}',
      required: true,
    },
    {
      name: 'temperature',
      label: 'Temperature',
      type: 'number',
      default: 0.7,
    },
    {
      name: 'max_tokens',
      label: 'Max Output Tokens',
      type: 'number',
      default: 2048,
    },
    {
      name: 'enable_grounding',
      label: 'Enable Google Search Grounding',
      type: 'boolean',
      default: false,
      helpText: 'Use real-time search for answers',
    },
  ],
};








