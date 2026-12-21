import { ComponentConfig } from '../types';

export const GmailConfig: ComponentConfig = {
  type: 'gmail-source',
  category: 'vector',
  name: 'Gmail Source',
  description: 'Read and search emails from a connected Gmail account',
  icon: '??',
  fields: [
    {
      name: 'connector_id',
      label: 'Gmail Connector',
      type: 'connector',
      required: true,
      connectorCategories: ['integrations'],
      connectorProviders: ['gmail'],
    },
    {
      name: 'search_query',
      label: 'Gmail Search Query (optional)',
      type: 'text',
      placeholder: 'is:unread from:alerts@company.com',
    },
    {
      name: 'label',
      label: 'Folder / Label',
      type: 'select',
      options: ['INBOX', 'SENT', 'STARRED', 'IMPORTANT', 'ALL'],
      default: 'INBOX',
    },
    {
      name: 'max_results',
      label: 'Max Emails',
      type: 'number',
      default: 20,
    },
    {
      name: 'mark_as_read',
      label: 'Mark Fetched Emails as Read',
      type: 'boolean',
      default: false,
    },
  ],
};
