import { ComponentConfig } from '../types';

export const LoopConfig: ComponentConfig = {
  type: 'loop',
  category: 'standard',
  name: 'Loop/Iterate',
  description: 'Process array items',
  icon: '🔁',
  fields: [
    {
      name: 'array_source',
      label: 'Array Source',
      type: 'text',
      placeholder: '{{step1.output.items}}',
      required: true,
      helpText: 'Reference to the array to iterate',
    },
    {
      name: 'loop_variable',
      label: 'Loop Variable Name',
      type: 'text',
      default: 'item',
      helpText: 'Variable name to access current item',
    },
    {
      name: 'index_variable',
      label: 'Index Variable Name',
      type: 'text',
      default: 'index',
      helpText: 'Variable name for current index',
    },
    {
      name: 'execution_mode',
      label: 'Execution Mode',
      type: 'select',
      options: ['Sequential', 'Parallel', 'Concurrent (batch)'],
      default: 'Sequential',
    },
    {
      name: 'batch_size',
      label: 'Batch Size',
      type: 'number',
      default: 5,
      helpText: 'For concurrent mode - how many items to process at once',
    },
    {
      name: 'max_iterations',
      label: 'Max Iterations',
      type: 'number',
      default: 1000,
      helpText: 'Safety limit to prevent infinite loops',
    },
  ],
};








