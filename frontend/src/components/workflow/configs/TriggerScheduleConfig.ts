import { ComponentConfig } from '../types';

export const TriggerScheduleConfig: ComponentConfig = {
  type: 'trigger-schedule',
  category: 'trigger',
  name: 'Schedule Trigger',
  description: 'Run on schedule (cron/rate)',
  icon: '⏰',
  fields: [
    {
      name: 'schedule',
      label: 'Schedule Expression',
      type: 'select',
      options: [
        'rate(1 hour)',
        'rate(1 day)',
        'cron(0 9 * * ? *)',
        'cron(0 18 ? * MON-FRI *)',
        'custom',
      ],
      default: 'rate(1 hour)',
      required: true,
      helpText: 'Choose schedule or write custom cron expression',
    },
    {
      name: 'custom_cron',
      label: 'Custom Cron Expression',
      type: 'text',
      placeholder: '0 */2 * * *',
      helpText: "Only used if 'custom' is selected above",
    },
    {
      name: 'timezone',
      label: 'Timezone',
      type: 'select',
      options: ['UTC', 'America/New_York', 'Europe/London', 'Asia/Jerusalem', 'Asia/Tokyo'],
      default: 'UTC',
    },
    {
      name: 'enabled',
      label: 'Enable Schedule',
      type: 'boolean',
      default: true,
    },
  ],
};








