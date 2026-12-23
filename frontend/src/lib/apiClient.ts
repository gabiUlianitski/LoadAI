import { API_BASE_URL } from '../config';

const STORAGE_KEYS = {
  token: 'loadai_access_token',
  orgId: 'loadai_org_id',
  projectId: 'loadai_project_id',
};

export function getAuthStorage() {
  return {
    token: localStorage.getItem(STORAGE_KEYS.token) || '',
    orgId: localStorage.getItem(STORAGE_KEYS.orgId) || '',
    projectId: localStorage.getItem(STORAGE_KEYS.projectId) || '',
  };
}

export function setAuthStorage(next: { token?: string; orgId?: string; projectId?: string }) {
  if (next.token !== undefined) {
    if (next.token) localStorage.setItem(STORAGE_KEYS.token, next.token);
    else localStorage.removeItem(STORAGE_KEYS.token);
  }
  if (next.orgId !== undefined) {
    if (next.orgId) localStorage.setItem(STORAGE_KEYS.orgId, next.orgId);
    else localStorage.removeItem(STORAGE_KEYS.orgId);
  }
  if (next.projectId !== undefined) {
    if (next.projectId) localStorage.setItem(STORAGE_KEYS.projectId, next.projectId);
    else localStorage.removeItem(STORAGE_KEYS.projectId);
  }
}

let installed = false;

export function installApiInterceptor(onUnauthorized?: () => void) {
  if (installed) return;
  installed = true;
  const origFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const isLocalApi =
      url.startsWith(API_BASE_URL) ||
      url.startsWith(window.location.origin) ||
      url.startsWith('http://localhost:8000') ||
      url.startsWith('http://127.0.0.1:8000') ||
      url.startsWith('/');
    if (!isLocalApi) {
      return origFetch(input, init);
    }
    const { token, orgId, projectId } = getAuthStorage();
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
    if (orgId && !headers.has('X-Org-Id')) headers.set('X-Org-Id', orgId);
    if (projectId && !headers.has('X-Project-Id')) headers.set('X-Project-Id', projectId);

    const resp = await origFetch(input, { ...init, headers });
    if (resp.status === 401 && !url.includes('/auth/login') && !url.includes('/auth/register') && onUnauthorized) {
      onUnauthorized();
    }
    return resp;
  };
}

export async function apiFetch<T = any>(path: string, init?: RequestInit): Promise<T> {
  const url = path.startsWith('http') ? path : `${API_BASE_URL}/api${path.startsWith('/') ? path : `/${path}`}`;
  const resp = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!resp.ok) {
    let detail = `${resp.status} ${resp.statusText}`;
    try {
      const body = await resp.json();
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch {}
    throw new Error(detail);
  }
  return resp.json();
}
