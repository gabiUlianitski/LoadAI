import { ComponentConfig } from '../types';

export const TriggerManualConfig: ComponentConfig = {
  type: 'trigger-manual',
  category: 'trigger',
  name: 'Manual Trigger',
  description: 'Run workflow on demand',
  icon: '▶️',
  fields: [
    {
      name: 'workflow_name',
      label: 'Workflow Name',
      type: 'text',
      placeholder: 'My Workflow',
      required: true,
    },
    {
      name: 'description',
      label: 'Description',
      type: 'textarea',
      placeholder: 'Describe what this workflow does...',
    },
    {
      name: 'input_schema',
      label: 'Input Schema (JSON)',
      type: 'json',
      placeholder: '{"param1": "string", "param2": "number"}',
      helpText: 'Define expected input parameters',
    },
  ],
};








