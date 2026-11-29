import { ComponentConfig } from '../types';

export const ReusableConfig: ComponentConfig = {
  type: 'reusable',
  category: 'custom',
  name: 'Reusable Workflow',
  description: 'Call other workflows',
  icon: '📦',
  fields: [
    {
      name: 'workflow_id',
      label: 'Workflow to Call',
      type: 'select',
      options: ['person_finder', 'website_monitor', 'lead_enrichment'],
      helpText: 'Select a deployed workflow to call',
    },
    {
      name: 'workflow_name',
      label: 'Or Enter Workflow Name',
      type: 'text',
      placeholder: 'my_custom_workflow',
      helpText: 'Type workflow name if not in list',
    },
    {
      name: 'input_mapping',
      label: 'Input Mapping (JSON)',
      type: 'json',
      default: '{\n  "full_name": "{{step1.output.name}}",\n  "company": "{{step1.output.company}}"\n}',
    },
    {
      name: 'execution_mode',
      label: 'Execution Mode',
      type: 'select',
      options: ['Synchronous (wait for result)', 'Asynchronous (background)'],
      default: 'Synchronous (wait for result)',
    },
    {
      name: 'timeout',
      label: 'Timeout (seconds)',
      type: 'number',
      default: 60,
      helpText: 'For synchronous execution',
    },
  ],
};








