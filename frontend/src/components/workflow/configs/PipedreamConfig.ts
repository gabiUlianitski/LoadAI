import { ComponentConfig } from '../types';

export const PipedreamConfig: ComponentConfig = {
  type: 'pipedream',
  category: 'integrations',
  name: 'Pipedream',
  description: '2000+ app integrations',
  icon: '⚡',
  fields: [
    {
      name: 'app',
      label: 'App',
      type: 'text',
      placeholder: 'gmail',
      default: 'gmail',
      required: true,
      helpText: 'App slug (e.g., gmail, slack, hubspot)',
    },
    {
      name: 'action',
      label: 'Action',
      type: 'text',
      placeholder: 'send-email',
      default: 'send-email',
      required: true,
      helpText: 'Action slug for the app',
    },
    {
      name: 'properties',
      label: 'Properties (JSON)',
      type: 'json',
      default: '{\n  "to": "{{input.email}}",\n  "subject": "Hello",\n  "body": "{{step1.output}}"\n}',
      helpText: 'Action-specific properties',
    },
    {
      name: 'auth_account',
      label: 'Connected Account',
      type: 'select',
      options: ['Default', 'Account 1', 'Account 2'],
      default: 'Default',
      helpText: 'Which connected account to use',
    },
  ],
};








