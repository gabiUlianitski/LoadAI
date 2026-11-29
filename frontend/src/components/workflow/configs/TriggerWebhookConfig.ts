import { ComponentConfig } from '../types';

export const TriggerWebhookConfig: ComponentConfig = {
  type: 'trigger-webhook',
  category: 'trigger',
  name: 'Webhook Trigger',
  description: 'HTTP webhook endpoint',
  icon: '🔗',
  fields: [
    {
      name: 'payload_schema',
      label: 'Payload Schema (JSON)',
      type: 'json',
      default: '{\n  "order_id": "string",\n  "amount": "number"\n}',
      helpText: 'Define expected webhook payload structure',
    },
    {
      name: 'auth_type',
      label: 'Authentication',
      type: 'select',
      options: ['None', 'API Key (Header)', 'HMAC Signature', 'Bearer Token'],
      default: 'None',
    },
    {
      name: 'auth_header',
      label: 'Auth Header Name',
      type: 'text',
      placeholder: 'X-API-Key',
      helpText: 'Header name for API key authentication',
    },
    {
      name: 'auth_secret',
      label: 'Auth Secret/Key',
      type: 'password',
      placeholder: 'Your secret key',
    },
    {
      name: 'allowed_methods',
      label: 'Allowed HTTP Methods',
      type: 'select',
      options: ['POST only', 'POST and GET', 'All methods'],
      default: 'POST only',
    },
  ],
};








