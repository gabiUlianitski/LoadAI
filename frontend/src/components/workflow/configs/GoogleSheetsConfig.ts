import { ComponentConfig } from '../types';

export const GoogleSheetsConfig: ComponentConfig = {
  type: 'google-sheets',
  category: 'integrations',
  name: 'Google Sheets',
  description: 'Spreadsheet operations',
  icon: '📊',
  fields: [
    {
      name: 'operation',
      label: 'Operation',
      type: 'select',
      options: ['Read Rows', 'Append Row', 'Update Row', 'Create Sheet', 'Delete Row'],
      default: 'Append Row',
    },
    {
      name: 'spreadsheet_id',
      label: 'Spreadsheet ID',
      type: 'text',
      placeholder: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      required: true,
      helpText: 'From the URL: docs.google.com/spreadsheets/d/[THIS_ID]',
    },
    {
      name: 'sheet_name',
      label: 'Sheet Name',
      type: 'text',
      default: 'Sheet1',
    },
    {
      name: 'range',
      label: 'Range',
      type: 'text',
      default: 'A:Z',
      helpText: 'e.g., A1:D10 or A:Z for whole columns',
    },
    {
      name: 'values',
      label: 'Values (JSON Array)',
      type: 'json',
      placeholder: '["{{input.name}}", "{{input.email}}", "{{input.phone}}"]',
      helpText: 'For Append/Update operations',
    },
    {
      name: 'row_index',
      label: 'Row Index',
      type: 'number',
      default: 1,
      helpText: 'For Update/Delete operations (1-indexed)',
    },
  ],
};








