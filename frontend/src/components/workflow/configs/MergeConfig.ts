import { ComponentConfig } from '../types';

export const MergeConfig: ComponentConfig = {
  type: 'merge',
  category: 'standard',
  name: 'Merge Data',
  description: 'Combine multiple inputs',
  icon: 'M',
  fields: [
    { name: 'strategy', label: 'Merge Strategy', type: 'select', options: ['Shallow Merge', 'Deep Merge', 'Array Concat', 'Object Assign', 'Custom Key'], default: 'Shallow Merge', required: true },
    { name: 'join_type', label: 'Join Condition', type: 'select', options: ['Inner Join', 'Left Join', 'Full Outer Join'], default: 'Inner Join', showWhen: { field: 'strategy', value: 'Custom Key' } },
    { name: 'source1', label: 'Source 1', type: 'upstream-source', placeholder: '{{step1.output}}', required: true },
    { name: 'source2', label: 'Source 2', type: 'upstream-source', placeholder: '{{step2.output}}', required: true },
    { name: 'conflict_resolution', label: 'On Conflict', type: 'select', options: ['Keep First', 'Keep Last', 'Keep Both', 'Merge Arrays'], default: 'Keep Last', showWhen: { field: 'strategy', values: ['Shallow Merge', 'Deep Merge', 'Object Assign'] } },
  ],
};
