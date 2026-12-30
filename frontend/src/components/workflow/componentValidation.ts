export interface ComponentValidationResult {
  valid: boolean;
  errors: string[];
  warnings?: string[];
}

export type ComponentValidatorFn = (config: Record<string, any>, upstreamFields?: string[]) => ComponentValidationResult;

const ID_LIKE_RE = /^(id|uuid|key)$|_id$/i;
const isBlank = (v: any): boolean => v === undefined || v === null || String(v).trim() === '';
const ok = (): ComponentValidationResult => ({ valid: true, errors: [], warnings: [] });
const result = (errors: string[], warnings: string[] = []): ComponentValidationResult => ({
  valid: errors.length === 0,
  errors,
  warnings,
});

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
    if (!Boolean((cfg as Record<string, unknown> | undefined)?.incremental_id) && (!hasFile && !hasSplit)) {
      errors.push('Output Filename or Split Field is required');
    }
    return result(errors);
  },

  'rdb-target': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.node_name)) errors.push('Component Name is required');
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

  'document-embedder': (cfg, upstreamFields = []) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (isBlank(cfg.embedding_model_id) && isBlank(cfg.model_id) && isBlank(cfg.model) && isBlank(cfg.embedding_model)) {
      errors.push('Embedding Model is required');
    }
    const savedUpstream: string[] = Array.isArray(cfg._upstream_fields) ? cfg._upstream_fields : [];
    const upstream = upstreamFields.length > 0 ? upstreamFields : savedUpstream;
    const idCandidate = upstream.find((f) => ID_LIKE_RE.test(f));
    if (!cfg.incremental_id && isBlank(cfg.id_field) && idCandidate) {
      warnings.push(`No ID field selected (using SHA-256 hash); "${idCandidate}" is available for stable upserts`);
    }
    return result(errors, warnings);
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

  'loop': (cfg) => {
    const errors: string[] = [];
    if (isBlank(cfg.loop_name) && isBlank(cfg.node_name)) {
      errors.push('Loop Name is required');
    }
    if (cfg.loop_mode === 'While Condition' && isBlank(cfg.while_condition)) {
      errors.push('Continue While Expression is required');
    }
    return result(errors);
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

export function runComponentValidation(
  componentType: string,
  config: Record<string, any>,
  upstreamFields?: string[],
): ComponentValidationResult {
  const validator = COMPONENT_VALIDATORS[String(componentType || '').trim()];
  return validator ? validator(config || {}, upstreamFields) : ok();
}

export function getComponentValidation(
  node: { type: string; config?: Record<string, any> },
  upstreamFields?: string[],
  edgeMappings?: Array<{ sourceField: string; targetField: string }> | null,
): ComponentValidationResult {
  const base = runComponentValidation(node.type, node.config || {}, upstreamFields);
  const cfg = node.config || {};
  const isSourceOrTrigger = ['trigger-manual', 'file-source', 'rdb-source', 'vector-source', 'raw-source'].includes(String(node.type || ''));
  const hasUpstreamData = Array.isArray(upstreamFields) && upstreamFields.length > 0;
  const hasTargetFields = Array.isArray(cfg.output_fields) && cfg.output_fields.length > 0;
  if (!isSourceOrTrigger && hasUpstreamData && Array.isArray(edgeMappings) && edgeMappings.length === 0 && hasTargetFields) {
    return result(['No fields mapped on incoming connection', ...base.errors], base.warnings || []);
  }
  return base;
}

export function isComponentValid(node: { type: string; config?: Record<string, any> }): boolean {
  return getComponentValidation(node).valid;
}
