import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { API_BASE_URL } from '../config';
import { getAuthStorage, installApiInterceptor, setAuthStorage } from '../lib/apiClient';

export interface OrgItem { id: string; name: string; slug: string; role: string; }
export interface ProjectItem { id: string; org_id: string; name: string; slug: string; }
export interface UserProfile { id: string; email: string; full_name: string; }

interface AuthContextValue {
  loading: boolean;
  deploymentMode: 'self_hosted' | 'saas';
  authenticated: boolean;
  user: UserProfile | null;
  orgs: OrgItem[];
  projects: ProjectItem[];
  activeOrgId: string;
  activeProjectId: string;
  setActiveOrg: (orgId: string) => Promise<void>;
  setActiveProject: (projectId: string) => void;
  createProject: (name: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string, orgName: string, projectName?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [deploymentMode, setDeploymentMode] = useState<'self_hosted' | 'saas'>('self_hosted');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [orgs, setOrgs] = useState<OrgItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeOrgId, setActiveOrgId] = useState(() => getAuthStorage().orgId);
  const [activeProjectId, setActiveProjectId] = useState(() => getAuthStorage().projectId);

  const logout = useCallback(() => {
    setAuthStorage({ token: '', orgId: '', projectId: '' });
    setUser(null);
    setOrgs([]);
    setProjects([]);
    setActiveOrgId('');
    setActiveProjectId('');
  }, []);

  const loadProjects = useCallback(async (orgId: string, preferredProjectId?: string) => {
    if (!orgId) return;
    const res = await fetch(`${API_BASE_URL}/orgs/${orgId}/projects`, { headers: { 'X-Org-Id': orgId } });
    if (!res.ok) return;
    const data = await res.json();
    const list: ProjectItem[] = data.projects || [];
    setProjects(list);
    const chosen = list.find(p => p.id === (preferredProjectId || getAuthStorage().projectId)) || list[0];
    if (chosen) {
      setActiveProjectId(chosen.id);
      setAuthStorage({ projectId: chosen.id });
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/me`);
      if (!res.ok) {
        setDeploymentMode('saas');
        setUser(null);
        return;
      }
      const data = await res.json();
      setDeploymentMode(data.deployment_mode === 'saas' ? 'saas' : 'self_hosted');
      setUser(data.user || null);
      const orgList: OrgItem[] = data.orgs || [];
      setOrgs(orgList);
      const saved = getAuthStorage();
      const chosenOrg = orgList.find(o => o.id === saved.orgId) || orgList[0];
      if (chosenOrg) {
        setActiveOrgId(chosenOrg.id);
        setAuthStorage({ orgId: chosenOrg.id });
        await loadProjects(chosenOrg.id, saved.projectId);
      }
    } finally {
      setLoading(false);
    }
  }, [loadProjects]);

  useEffect(() => {
    installApiInterceptor(() => setUser(null));
    refreshSession();
  }, [refreshSession]);

  const setActiveOrg = async (orgId: string) => {
    setActiveOrgId(orgId);
    setAuthStorage({ orgId, projectId: '' });
    await loadProjects(orgId);
  };

  const setActiveProject = (projectId: string) => {
    setActiveProjectId(projectId);
    setAuthStorage({ projectId });
  };

  const createProject = async (name: string) => {
    if (!activeOrgId || !name.trim()) return;
    const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim() }),
    });
    if (!res.ok) throw new Error((await res.json()).detail || 'Failed to create project');
    const created = await res.json();
    await loadProjects(activeOrgId, created.id);
  };

  const login = async (email: string, password: string) => {
    const res = await fetch(`${API_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Login failed');
    setAuthStorage({ token: data.access_token });
    await refreshSession();
  };

  const register = async (email: string, password: string, fullName: string, orgName: string, projectName?: string) => {
    const res = await fetch(`${API_BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, full_name: fullName, org_name: orgName, project_name: projectName || 'Default Project' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Registration failed');
    setAuthStorage({ token: data.access_token });
    await refreshSession();
  };

  return (
    <AuthContext.Provider value={{
      loading, deploymentMode, authenticated: deploymentMode === 'self_hosted' || Boolean(user),
      user, orgs, projects, activeOrgId, activeProjectId,
      setActiveOrg, setActiveProject, createProject, login, register, logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}


