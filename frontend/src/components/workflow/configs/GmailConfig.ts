import { ComponentConfig } from '../types';

export const GmailConfig: ComponentConfig = {
  type: 'gmail',
  category: 'integrations',
  name: 'Gmail',
  description: 'Send emails',
  icon: '📧',
  fields: [
    {
      name: 'action',
      label: 'Action',
      type: 'select',
      options: ['Send Email', 'Create Draft', 'Search Emails', 'Get Email'],
      default: 'Send Email',
    },
    {
      name: 'to',
      label: 'To',
      type: 'text',
      placeholder: 'user@example.com',
      helpText: 'Comma-separated for multiple recipients',
    },
    {
      name: 'cc',
      label: 'CC',
      type: 'text',
      placeholder: 'cc@example.com',
    },
    {
      name: 'subject',
      label: 'Subject',
      type: 'text',
      placeholder: 'Workflow Result: {{step1.title}}',
    },
    {
      name: 'body',
      label: 'Body',
      type: 'textarea',
      placeholder: '{{step1.output.summary}}',
    },
    {
      name: 'body_type',
      label: 'Body Type',
      type: 'select',
      options: ['Plain Text', 'HTML'],
      default: 'Plain Text',
    },
    {
      name: 'search_query',
      label: 'Search Query',
      type: 'text',
      placeholder: 'from:user@example.com is:unread',
      helpText: 'For Search Emails action',
    },
  ],
};








