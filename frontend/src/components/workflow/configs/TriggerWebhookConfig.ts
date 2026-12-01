import { ComponentConfig } from '../types';

export const TriggerWebhookConfig: ComponentConfig = {
  type: 'trigger-webhook',
  category: 'trigger',
  name: 'Webhook Trigger',
  description: 'HTTP webhook endpoint',
  icon: '\ud83d\udd17',
  fields: [
    {
      name: 'api_slug',
      label: 'API Endpoint Slug',
      type: 'text',
      placeholder: 'e.g. ingest-orders (auto-generated if empty)',
      helpText: 'Custom path suffix under /custom-apis/hooks/<slug>',
    },
    {
      name: 'webhook_url',
      label: 'Webhook Endpoint URL',
      type: 'text',
      placeholder: 'Click Create / Update API above to generate URL',
      helpText: 'Send HTTP requests to this URL to trigger the workflow',
    },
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
