import { ComponentConfig } from '../types';
export const FileTargetConfig: ComponentConfig = {
  type: 'file-target', category: 'vector', name: 'File / Storage Target', icon: '\u{1F4E4}',
  description: 'Write upstream records to JSON, JSONL, or CSV files using Flow Variables or field splitting',
  tabs: [{ id: 'basic', label: 'Target' }],
  fields: [
    { name: 'node_name', label: 'Node Name (Display Label)', type: 'text', placeholder: 'e.g. Customer Profile Source', tab: 'basic' },
    { name: 'connector_id', label: 'File / Storage Connector', type: 'connector', connectorCategories: ['file', 'storage'], required: true, tab: 'basic' },
    { name: 'filename', label: 'Output Filename', type: 'text', default: 'output.jsonl', placeholder: 'Select a variable below or enter filename', tab: 'basic' },
    { name: 'split_by', label: 'Split Into Separate Files By Input Field', type: 'text', default: '', tab: 'basic' },
    { name: 'write_mode', label: 'Write Mode', type: 'select', options: ['overwrite', 'append'], default: 'overwrite', tab: 'basic' },
  ],
};