-- LoadAI: example API registry entries pointing at this backend's own endpoints,
-- so the "API Request" nodes and the API Builder page have something to use out of the box.
-- Idempotent (api_key is UNIQUE).

INSERT INTO flw_api_registry (api_key, file_path, endpoint, method, name, description, api_group, category, params, requires_auth)
VALUES
 ('health_check',   'main.py',                        '/health',                        'GET', 'Health check',       'Backend + database liveness',            'system', 'system', '[]'::jsonb, FALSE),
 ('flows_list',     'routes/flows.py',                '/state-flows',                   'GET', 'List flows',         'All saved flows',                        'flows',  'flows',  '[]'::jsonb, FALSE),
 ('flows_get',      'routes/flows.py',                '/state-flows/{flow_id}',         'GET', 'Get flow',           'A single flow by id',                    'flows',  'flows',  '[{"name":"flow_id","type":"integer","in":"path","required":true}]'::jsonb, FALSE),
 ('components_list','routes/workflow_components.py',  '/workflow-components/list',      'GET', 'List components',    'All registered workflow components',     'components', 'components', '[]'::jsonb, FALSE)
ON CONFLICT (api_key) DO NOTHING;
