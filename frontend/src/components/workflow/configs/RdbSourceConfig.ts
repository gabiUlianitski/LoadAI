import { ComponentConfig } from '../types';

export const RdbSourceConfig: ComponentConfig = {
  type: 'rdb-source',
  category: 'vector',
  name: 'Relational DB Source',
  description: 'Query rows from a PostgreSQL or relational DB connector',
  icon: '🗄️',
  tabs: [{ id: 'basic', label: 'Source' }],
  fields: [
    { name: 'connector_id', label: 'Relational DB Connector', type: 'connector', connectorCategories: ['rdb'], required: true, tab: 'basic' },
    { name: 'table_or_query', label: 'Table Name or SELECT Query', type: 'text', default: '', tab: 'basic' },
    { name: 'max_records', label: 'Max Rows (0 = all)', type: 'number', default: 0, tab: 'basic' },
  ],
};
