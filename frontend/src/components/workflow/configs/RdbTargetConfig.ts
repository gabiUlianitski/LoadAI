import { ComponentConfig } from '../types';

export const RdbTargetConfig: ComponentConfig = {
  type: 'rdb-target',
  category: 'vector',
  name: 'Relational DB Target',
  description: 'Insert upstream rows into a PostgreSQL / relational DB table',
  icon: '💾',
  tabs: [{ id: 'basic', label: 'Target' }],
  fields: [
    { name: 'connector_id', label: 'Relational DB Connector', type: 'connector', connectorCategories: ['rdb'], required: true, tab: 'basic' },
    { name: 'table_name', label: 'Target Table Name', type: 'text', required: true, default: '', tab: 'basic' },
  ],
};
