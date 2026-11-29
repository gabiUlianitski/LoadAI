import { ComponentConfig } from '../types';

export const DelayConfig: ComponentConfig = {
  type: 'delay',
  category: 'standard',
  name: 'Delay/Wait',
  description: 'Pause execution',
  icon: '⏱️',
  fields: [
    {
      name: 'duration',
      label: 'Duration',
      type: 'select',
      options: [
        '5 seconds',
        '30 seconds',
        '1 minute',
        '5 minutes',
        '15 minutes',
        '1 hour',
        'Custom',
      ],
      default: '5 seconds',
    },
    {
      name: 'custom_seconds',
      label: 'Custom Duration (seconds)',
      type: 'number',
      default: 60,
      helpText: "Only used if 'Custom' is selected above",
    },
    {
      name: 'max_wait',
      label: 'Maximum Wait (seconds)',
      type: 'number',
      default: 300,
      helpText: 'Safety limit for maximum wait time',
    },
  ],
};








