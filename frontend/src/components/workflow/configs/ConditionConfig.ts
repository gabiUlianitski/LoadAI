import { ComponentConfig } from '../types';

export const ConditionConfig: ComponentConfig = {
  type: 'condition',
  category: 'standard',
  name: 'Conditional Branch',
  description: 'If/else logic flow',
  icon: '🔀',
  fields: [
    {
      name: 'condition',
      label: 'Condition',
      type: 'text',
      placeholder: "{{step1.output.status}} == 'success'",
      required: true,
      helpText: 'Expression to evaluate (use {{step.field}} syntax)',
    },
    {
      name: 'operator',
      label: 'Operator',
      type: 'select',
      options: [
        '== (equals)',
        '!= (not equals)',
        '> (greater than)',
        '< (less than)',
        '>= (greater or equal)',
        '<= (less or equal)',
        'in (contains)',
        "not in (doesn't contain)",
        'is empty',
        'is not empty',
      ],
      default: '== (equals)',
    },
    {
      name: 'compare_value',
      label: 'Compare Value',
      type: 'text',
      placeholder: 'success',
      helpText: 'Value to compare against',
    },
    {
      name: 'case_sensitive',
      label: 'Case Sensitive',
      type: 'boolean',
      default: true,
    },
  ],
};








