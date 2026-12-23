import { ComponentConfig } from '../types';

export const TriggerEventConfig: ComponentConfig = {
  type: 'trigger-event',
  category: 'trigger',
  name: 'Event Trigger',
  description: 'Watch folders, database tables, or registered connectors for new events',
  icon: '\ud83d\udce8',
  fields: [
    {
      name: 'platform',
      label: 'Event Source',
      type: 'select',
      options: [
        'Local Folder (New File)',
        'Database Table (New / Updated Row)',
      ],
      default: 'Local Folder (New File)',
      required: true,
    },
    {
      name: 'connector_id',
      label: 'Connector',
      type: 'text',
      placeholder: 'Select or enter Connector ID',
      helpText: 'Registered connector for this event source',
    },
    {
      name: 'watch_target',
      label: 'Folder Path',
      type: 'text',
      placeholder: 'C:\\python\\LoadAI\\uploads',
      helpText: 'Target location to watch for new events',
      required: true,
    },
    {
      name: 'cursor_field',
      label: 'Watermark / Cursor Field',
      type: 'text',
      default: 'mtime',
      placeholder: 'mtime',
      helpText: 'Tracks last processed item so each event runs once',
    },
    {
      name: 'event_filter',
      label: 'File Pattern Filter',
      type: 'text',
      placeholder: '*.pdf',
      helpText: 'Optional filter to match specific events',
    },
    {
      name: 'polling_interval',
      label: 'Polling Interval',
      type: 'select',
      options: ['30 seconds', '1 minute', '5 minutes', '15 minutes', '1 hour'],
      default: '5 minutes',
      helpText: 'How often the background watcher checks for new events',
    },
    {
      name: 'is_enabled',
      label: 'Enable Background Event Watcher',
      type: 'boolean',
      default: true,
      helpText: 'Automatically poll for new events when this workflow is saved',
    },
  ],
};
