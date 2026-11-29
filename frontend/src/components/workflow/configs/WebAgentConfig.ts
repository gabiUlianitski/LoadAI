import { ComponentConfig } from '../types';

export const WebAgentConfig: ComponentConfig = {
  type: 'web-agent',
  category: 'scraping',
  name: 'Web Agent',
  description: 'AI-powered web automation',
  icon: '🤖',
  fields: [
    {
      name: 'task',
      label: 'Task Description (Natural Language)',
      type: 'textarea',
      placeholder: 'Go to example.com, click login, enter credentials, submit form',
      required: true,
      helpText: 'Describe what to do in plain English',
    },
    {
      name: 'starting_url',
      label: 'Starting URL',
      type: 'text',
      placeholder: 'https://example.com',
    },
    {
      name: 'max_steps',
      label: 'Max Steps',
      type: 'number',
      default: 50,
    },
    {
      name: 'timeout_seconds',
      label: 'Timeout (seconds)',
      type: 'number',
      default: 300,
      helpText: '⚠️ Web agent tasks can take several minutes',
    },
    {
      name: 'run_in_background',
      label: 'Run in Background',
      type: 'boolean',
      default: true,
      helpText: '⚠️ CRITICAL: Always use for web agent tasks',
    },
  ],
};








