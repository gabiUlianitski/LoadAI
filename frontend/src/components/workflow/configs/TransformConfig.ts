import { ComponentConfig } from '../types';

export const TransformConfig: ComponentConfig = {
  type: 'data-transform',
  category: 'standard',
  name: 'Transform Data',
  description: 'Process & transform data with visual blocks or code',
  icon: '🔄',
  fields: [
    // These are legacy fields - the new dialog uses tabs with more options
    {
      name: 'operation',
      label: 'Operation',
      type: 'select',
      options: ['Filter', 'Map', 'Reduce', 'Extract Fields', 'Sort', 'Group By', 'Flatten'],
      default: 'Filter',
      required: true,
    },
  ],
  // Extended config stored in node.config:
  // input_source: 'message' | 'file' | 'db'
  // input_format: 'delimited' | 'json'
  // input_delimiter: string (for delimited)
  // input_sample: string
  // parsed_fields: { name: string, type: string }[]
  // transformation_mode: 'blocks' | 'code'
  // transformation_blocks: Block[]
  // transformation_code: string
  // output_format: 'delimited' | 'json'
  // output_delimiter: string
  // output_mappings: { source: string, target: string }[]
  // output_fields: { name: string, type: string }[]
};






