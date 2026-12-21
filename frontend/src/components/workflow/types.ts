/**
 * Workflow Component Types
 */
import type { ConnectorCategory } from '../../lib/connectors';

export type { ConnectorCategory };
/**
 * `model` = dropdown of the embedding model registry (/api/models).
 * `linked-connector` = display-only: the connector of the Vector Source / Target node wired to this node.
 */
export type FieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'boolean'
  | 'password'
  | 'json'
  | 'code'
  | 'connector'
  | 'model'
  | 'linked-connector'
  | 'folder'
  | 'column' | 'upstream-source';

/** `input` = the Vector Source upstream of the node, `output` = the Vector Target downstream of it */
export type LinkedNodeSide = 'input' | 'output';
export type ComponentCategory = 'trigger' | 'standard' | 'ai' | 'ai_transformation' | 'scraping' | 'integrations' | 'custom' | 'vector';

export interface ConfigField {
  readOnly?: boolean;
  name: string;
  label: string;
  type: FieldType;
  placeholder?: string;
  default?: any;
  required?: boolean;
  options?: string[];
  /** For `connector` fields: which saved connectors (GET /api/connectors?category=...) to offer */
  connectorCategories?: ConnectorCategory[];
  connectorProviders?: string[];
  /** For `linked-connector` fields: which wired node's connector to show */
  linkedNode?: LinkedNodeSide;
  /** For `model` fields: only offer models of the vector size of this node's own connector (`self`) or a wired node's */
  modelDimensionsFrom?: 'self' | LinkedNodeSide;
  /** For `model` fields: empty = use the embedding model set on the wired node */
  inheritModelFrom?: LinkedNodeSide;
  /** For `model` fields: empty = the backend auto-detects the model */
  autoDetectModel?: boolean;
  /** For `model` fields: do not offer the model chosen in this other field of the same node */
  excludeModelOfField?: string;
  helpText?: string;
  tab?: string;
  showWhen?: { field: string; equals?: any; value?: any; values?: any[] };
  sourceConnectorField?: string;
  allowEmpty?: boolean;
}

export interface ConfigTab {
  id: string;
  label: string;
}

export interface ComponentConfig {
  type: string;
  category: ComponentCategory;
  name: string;
  description: string;
  icon: string;
  tabs?: ConfigTab[];
  fields: ConfigField[];
  outputFields?: { name: string; type: string; description?: string }[];
}








