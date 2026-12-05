import { ComponentConfig } from '../types';

export const LoopEndConfig: ComponentConfig = {
  type: 'loop_end',
  category: 'standard',
  name: 'Loop End',
  description: 'Advance loop counter/item, check exit criteria, and aggregate iteration outputs',
  icon: '\uD83D\uDD1A',
  tabs: [
    { id: 'basic', label: 'Basic' },
    { id: 'advanced', label: 'Advanced' },
  ],
  fields: [
    {
      name: 'paired_loop_id',
      label: 'Paired Loop Start Node',
      type: 'select',
      options: [],
      default: '',
      required: true,
      helpText: 'Automatically detects the connected Loop Start node, or select from all Loop Start nodes in this workflow',
    },
    {
      name: 'next_cursor_source',
      label: 'Next Cursor Expression (Pagination)',
      type: 'text',
      placeholder: '{{step2.output.next_cursor}}',
      default: '',
      helpText: 'For Pagination loops: reference to the next page/cursor returned inside the loop body',
    },
    {
      name: 'aggregation_mode',
      label: 'Output Aggregation Mode',
      type: 'select',
      options: ['Collect All as Array', 'Flatten Arrays', 'Keep Last Only', 'Discard / None'],
      default: 'Collect All as Array',
      helpText: 'How outputs from all iterations are combined when the loop finishes',
    },
    {
      name: 'break_condition',
      label: 'Early Break Condition',
      type: 'text',
      placeholder: 'Leave empty to run all iterations',
      default: '',
      helpText: 'Stop the loop immediately when this condition evaluates to true',
    },
    {
      name: 'on_error',
      label: 'Error Handling',
      type: 'select',
      options: ['Stop Loop on Error', 'Skip Failed Iteration & Continue'],
      default: 'Stop Loop on Error',
    },
  ],
};
