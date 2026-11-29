import { ComponentConfig } from '../types';

export const AirtableConfig: ComponentConfig = {
  type: 'airtable',
  category: 'integrations',
  name: 'Airtable',
  description: 'Database operations',
  icon: '📋',
  fields: [
    {
      name: 'base_id',
      label: 'Base ID',
      type: 'text',
      placeholder: 'appXXXXXXXXXXXXXX',
      required: true,
    },
    {
      name: 'table_name',
      label: 'Table Name',
      type: 'text',
      placeholder: 'Contacts',
      required: true,
    },
    {
      name: 'action',
      label: 'Action',
      type: 'select',
      options: ['Create Record', 'Update Record', 'Find Records', 'Delete Record', 'Get Record'],
      default: 'Create Record',
    },
    {
      name: 'record_id',
      label: 'Record ID',
      type: 'text',
      placeholder: 'recXXXXXXXXXXXXXX',
      helpText: 'For Update/Delete/Get operations',
    },
    {
      name: 'fields',
      label: 'Fields (JSON)',
      type: 'json',
      default: '{\n  "Name": "{{input.name}}",\n  "Email": "{{input.email}}"\n}',
    },
    {
      name: 'filter_formula',
      label: 'Filter Formula',
      type: 'text',
      placeholder: "{Email} = '{{input.email}}'",
      helpText: 'Airtable formula for Find Records',
    },
  ],
};








