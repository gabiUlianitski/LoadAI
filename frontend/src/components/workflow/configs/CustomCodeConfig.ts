import { ComponentConfig } from '../types';

export const CustomCodeConfig: ComponentConfig = {
  type: 'custom-code',
  category: 'custom',
  name: 'Custom Code',
  description: 'Python/JavaScript',
  icon: '💻',
  fields: [
    {
      name: 'language',
      label: 'Language',
      type: 'select',
      options: ['Python', 'JavaScript'],
      default: 'Python',
    },
    {
      name: 'code',
      label: 'Code',
      type: 'code',
      default: '# Your Python code here\nresult = input_data * 2\nreturn {"output": result}',
      helpText: "Access inputs via 'input_data' variable",
    },
    {
      name: 'dependencies',
      label: 'Dependencies',
      type: 'text',
      placeholder: 'requests==2.31.0, pandas==2.0.0',
      helpText: 'Comma-separated list of pip packages',
    },
    {
      name: 'timeout',
      label: 'Timeout (seconds)',
      type: 'number',
      default: 30,
    },
  ],
};








