/**
 * Application configuration (single place for API URL and UI direction)
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '');

export const UI_DIRECTION: 'ltr' | 'rtl' = import.meta.env.VITE_UI_DIR === 'rtl' ? 'rtl' : 'ltr';

export const config = {
  apiBaseUrl: API_BASE_URL,
  endpoints: {
    flows: `${API_BASE_URL}/state-flows`,
    templates: `${API_BASE_URL}/state-templates`,
    customApis: `${API_BASE_URL}/custom-apis`,
    workflowComponents: `${API_BASE_URL}/workflow-components`,
  },
};

export default config;
