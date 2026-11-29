import { ComponentConfig } from '../types';

export const MergeConfig: ComponentConfig = {
  type: 'merge',
  category: 'standard',
  name: 'Merge Data',
  description: 'Combine multiple inputs',
  icon: '🔗',
  fields: [
    {
      name: 'source1',
      label: 'Source 1',
      type: 'text',
      placeholder: '{{step1.output}}',
      required: true,
    },
    {
      name: 'source2',
      label: 'Source 2',
      type: 'text',
      placeholder: '{{step2.output}}',
      required: true,
    },
    {
      name: 'source3',
      label: 'Source 3 (Optional)',
      type: 'text',
      placeholder: '{{step3.output}}',
    },
    {
      name: 'strategy',
      label: 'Merge Strategy',
      type: 'select',
      options: ['Shallow Merge', 'Deep Merge', 'Array Concat', 'Object Assign', 'Custom Key'],
      default: 'Shallow Merge',
    },
    {
      name: 'merge_key',
      label: 'Merge Key',
      type: 'text',
      placeholder: 'id',
      helpText: 'Key to use for matching (for Custom Key strategy)',
    },
    {
      name: 'conflict_resolution',
      label: 'On Conflict',
      type: 'select',
      options: ['Keep First', 'Keep Last', 'Keep Both', 'Merge Arrays'],
      default: 'Keep Last',
    },
  ],
};








