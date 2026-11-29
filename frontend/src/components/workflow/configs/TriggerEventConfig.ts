import { ComponentConfig } from '../types';

export const TriggerEventConfig: ComponentConfig = {
  type: 'trigger-event',
  category: 'trigger',
  name: 'Event Trigger',
  description: 'Platform events (Gmail, Slack, 2000+ apps)',
  icon: '📨',
  fields: [
    {
      name: 'platform',
      label: 'Platform',
      type: 'select',
      options: [
        'Gmail (New Email)',
        'Slack (New Message)',
        'Google Calendar (New Event)',
        'GitHub (New Issue/PR)',
        'Shopify (New Order)',
        'Stripe (Payment Event)',
        'HubSpot (New Contact)',
        'Notion (Page Updated)',
      ],
      required: true,
    },
    {
      name: 'event_filter',
      label: 'Event Filter',
      type: 'text',
      placeholder: "subject contains 'urgent'",
      helpText: 'Optional filter expression to match specific events',
    },
    {
      name: 'polling_interval',
      label: 'Polling Interval',
      type: 'select',
      options: ['1 minute', '5 minutes', '15 minutes', '1 hour'],
      default: '5 minutes',
      helpText: 'How often to check for new events (if not real-time)',
    },
  ],
};








