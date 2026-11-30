import { ComponentConfig } from '../types';

export const VectorFieldMapperConfig: ComponentConfig = {
  type: 'vector-field-mapper',
  category: 'ai_transformation',
  name: 'Field Mapper',
  description: 'Map input fields (id, text, file, page, metadata) to exact target database column names',
  icon: '🔀',
  tabs: [{ id: 'basic', label: 'Field Mapping' }],
  fields: [
    {
      name: 'id_source_field',
      label: 'Source ID Field',
      type: 'text',
      default: 'id',
      placeholder: 'id',
      tab: 'basic',
    },
    {
      name: 'text_target_field',
      label: 'Target Text / Content Column',
      type: 'text',
      default: 'content',
      placeholder: 'content',
      tab: 'basic',
    },
    {
      name: 'metadata_target_field',
      label: 'Target Metadata Column (Optional)',
      type: 'text',
      default: '',
      placeholder: 'metadata (leave blank if table has no metadata column)',
      tab: 'basic',
    },
    {
      name: 'field_mappings',
      label: 'Custom Field Mappings (input -> target)',
      type: 'textarea',
      default: '',
      placeholder: 'file -> source_file\npage -> page_number',
      tab: 'basic',
    },
  ],
};
