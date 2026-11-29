import { ComponentConfig } from '../types';

export const StateStoreConfig: ComponentConfig = {
  type: 'state-store',
  category: 'custom',
  name: 'State Storage',
  description: 'Redis/cache storage',
  icon: '💾',
  fields: [
    {
      name: 'operation',
      label: 'Operation',
      type: 'select',
      options: ['GET', 'SET', 'DELETE', 'EXISTS', 'INCREMENT', 'EXPIRE'],
      default: 'GET',
    },
    {
      name: 'key',
      label: 'Key',
      type: 'text',
      placeholder: 'workflow:{{workflow.id}}:data',
      required: true,
    },
    {
      name: 'value',
      label: 'Value (for SET)',
      type: 'textarea',
      placeholder: '{{step1.output}}',
    },
    {
      name: 'ttl',
      label: 'TTL (seconds)',
      type: 'number',
      default: 3600,
      helpText: 'Time to live (0 = never expire)',
    },
    {
      name: 'increment_by',
      label: 'Increment By',
      type: 'number',
      default: 1,
      helpText: 'For INCREMENT operation',
    },
  ],
};








