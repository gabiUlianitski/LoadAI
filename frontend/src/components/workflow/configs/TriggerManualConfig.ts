import { ComponentConfig } from '../types';

export const TriggerManualConfig: ComponentConfig = {
  type: 'trigger-manual',
  category: 'trigger',
  name: 'Start',
  description: 'Start workflow manually or on a schedule',
  icon: '▶️',
  tabs: [
    { id: 'basic', label: 'General' },
    { id: 'schedule', label: 'Schedule' },
  ],
  fields: [
    { name: 'workflow_name', label: 'Workflow Name', type: 'text', placeholder: 'My Workflow', required: true, tab: 'basic' },
    { name: 'description', label: 'Description', type: 'textarea', placeholder: 'Describe what this workflow does...', tab: 'basic' },
    { name: 'input_schema', label: 'Input Schema (JSON)', type: 'json', placeholder: '{"param1": "string", "param2": "number"}', helpText: 'Define expected input parameters', tab: 'basic' },
  ],
};
