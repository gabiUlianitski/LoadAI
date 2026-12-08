export interface ComponentValidationResult {
  valid: boolean;
  errors: string[];
}

export type ComponentValidatorFn = (config: Record<string, any>) => ComponentValidationResult;

const isBlank = (v: any): boolean => v === undefined || v === null || String(v).trim() === '';
const ok = (): ComponentValidationResult => ({ valid: true, errors: [] });
const result = (errors: string[]): ComponentValidationResult => ({ valid: errors.length === 0, errors });

export const COMPONENT_VALIDATORS: Record<string, ComponentValidatorFn> = {
  'trigger-manual': () => ok(),

  'file-source': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.node_name)) errors.push('Node Name is required');
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Connector is required');
    if (isBlank(cfg.source_file) && isBlank(cfg.filename) && isBlank(cfg.file_name) && isBlank(cfg.file_path)) {
      errors.push('File Name / Mask / Regex is required');
    }
    return result(errors);
  },

  'rdb-source': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.node_name)) errors.push('Node Name is required');
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Database Connector is required');
    if (isBlank(cfg.table_or_query) && isBlank(cfg.table_name) && isBlank(cfg.query)) {
      errors.push('Table Name or SQL Query is required');
    }
    return result(errors);
  },

  'data-transform': (cfg) => {
    const hasMaps = Array.isArray(cfg.output_mappings) && cfg.output_mappings.some((m: any) => !isBlank(m?.output || m?.target || m?.to || m?.field));
    const hasOutFields = Array.isArray(cfg.output_fields) && cfg.output_fields.length > 0;
    const hasBlocks = Array.isArray(cfg.transformation_blocks) && cfg.transformation_blocks.length > 0;
    const hasCode = !isBlank(cfg.transformation_code);
    if (!hasMaps && !hasOutFields && !hasBlocks && !hasCode) {
      return result(['At least one Output Field mapping or transformation rule is required']);
    }
    return ok();
  },

  'file-target': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.node_name)) errors.push('Node Name is required');
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Target Connector is required');
    const hasFile = !isBlank(cfg.filename) || !isBlank(cfg.output_filename) || !isBlank(cfg.target_file) || !isBlank(cfg.output_file) || !isBlank(cfg.file_name) || !isBlank(cfg.file_path) || !isBlank(cfg.output_file_path);
    const hasSplit = !isBlank(cfg.split_by) && String(cfg.split_by).trim() !== '__split__';
    if (!hasFile && !hasSplit) {
      errors.push('Output Filename or Split Field is required');
    }
    return result(errors);
  },

  'rdb-target': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Database Connector is required');
    if (isBlank(cfg.table_name) && isBlank(cfg.target_table)) errors.push('Target Table Name is required');
    return result(errors);
  },

  'vector-source': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Vector DB Connector is required');
    if (isBlank(cfg.collection) && isBlank(cfg.table_name)) errors.push('Collection / Table Name is required');
    return result(errors);
  },

  'vector-target': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.connector_id) && isBlank(cfg.connectorId)) errors.push('Vector DB Connector is required');
    if (isBlank(cfg.collection) && isBlank(cfg.table_name)) errors.push('Collection / Table Name is required');
    return result(errors);
  },

  'document-embedder': (cfg) => {
    if (isBlank(cfg.model_id) && isBlank(cfg.model) && isBlank(cfg.embedding_model)) {
      return result(['Embedding Model is required']);
    }
    return ok();
  },

  'api-request': (cfg) => {
    if (isBlank(cfg.url) && isBlank(cfg.endpoint) && isBlank(cfg.internal_api_key)) {
      return result(['API URL or Endpoint is required']);
    }
    return ok();
  },

  'condition-branch': (cfg) => {
    if (isBlank(cfg.condition) && (!Array.isArray(cfg.conditions) || cfg.conditions.length === 0)) {
      return result(['Condition expression is required']);
    }
    return ok();
  },

  'loop-foreach': (cfg) => {
    if (isBlank(cfg.collection) && isBlank(cfg.items) && isBlank(cfg.array_path) && isBlank(cfg.source_field)) {
      return result(['Collection / Array field to iterate over is required']);
    }
    return ok();
  },

  'set-variable': (cfg) => {
    if (isBlank(cfg.variable_name) && isBlank(cfg.name)) {
      return result(['Variable Name is required']);
    }
    return ok();
  },
};

export function runComponentValidation(componentType: string, config: Record<string, any>): ComponentValidationResult {
  const validator = COMPONENT_VALIDATORS[String(componentType || '').trim()];
  return validator ? validator(config || {}) : ok();
}

export function getComponentValidation(node: { type: string; config?: Record<string, any> }): ComponentValidationResult {
  return runComponentValidation(node.type, node.config || {});
}

export function isComponentValid(node: { type: string; config?: Record<string, any> }): boolean {
  return getComponentValidation(node).valid;
}
