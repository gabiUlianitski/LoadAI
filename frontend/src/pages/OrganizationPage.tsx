import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControlLabel, IconButton, MenuItem, Paper, Select, Stack, Switch, Tab,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField,
  Tooltip, Typography,
} from '@mui/material';
import {
  Add, AdminPanelSettings, Article, Build, Business, CheckCircle, ContentCopy, Delete, Dns, Edit, ErrorOutline, FolderSpecial, Group, Memory, PersonAdd, PlayArrow, Refresh, Save, Security, Stop,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';
import FolderPickerDialog from '../components/workflow/dialogs/FolderPickerDialog';
import { useAuth } from '../contexts/AuthContext';

interface RoleItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  permissions: string[];
  is_system: boolean;
  member_count: number;
}

interface MemberItem {
  member_id: string;
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  role: string;
  role_name: string;
  allowed_project_ids: string[] | null;
}

interface CatalogGroup {
  component: string;
  key: string;
  permissions: { id: string; label: string }[];
}

export default function OrganizationPage() {
  const { activeOrgId, orgs, projects, user, createProject } = useAuth();
  const activeOrg = orgs.find(o => o.id === activeOrgId) || orgs[0];
  const isAdmin = activeOrg?.role === 'admin';

  const [tab, setTab] = useState<'members' | 'roles' | 'projects' | 'daemons' | 'servers'>('members');
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogGroup[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [success, setSuccess] = useState('');

  // Add Member Dialog
  const [memberOpen, setMemberOpen] = useState(false);
  const [mEmail, setMEmail] = useState('');
  const [mName, setMName] = useState('');
  const [mPassword, setMPassword] = useState('');
  const [mRole, setMRole] = useState('developer');
  const [mProjects, setMProjects] = useState<string[]>([]);

  // Edit Member Dialog
  const [editingMember, setEditingMember] = useState<MemberItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editRole, setEditRole] = useState('developer');
  const [editProjects, setEditProjects] = useState<string[]>([]);
  const [editActive, setEditActive] = useState(true);

  const openEditMember = (m: MemberItem) => {
    setEditingMember(m);
    setEditName(m.full_name);
    setEditEmail(m.email);
    setEditPassword('');
    setEditRole(m.role);
    setEditProjects(m.allowed_project_ids ? [...m.allowed_project_ids] : []);
    setEditActive(m.is_active);
  };

  const handleSaveEditMember = async () => {
    if (!editingMember) return;
    await handleUpdateMember(editingMember.member_id, {
      full_name: editName,
      email: editEmail,
      password: editPassword.trim() || undefined,
      role: editRole,
      allowed_project_ids: editProjects,
      clear_project_restriction: editProjects.length === 0,
      is_active: editActive,
    });
    setEditingMember(null);
  };

  // Role Editor Dialog
  const [roleOpen, setRoleOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [rName, setRName] = useState('');
  const [rDesc, setRDesc] = useState('');
  const [rPerms, setRPerms] = useState<string[]>(['org:read', 'projects:read']);

  // New Project input
  const [newProjName, setNewProjName] = useState('');
  const [editingProject, setEditingProject] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [editProjName, setEditProjName] = useState('');
  const [editProjDesc, setEditProjDesc] = useState('');
  const [editProjEnv, setEditProjEnv] = useState('');
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

  // Styled Confirmation & Prompt Modals (replaces native browser confirm/prompt)
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<{ id: string; email: string } | null>(null);
  const [confirmDeleteRole, setConfirmDeleteRole] = useState<RoleItem | null>(null);
  const [renameOrgOpen, setRenameOrgOpen] = useState(false);
  const [renameOrgValue, setRenameOrgValue] = useState('');
  const [dupProjectTarget, setDupProjectTarget] = useState<{ id: string; name: string } | null>(null);
  const [dupProjectName, setDupProjectName] = useState('');
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<{ id: string; name: string } | null>(null);
  const [deletingProjId, setDeletingProjId] = useState<string | null>(null);

  const executeDeleteProject = async () => {
    if (!confirmDeleteProject) return;
    const target = confirmDeleteProject;
    setConfirmDeleteProject(null);
    setError('');
    setDeletingProjId(target.id);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${target.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to delete project');
      window.location.reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDeletingProjId(null);
    }
  };

  const openEditProject = (p: { id: string; name: string; slug: string }) => {
    setEditingProject(p);
    setEditProjName(p.name);
    setEditProjDesc('');
    setEditProjEnv('');
  };

  const handleSaveProject = async () => {
    if (!editingProject || !editProjName.trim()) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${editingProject.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editProjName.trim(),
          description: editProjDesc,
          environment: editProjEnv,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to update project');
      setEditingProject(null);
      window.location.reload();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const openDuplicateProject = (p: { id: string; name: string }) => {
    setDupProjectTarget(p);
    setDupProjectName(`${p.name} (Copy)`);
  };

  const executeDuplicateProject = async () => {
    if (!dupProjectTarget || !dupProjectName.trim()) return;
    const p = dupProjectTarget;
    const targetName = dupProjectName.trim();
    setDupProjectTarget(null);
    setError('');
    setDuplicatingId(p.id);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${p.id}/duplicate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: targetName }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to duplicate project');
      window.location.reload();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDuplicatingId(null);
    }
  };

  const executeRenameOrg = async () => {
    if (!activeOrg || !renameOrgValue.trim() || renameOrgValue.trim() === activeOrg.name) {
      setRenameOrgOpen(false);
      return;
    }
    const res = await fetch(`${API_BASE_URL}/orgs/${activeOrg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: renameOrgValue.trim() }),
    });
    if (res.ok) window.location.reload();
  };

  const loadAll = useCallback(async () => {
    if (!activeOrgId) { setLoading(false); return; }
    setError('');
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const [mRes, rRes, cRes] = await Promise.all([
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/members`, { signal: ctrl.signal }),
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/roles`, { signal: ctrl.signal }),
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/permission-catalog`, { signal: ctrl.signal }),
      ]);
      if (mRes.ok) setMembers((await mRes.json()).members || []);
      if (rRes.ok) setRoles((await rRes.json()).roles || []);
      if (cRes.ok) setCatalog((await cRes.json()).catalog || []);
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError(e.message || 'Failed to load organization details');
    } finally {
      window.clearTimeout(tid);
      setLoading(false);
    }
  }, [activeOrgId, activeOrg?.id]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const handleCreateMember = async () => {
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: mEmail,
          full_name: mName,
          password: mPassword,
          role: mRole,
          allowed_project_ids: mProjects.length > 0 ? mProjects : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to add user');
      setSuccess(`Added ${data.email} as ${data.role_name}`);
      setMemberOpen(false);
      setMEmail(''); setMName(''); setMPassword(''); setMProjects([]);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const handleUpdateMember = async (memberId: string, patch: Record<string, any>) => {
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/members/${memberId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to update member');
      setSuccess('Member updated');
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const executeRemoveMember = async () => {
    if (!confirmRemoveMember) return;
    const { id: memberId, email } = confirmRemoveMember;
    setConfirmRemoveMember(null);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/members/${memberId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to remove member');
      setSuccess(`Removed ${email}`);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const openRoleDialog = (role?: RoleItem) => {
    if (role) {
      setEditingRole(role);
      setRName(role.name);
      setRDesc(role.description);
      setRPerms([...role.permissions]);
    } else {
      setEditingRole(null);
      setRName('');
      setRDesc('');
      setRPerms(['org:read', 'projects:read', 'flows:read', 'connectors:read', 'models:read', 'debugger:query']);
    }
    setRoleOpen(true);
  };

  const handleSaveRole = async () => {
    setError('');
    try {
      const url = editingRole
        ? `${API_BASE_URL}/orgs/${activeOrgId}/roles/${editingRole.id}`
        : `${API_BASE_URL}/orgs/${activeOrgId}/roles`;
      const res = await fetch(url, {
        method: editingRole ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: rName, description: rDesc, permissions: rPerms }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to save role');
      setSuccess(`Role "${data.name}" saved`);
      setRoleOpen(false);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const executeDeleteRole = async () => {
    if (!confirmDeleteRole) return;
    const role = confirmDeleteRole;
    setConfirmDeleteRole(null);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/roles/${role.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to delete role');
      setSuccess(`Deleted role "${role.name}"`);
      await loadAll();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const togglePerm = (permId: string) => {
    setRPerms(prev => (prev.includes(permId) ? prev.filter(p => p !== permId) : [...prev, permId]));
  };
  const [daemonProjectId, setDaemonProjectId] = useState('');
  const [daemonLoading, setDaemonLoading] = useState(false);
  const [schedEnabled, setSchedEnabled] = useState(true);
  const [schedInterval, setSchedInterval] = useState(5);
  const [schedLastTick, setSchedLastTick] = useState(null as string | null);
  const [evEnabled, setEvEnabled] = useState(true);
  const [evInterval, setEvInterval] = useState(5);
  const [evLastTick, setEvLastTick] = useState(null as string | null);
  const [daemonLogs, setDaemonLogs] = useState({ scheduler: [] as any[], events: [] as any[] });
  const [runningDaemon, setRunningDaemon] = useState(null as string | null);
  const [serverInstances, setServerInstances] = useState<any[]>([]);
  const [currentWorkerId, setCurrentWorkerId] = useState('');
  const [srvLoading, setSrvLoading] = useState(false);
  const [srvDialogOpen, setSrvDialogOpen] = useState(false);
  const [srvProjectFilter, setSrvProjectFilter] = useState<string>('all');
  const [srvProjectId, setSrvProjectId] = useState<string>('');
  const [srvName, setSrvName] = useState('');
  const [srvRuntime, setSrvRuntime] = useState<'local' | 'docker'>('local');
  const [srvHost, setSrvHost] = useState('127.0.0.1');
  const [srvPort, setSrvPort] = useState(8001);
  const [srvGroup, setSrvGroup] = useState('default');
  const [srvMemMb, setSrvMemMb] = useState(2048);
  const [srvMaxJobs, setSrvMaxJobs] = useState(4);
  const [srvDockerImg, setSrvDockerImg] = useState('loadai-backend:latest');
  const [srvLogPath, setSrvLogPath] = useState('');
  const [srvLogMaxMb, setSrvLogMaxMb] = useState(10);
  const [logFolderPickerOpen, setLogFolderPickerOpen] = useState<'create' | 'edit' | null>(null);
  const [srvActionKey, setSrvActionKey] = useState<string | null>(null);
  const [srvRowMsg, setSrvRowMsg] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [inspectSrv, setInspectSrv] = useState<any | null>(null);
  const [inspectTab, setInspectTab] = useState<'config' | 'logs' | 'verify' | 'daemons'>('config');
  const [editSrvForm, setEditSrvForm] = useState<any>({});
  const [srvLogsText, setSrvLogsText] = useState('');
  const [srvResolvedLogPath, setSrvResolvedLogPath] = useState('');
  const [srvLogsLoading, setSrvLogsLoading] = useState(false);
  const [srvTelemetry, setSrvTelemetry] = useState<any | null>(null);
  const [cancellingJobId, setCancellingJobId] = useState<number | null>(null);
  const portCheckRef = useRef<HTMLSpanElement | null>(null);
  const srvLogsPreRef = useRef<HTMLPreElement | null>(null);
  useEffect(() => {
    if (inspectTab === 'logs' && srvLogsPreRef.current) {
      srvLogsPreRef.current.scrollTop = srvLogsPreRef.current.scrollHeight;
    }
  }, [inspectTab, srvLogsText, srvLogsLoading]);
  const handleCheckPort = async (hostVal: string, portVal: number) => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid) return;
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/check-port?host=${encodeURIComponent(hostVal || '127.0.0.1')}&port=${Number(portVal) || 8001}`);
      const d = await res.json();
      if (portCheckRef.current) {
        portCheckRef.current.textContent = d.message || (d.available ? 'Available' : 'In use');
        portCheckRef.current.style.color = d.available ? '#16a34a' : '#dc2626';
      }
    } catch (e: any) {
      if (portCheckRef.current) {
        portCheckRef.current.textContent = e.message || 'Check failed';
        portCheckRef.current.style.color = '#dc2626';
      }
    }
  };

  const loadSrvLogs = async (instId: number) => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid) return;
    setSrvLogsLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/${instId}/logs`);
      if (res.ok) {
        const d = await res.json();
        setSrvLogsText(d.content || '');
        setSrvResolvedLogPath(d.log_path || '');
      }
    } catch {} finally { setSrvLogsLoading(false); }
  };

  useEffect(() => {
    if (!srvDialogOpen) return;
    const t = window.setTimeout(() => { handleCheckPort(srvHost, srvPort); }, 350);
    return () => window.clearTimeout(t);
  }, [srvDialogOpen, srvHost, srvPort]);

  useEffect(() => {
    if (!inspectSrv?.id || editSrvForm.runtime_type === 'docker') return;
    const t = window.setTimeout(() => { handleCheckPort(editSrvForm.host || '127.0.0.1', Number(editSrvForm.port) || 8001); }, 350);
    return () => window.clearTimeout(t);
  }, [inspectSrv?.id, editSrvForm.host, editSrvForm.port, editSrvForm.runtime_type]);

  useEffect(() => {
    if (!inspectSrv) return;
    const updated = serverInstances.find((x) => x.id === inspectSrv.id);
    if (updated) setInspectSrv(updated);
  }, [serverInstances]);

  const openInspectServer = (s: any, initialTab: 'config' | 'logs' | 'verify' = 'config') => {
    setInspectSrv(s);
    setInspectTab(initialTab);
    if (s.project_id) setDaemonProjectId(s.project_id);
    setEditSrvForm({
      project_id: s.project_id || projects[0]?.id || '', name: s.name || '', runtime_type: s.runtime_type || 'local', host: s.host || '127.0.0.1',
      port: s.port || 8001, worker_group: s.worker_group || 'default',
      memory_limit_mb: s.memory_limit_mb || 2048, max_concurrent_jobs: s.max_concurrent_jobs || 4,
      docker_image: s.docker_image || 'loadai-backend:latest', log_file_path: s.log_file_path || '',
    });
    if (initialTab === 'logs') loadSrvLogs(s.id);
  };

  const handleSaveServerEdit = async () => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid || !inspectSrv) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/${inspectSrv.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editSrvForm),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || 'Failed to save server instance');
      setSrvRowMsg((prev) => ({ ...prev, [inspectSrv.id]: { ok: true, text: 'Configuration saved' } }));
      setInspectSrv(null);
      await loadServerInstances(false);
    } catch (e: any) { setError(e.message); }
  };

  const loadServerInstances = useCallback(async (silent = false) => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid) return;
    if (!silent) setSrvLoading(true);
    try {
      const q = srvProjectFilter && srvProjectFilter !== 'all' ? `?project_id=${encodeURIComponent(srvProjectFilter)}` : '';
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances${q}`);
      if (res.ok) {
        const d = await res.json();
        setServerInstances(Array.isArray(d.instances) ? d.instances : []);
        setCurrentWorkerId(d.current_worker_id || '');
      }
    } catch {} finally { if (!silent) setSrvLoading(false); }
  }, [activeOrgId, activeOrg?.id, srvProjectFilter]);

  useEffect(() => {
    loadServerInstances(false);
  }, [loadServerInstances]);

  useEffect(() => {
    if (tab !== 'servers' || inspectSrv || srvDialogOpen) return;
    const iv = window.setInterval(() => loadServerInstances(true), 4000);
    return () => window.clearInterval(iv);
  }, [tab, inspectSrv, srvDialogOpen, loadServerInstances]);

  const handleCreateServerInstance = async () => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid || !srvName.trim()) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_id: srvProjectId || projects[0]?.id || null, name: srvName.trim(), runtime_type: srvRuntime, host: srvHost.trim() || '127.0.0.1',
          port: Number(srvPort) || 8001, worker_group: srvGroup.trim() || 'default',
          memory_limit_mb: Number(srvMemMb) || 2048, max_concurrent_jobs: Number(srvMaxJobs) || 4,
          docker_image: srvDockerImg.trim() || 'loadai-backend:latest',
          log_file_path: srvLogPath.trim(),
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || 'Failed to create server instance');
      setSrvDialogOpen(false);
      setSrvName('');
      setSrvPort((p) => p + 1);
      setSuccess(`Created server instance "${d.name}"`);
      await loadServerInstances(false);
    } catch (e: any) { setError(e.message); }
  };

  const handleServerAction = async (instId: number, action: 'start' | 'stop' | 'delete' | 'provision') => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid) { setError('No active organization selected'); return; }
    setSrvActionKey(`${instId}:${action}`);
    setError('');
    setSuccess('');
    try {
      const tok = (() => { try { return localStorage.getItem('loadai_token') || localStorage.getItem('token') || ''; } catch { return ''; } })();
      const url = action === 'delete'
        ? `${API_BASE_URL}/orgs/${oid}/server-instances/${instId}`
        : `${API_BASE_URL}/orgs/${oid}/server-instances/${instId}/${action}`;
      const res = await fetch(url, {
        method: action === 'delete' ? 'DELETE' : 'POST',
        credentials: 'include',
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || `Failed to ${action} server`);
      const msg = d.message || `Server ${action === 'start' ? 'started' : action === 'stop' ? 'stopped' : action === 'provision' ? 'environment verified' : 'deleted'}`;
      if (action !== 'delete') setSrvRowMsg((prev) => ({ ...prev, [instId]: { ok: true, text: msg } }));
      await loadServerInstances(false);
    } catch (e: any) {
      setSrvRowMsg((prev) => ({ ...prev, [instId]: { ok: false, text: e.message } }));
    } finally { setSrvActionKey(null); }
  };

  useEffect(() => {
    if (!daemonProjectId && projects.length > 0) setDaemonProjectId(projects[0].id);
    if (!srvProjectId && projects.length > 0) setSrvProjectId(projects[0].id);
  }, [projects, daemonProjectId, srvProjectId]);

  const loadProjectDaemons = useCallback(async (pid: string, silent = false) => {
    if (!activeOrgId || !pid || !inspectSrv?.name) return;
    if (!silent) setDaemonLoading(true);
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${pid}/daemons?worker_id=${encodeURIComponent(inspectSrv.name)}`, { signal: ctrl.signal });
      if (res.ok) {
        const data = await res.json();
        const s = data.daemons?.scheduler || {};
        const e = data.daemons?.events || {};
        if (!silent) {
          setSchedEnabled(s.enabled !== false);
          setSchedInterval(Number(s.poll_seconds || 5));
          setEvEnabled(e.enabled !== false);
          setEvInterval(Number(e.poll_seconds || 5));
        }
        setSchedLastTick(s.last_tick_at || null);
        setEvLastTick(e.last_tick_at || null);
        setDaemonLogs(data.logs || { scheduler: [], events: [] });
      }
    } catch (err: any) {
      if (!silent && err?.name !== 'AbortError') setError(err.message || 'Failed to load daemon settings');
    } finally {
      window.clearTimeout(tid);
      setDaemonLoading(false);
    }
  }, [activeOrgId, inspectSrv?.name]);

  const loadSrvTelemetry = useCallback(async (instId: number) => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid) return;
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/${instId}/telemetry`);
      if (res.ok) setSrvTelemetry(await res.json());
    } catch {}
  }, [activeOrgId, activeOrg?.id]);

  const handleCancelInstanceJob = async (jobId: number) => {
    const oid = activeOrgId || activeOrg?.id;
    if (!oid || !inspectSrv) return;
    setCancellingJobId(jobId);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/${inspectSrv.id}/jobs/${jobId}/cancel`, { method: 'POST' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || 'Failed to cancel job');
      setSuccess(`Cancelled job #${jobId}`);
      await loadSrvTelemetry(inspectSrv.id);
    } catch (e: any) { setError(e.message); } finally { setCancellingJobId(null); }
  };

  useEffect(() => {
    if (!inspectSrv || inspectTab !== 'daemons') return;
    loadSrvTelemetry(inspectSrv.id);
    if (daemonProjectId) loadProjectDaemons(daemonProjectId, false);
    const timer = window.setInterval(() => {
      loadSrvTelemetry(inspectSrv.id);
      if (daemonProjectId) loadProjectDaemons(daemonProjectId, true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [inspectSrv, inspectTab, daemonProjectId, loadProjectDaemons, loadSrvTelemetry]);

  const handleSaveDaemon = async (daemonName: 'scheduler' | 'events', enabledVal: boolean, secVal: number) => {
    if (!activeOrgId || !daemonProjectId) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}?worker_id=${encodeURIComponent(inspectSrv?.name || '')}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: enabledVal, poll_seconds: Math.max(1, Number(secVal) || 5) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to save daemon config');
      setSuccess(`Saved ${daemonName === 'scheduler' ? 'Scheduler' : 'Event Watcher'} daemon settings`);
      await loadProjectDaemons(daemonProjectId);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRunDaemonNow = async (daemonName: 'scheduler' | 'events') => {
    if (!activeOrgId || !daemonProjectId) return;
    setRunningDaemon(daemonName);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}/run-now?worker_id=${encodeURIComponent(inspectSrv?.name || '')}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Daemon tick failed');
      setSuccess(`${daemonName === 'scheduler' ? 'Scheduler' : 'Event Watcher'}: ${data.details || 'Tick executed'}`);
      await loadProjectDaemons(daemonProjectId);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunningDaemon(null);
    }
  };

  const handleClearDaemonLogs = async (daemonName: 'scheduler' | 'events') => {
    if (!activeOrgId || !daemonProjectId) return;
    await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}/logs?worker_id=${encodeURIComponent(inspectSrv?.name || '')}`, { method: 'DELETE' });
    await loadProjectDaemons(daemonProjectId);
  };

  return (
    <Box sx={{ p: 3, maxWidth: 1200, mx: 'auto' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 1 }}>
        <Box>
          <Typography variant="h4" fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Business color="primary" /> Organization: {activeOrg?.name || 'Workspace'}
            {isAdmin && activeOrg && (
              <Tooltip title="Rename Organization">
                <IconButton
                  size="small"
                  onClick={() => {
                    setRenameOrgValue(activeOrg.name);
                    setRenameOrgOpen(true);
                  }}
                >
                  <Edit fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Manage team users, custom roles (QA, Developer, Analyst), and component-level access permissions
          </Typography>
        </Box>
        <Chip icon={<AdminPanelSettings />} label={`Your Role: ${(activeOrg?.role || 'viewer').toUpperCase()}`} color="primary" variant="outlined" />
      </Box>

      {loading && tab !== 'daemons' && members.length === 0 && <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={28} /></Box>}
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      <Paper sx={{ borderRadius: 2.5, overflow: 'hidden' }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}>
          <Tab value="members" icon={<Group fontSize="small" />} iconPosition="start" label={`Users & Members (${members.length})`} />
          <Tab value="roles" icon={<Security fontSize="small" />} iconPosition="start" label={`Roles & Component Permissions (${roles.length})`} />
          <Tab value="projects" icon={<FolderSpecial fontSize="small" />} iconPosition="start" label={`Projects (${projects.length})`} />
          <Tab value="servers" icon={<Dns fontSize="small" />} iconPosition="start" label={`Server Instances (${serverInstances.length})`} />
        </Tabs>

        {tab === 'members' && (
          <Box sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="subtitle1" fontWeight={600}>Organization Users</Typography>
              {isAdmin && (
                <Button variant="contained" startIcon={<PersonAdd />} onClick={() => setMemberOpen(true)} sx={{ bgcolor: '#6366f1' }}>
                  Create / Add User
                </Button>
              )}
            </Box>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>User</TableCell>
                    <TableCell>Email</TableCell>
                    <TableCell>Assigned Role</TableCell>
                    <TableCell>Project Access</TableCell>
                    <TableCell>Status</TableCell>
                    {isAdmin && <TableCell align="right">Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {members.map(m => (
                    <TableRow key={m.member_id}>
                      <TableCell sx={{ fontWeight: 600 }}>{m.full_name}</TableCell>
                      <TableCell>{m.email}</TableCell>
                      <TableCell>
                        {isAdmin ? (
                          <Select
                            size="small"
                            value={m.role}
                            onChange={e => handleUpdateMember(m.member_id, { role: e.target.value })}
                            sx={{ minWidth: 140 }}
                          >
                            {roles.map(r => (
                              <MenuItem key={r.slug} value={r.slug}>{r.name}</MenuItem>
                            ))}
                          </Select>
                        ) : (
                          <Chip label={m.role_name} size="small" />
                        )}
                      </TableCell>
                      <TableCell>
                        {!m.allowed_project_ids || m.allowed_project_ids.length === 0 ? (
                          <Chip label="All Projects" size="small" color="success" variant="outlined" />
                        ) : (
                          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                            {m.allowed_project_ids.map(pid => {
                              const p = projects.find(pr => pr.id === pid);
                              return <Chip key={pid} label={p?.name || pid.slice(0, 8)} size="small" variant="outlined" />;
                            })}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell>
                        <Switch
                          size="small"
                          checked={m.is_active}
                          disabled={!isAdmin || m.user_id === user?.id}
                          onChange={e => handleUpdateMember(m.member_id, { is_active: e.target.checked })}
                        />
                      </TableCell>
                      {isAdmin && (
                        <TableCell align="right">
                          <Tooltip title="Edit user details, role & project access">
                            <IconButton size="small" color="primary" onClick={() => openEditMember(m)} sx={{ mr: 0.5 }}>
                              <Edit fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Remove user from organization">
                            <span>
                              <IconButton size="small" color="error" disabled={m.user_id === user?.id} onClick={() => setConfirmRemoveMember({ id: m.member_id, email: m.email })}>
                                <Delete fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}

        {tab === 'roles' && (
          <Box sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={600}>Roles & Component Access Matrix</Typography>
                <Typography variant="caption" color="text.secondary">
                  Customize which components (Workflow Builder, Connectors, Models, API Registry, Files) each role can access
                </Typography>
              </Box>
              {isAdmin && (
                <Button variant="contained" startIcon={<Add />} onClick={() => openRoleDialog()} sx={{ bgcolor: '#6366f1' }}>
                  Create Custom Role
                </Button>
              )}
            </Box>
            <Stack spacing={1.5}>
              {roles.map(r => (
                <Paper key={r.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 2 }}>
                    <Box>
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                        <Typography variant="subtitle1" fontWeight={700}>{r.name}</Typography>
                        {r.is_system && <Chip label="Built-in" size="small" variant="outlined" />}
                        <Chip label={`${r.member_count} user(s)`} size="small" color="primary" variant="outlined" />
                        <Chip label={`${r.permissions.length} permissions`} size="small" />
                      </Stack>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{r.description}</Typography>
                      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                        {r.permissions.map(p => (
                          <Chip key={p} label={p} size="small" sx={{ fontSize: '0.72rem' }} />
                        ))}
                      </Stack>
                    </Box>
                    {isAdmin && (
                      <Stack direction="row" spacing={0.5}>
                        <Tooltip title="Edit role permissions">
                          <IconButton size="small" onClick={() => openRoleDialog(r)}><Edit fontSize="small" /></IconButton>
                        </Tooltip>
                        {!r.is_system && (
                          <Tooltip title="Delete custom role">
                            <IconButton size="small" color="error" onClick={() => setConfirmDeleteRole(r)}><Delete fontSize="small" /></IconButton>
                          </Tooltip>
                        )}
                      </Stack>
                    )}
                  </Box>
          
      </Paper>
              ))}
            </Stack>
          </Box>
        )}
        {tab === 'projects' && (
          <Box sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', gap: 1.5, mb: 2.5, maxWidth: 480 }}>
              <TextField
                size="small"
                fullWidth
                label="New Project Name"
                placeholder="e.g. Staging or Customer Support Bot"
                value={newProjName}
                onChange={e => setNewProjName(e.target.value)}
              />
              <Button
                variant="contained"
                disabled={!newProjName.trim()}
                onClick={async () => {
                  try {
                    await createProject(newProjName);
                    setNewProjName('');
                    setSuccess('Project created');
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              >
                Create
              </Button>
            </Box>
            <Stack spacing={1}>
              {projects.map(p => (
                <Paper key={p.id} variant="outlined" sx={{ p: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2 }}>
                  <Box>
                    <Typography fontWeight={600}>{p.name}</Typography>
                    <Typography variant="caption" color="text.secondary">Slug: {p.slug} • ID: {p.id}</Typography>
                  </Box>
                  {isAdmin && (
                    <Stack direction="row" spacing={0.5} alignItems="center">
                      <Tooltip title="Manage Daemons (Scheduler & Events)">
                        <IconButton size="small" color="info" onClick={() => { setDaemonProjectId(p.id); setTab('daemons'); }}>
                          <Memory fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Edit project">
                        <IconButton size="small" color="primary" onClick={() => openEditProject(p)}>
                          <Edit fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Duplicate project and all its components">
                        <span>
                          <IconButton
                            size="small"
                            color="secondary"
                            disabled={duplicatingId === p.id}
                            onClick={() => openDuplicateProject(p)}
                          >
                            <ContentCopy fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title={projects.length <= 1 ? 'At least one project is required' : 'Delete project'}>
                        <span>
                          <IconButton
                            size="small"
                            color="error"
                            disabled={projects.length <= 1 || deletingProjId === p.id}
                            onClick={() => setConfirmDeleteProject({ id: p.id, name: p.name })}
                          >
                            <Delete fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Stack>
                  )}
                </Paper>
              ))}
            </Stack>
          </Box>
        )}
        {tab === 'servers' && (
          <Box sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={700}>Worker Server Instances (Multi-Server & Docker Orchestration)</Typography>
                <Typography variant="caption" color="text.secondary">
                  Define, start, and stop LoadAI worker servers with custom ports, memory caps, and concurrency limits. Active controller: <strong>{currentWorkerId || 'Primary'}</strong>
                </Typography>
              </Box>
              <Stack direction="row" spacing={1} alignItems="center">
                <Select size="small" value={srvProjectFilter} onChange={(e) => setSrvProjectFilter(e.target.value)} sx={{ minWidth: 180 }}>
                  <MenuItem value="all">All Projects</MenuItem>
                  {projects.map((pr) => (<MenuItem key={pr.id} value={pr.id}>{pr.name}</MenuItem>))}
                </Select>
                <IconButton size="small" onClick={() => loadServerInstances(false)}><Refresh fontSize="small" /></IconButton>
                {isAdmin && (
                  <Button variant="contained" startIcon={<Add />} onClick={() => setSrvDialogOpen(true)} sx={{ bgcolor: '#6366f1' }}>
                    New Server Instance
                  </Button>
                )}
              </Stack>
            </Box>
            {srvLoading && serverInstances.length === 0 ? (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={24} /></Box>
            ) : (
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Instance Name</TableCell>
                      <TableCell>Project</TableCell>
                      <TableCell>Runtime & Location</TableCell>
                      <TableCell>Group</TableCell>
                      <TableCell>Memory Limit</TableCell>
                      <TableCell>Load (CPU / Jobs)</TableCell>
                      <TableCell>Status</TableCell>
                      {isAdmin && <TableCell align="right">Actions</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {serverInstances.length === 0 ? (
                      <TableRow><TableCell colSpan={8} align="center" sx={{ py: 3, color: 'text.secondary' }}>No custom worker server instances configured yet. Click "New Server Instance" to add one.</TableCell></TableRow>
                    ) : serverInstances.map((s) => (
                      <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => openInspectServer(s, 'config')}>
                        <TableCell>
                          <Typography fontWeight={700} color="primary.main">{s.name}</Typography>
                          {srvRowMsg[s.id] ? (
                            <Typography variant="caption" sx={{ display: 'block', color: srvRowMsg[s.id].ok ? 'success.main' : 'error.main', fontWeight: 600 }}>
                              {srvRowMsg[s.id].text}
                            </Typography>
                          ) : s.last_error ? (
                            <Typography variant="caption" color="error.main" sx={{ display: 'block' }}>{s.last_error.slice(0, 80)}</Typography>
                          ) : null}
                        </TableCell>
                        <TableCell><Chip label={s.project_name || projects.find((pr) => pr.id === s.project_id)?.name || 'Default Project'} size="small" color="primary" variant="outlined" /></TableCell>
                        <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                          <Chip label={(s.runtime_type || 'local').toUpperCase()} size="small" sx={{ mr: 0.75, height: 20, fontSize: 10.5 }} />
                          {s.runtime_type === 'docker' ? s.docker_image : `${s.host}:${s.port}`}
                          {s.pid ? ` (PID ${s.pid})` : s.container_id ? ` (${s.container_id.slice(0, 10)})` : ''}
                        </TableCell>
                        <TableCell><Chip label={s.worker_group || 'default'} size="small" variant="outlined" /></TableCell>
                        <TableCell>{s.memory_limit_mb} MB</TableCell>
                        <TableCell>{s.is_alive ? `CPU ${Math.round(s.cpu_percent || 0)}% ? Jobs ${s.active_jobs || 0}/${s.max_concurrent_jobs}` : `0/${s.max_concurrent_jobs} jobs`}</TableCell>
                        <TableCell>
                          <Stack direction="row" spacing={0.5} alignItems="center">
                            <Chip label={s.is_alive ? 'RUNNING' : 'STOPPED'} size="small" color={s.is_alive ? 'success' : 'default'} />
                            <Chip icon={s.env_verified ? <CheckCircle /> : <ErrorOutline />} label={s.env_verified ? 'Verified' : 'Unverified'} size="small" color={s.env_verified ? 'info' : 'warning'} variant="outlined" onClick={(e) => { e.stopPropagation(); openInspectServer(s, 'verify'); }} />
                          </Stack>
                        </TableCell>
                        {isAdmin && (
                          <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                            <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                              <Button size="small" variant="outlined" startIcon={<Article fontSize="small" />} onClick={() => openInspectServer(s, 'logs')}>Logs</Button>
                              <IconButton size="small" color="primary" title="Configure Instance" onClick={() => openInspectServer(s, 'config')}><Edit fontSize="small" /></IconButton>
                              {!s.is_alive ? (
                                <Button size="small" variant="contained" color="success" startIcon={<PlayArrow />} disabled={Boolean(srvActionKey?.startsWith(`${s.id}:`))} onClick={() => handleServerAction(s.id, 'start')}>Start</Button>
                              ) : (
                                <Button size="small" variant="outlined" color="warning" startIcon={<Stop />} disabled={Boolean(srvActionKey?.startsWith(`${s.id}:`))} onClick={() => handleServerAction(s.id, 'stop')}>Stop</Button>
                              )}
                              <IconButton size="small" color="error" disabled={Boolean(srvActionKey?.startsWith(`${s.id}:`))} onClick={() => handleServerAction(s.id, 'delete')}><Delete fontSize="small" /></IconButton>
                            </Stack>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Box>
        )}
      </Paper>

      {/* Create / Add User Dialog */}
      <Dialog open={memberOpen} onClose={() => setMemberOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create / Add Organization User</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <TextField label="Full Name" size="small" value={mName} onChange={e => setMName(e.target.value)} />
          <TextField label="Email Address" type="email" size="small" required value={mEmail} onChange={e => setMEmail(e.target.value)} />
          <TextField
            label="Initial Password (required for new users)"
            type="password"
            size="small"
            value={mPassword}
            onChange={e => setMPassword(e.target.value)}
            helperText="Leave blank only if this email already has a LoadAI account"
          />
          <Box>
            <Typography variant="caption" color="text.secondary">Role (determines component permissions)</Typography>
            <Select fullWidth size="small" value={mRole} onChange={e => setMRole(e.target.value)}>
              {roles.map(r => (
                <MenuItem key={r.slug} value={r.slug}>{r.name} — {r.description.slice(0, 60)}</MenuItem>
              ))}
            </Select>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">Restrict to Specific Projects (leave empty for All Projects)</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
              {projects.map(p => {
                const checked = mProjects.includes(p.id);
                return (
                  <Chip
                    key={p.id}
                    label={p.name}
                    color={checked ? 'primary' : 'default'}
                    variant={checked ? 'filled' : 'outlined'}
                    onClick={() => setMProjects(prev => (checked ? prev.filter(id => id !== p.id) : [...prev, p.id]))}
                  />
                );
              })}
            </Stack>
          </Box>


  
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMemberOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreateMember} disabled={!mEmail.trim()}>Save User</Button>
        </DialogActions>
      </Dialog>

      {/* Create / Edit Role Permission Matrix Dialog */}
      <Dialog open={roleOpen} onClose={() => setRoleOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>{editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Role (e.g. QA, Analyst, Data Engineer)'}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Role Name"
              placeholder="e.g. QA Engineer"
              size="small"
              fullWidth
              disabled={editingRole?.is_system}
              value={rName}
              onChange={e => setRName(e.target.value)}
            />
            <TextField
              label="Description"
              placeholder="What can this role do?"
              size="small"
              fullWidth
              value={rDesc}
              onChange={e => setRDesc(e.target.value)}
            />
          </Stack>
          <Divider />
          <Typography variant="subtitle2" fontWeight={700}>Component Permissions</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2 }}>
            {catalog.map(group => (
              <Paper key={group.key} variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
                <Typography variant="subtitle2" color="primary" fontWeight={600} sx={{ mb: 0.5 }}>{group.component}</Typography>
                {group.permissions.map(perm => (
                  <FormControlLabel
                    key={perm.id}
                    sx={{ display: 'block', m: 0 }}
                    control={
                      <Checkbox
                        size="small"
                        checked={rPerms.includes(perm.id)}
                        disabled={editingRole?.slug === 'admin'}
                        onChange={() => togglePerm(perm.id)}
                      />
                    }
                    label={<Typography variant="body2">{perm.label}</Typography>}
                  />
                ))}
              </Paper>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRoleOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveRole} disabled={!rName.trim()}>Save Role & Permissions</Button>
        </DialogActions>
      </Dialog>
      {/* Edit User Dialog */}
      <Dialog open={Boolean(editingMember)} onClose={() => setEditingMember(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit User: {editingMember?.full_name}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <TextField label="Full Name" size="small" value={editName} onChange={e => setEditName(e.target.value)} />
          <TextField label="Email Address" type="email" size="small" required value={editEmail} onChange={e => setEditEmail(e.target.value)} />
          <TextField
            label="Reset Password (optional)"
            type="password"
            size="small"
            value={editPassword}
            onChange={e => setEditPassword(e.target.value)}
            helperText="Leave blank to keep existing password (min 6 chars if changing)"
          />
          <Box>
            <Typography variant="caption" color="text.secondary">Role (determines component permissions)</Typography>
            <Select fullWidth size="small" value={editRole} onChange={e => setEditRole(e.target.value)}>
              {roles.map(r => (
                <MenuItem key={r.slug} value={r.slug}>{r.name} — {r.description.slice(0, 60)}</MenuItem>
              ))}
            </Select>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary">Project Access (leave empty for All Projects)</Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
              {projects.map(p => {
                const checked = editProjects.includes(p.id);
                return (
                  <Chip
                    key={p.id}
                    label={p.name}
                    color={checked ? 'primary' : 'default'}
                    variant={checked ? 'filled' : 'outlined'}
                    onClick={() => setEditProjects(prev => (checked ? prev.filter(id => id !== p.id) : [...prev, p.id]))}
                  />
                );
              })}
            </Stack>
          </Box>
          <FormControlLabel
            control={
              <Switch
                checked={editActive}
                disabled={editingMember?.user_id === user?.id}
                onChange={e => setEditActive(e.target.checked)}
              />
            }
            label="Account Active"
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingMember(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveEditMember} disabled={!editEmail.trim()}>Save Changes</Button>
        </DialogActions>
      </Dialog>
      {/* Edit Project Dialog */}
      <Dialog open={Boolean(editingProject)} onClose={() => setEditingProject(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Project: {editingProject?.name}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <TextField
            label="Project Name"
            size="small"
            required
            fullWidth
            value={editProjName}
            onChange={e => setEditProjName(e.target.value)}
          />
          <TextField
            label="Environment Tag (optional)"
            placeholder="e.g. Production, Staging, QA, Sandbox"
            size="small"
            fullWidth
            value={editProjEnv}
            onChange={e => setEditProjEnv(e.target.value)}
          />
          <TextField
            label="Project Description (optional)"
            placeholder="Describe what pipelines or datasets belong to this project"
            size="small"
            multiline
            rows={2}
            fullWidth
            value={editProjDesc}
            onChange={e => setEditProjDesc(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingProject(null)}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveProject} disabled={!editProjName.trim()}>Save Project</Button>
        </DialogActions>
      </Dialog>
      {/* Styled Remove User Confirmation Dialog */}
      <Dialog open={Boolean(confirmRemoveMember)} onClose={() => setConfirmRemoveMember(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Remove User from Organization</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to remove <strong>{confirmRemoveMember?.email}</strong> from <strong>{activeOrg?.name}</strong>? They will immediately lose access to all projects in this workspace.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmRemoveMember(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={executeRemoveMember}>Remove User</Button>
        </DialogActions>
      </Dialog>

      {/* Styled Delete Custom Role Confirmation Dialog */}
      <Dialog open={Boolean(confirmDeleteRole)} onClose={() => setConfirmDeleteRole(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Delete Custom Role</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to delete the custom role <strong>{confirmDeleteRole?.name}</strong>? This action cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDeleteRole(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={executeDeleteRole}>Delete Role</Button>
        </DialogActions>
      </Dialog>

      {/* Styled Rename Organization Dialog */}
      <Dialog open={renameOrgOpen} onClose={() => setRenameOrgOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Rename Organization</DialogTitle>
        <DialogContent sx={{ pt: '12px !important' }}>
          <TextField
            label="Organization Name"
            size="small"
            fullWidth
            autoFocus
            value={renameOrgValue}
            onChange={e => setRenameOrgValue(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRenameOrgOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={executeRenameOrg} disabled={!renameOrgValue.trim()} sx={{ bgcolor: '#6366f1' }}>
            Save Name
          </Button>
        </DialogActions>
      </Dialog>

      {/* Styled Duplicate Project Dialog */}
      <Dialog open={Boolean(dupProjectTarget)} onClose={() => setDupProjectTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Duplicate Project: {dupProjectTarget?.name}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <Typography variant="body2" color="text.secondary">
            Creates a new project with copies of all workflows, state flows, connectors, embedding models, templates, and custom APIs from <strong>{dupProjectTarget?.name}</strong>.
          </Typography>
          <TextField
            label="New Project Name"
            size="small"
            fullWidth
            autoFocus
            value={dupProjectName}
            onChange={e => setDupProjectName(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDupProjectTarget(null)}>Cancel</Button>
          <Button variant="contained" color="secondary" onClick={executeDuplicateProject} disabled={!dupProjectName.trim()}>
            Duplicate Project
          </Button>
        </DialogActions>
      </Dialog>
      {/* Styled Delete Project Confirmation Dialog */}
      <Dialog open={Boolean(confirmDeleteProject)} onClose={() => setConfirmDeleteProject(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Delete Project: {confirmDeleteProject?.name}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Are you sure you want to permanently delete <strong>{confirmDeleteProject?.name}</strong>? All workflows, state flows, connectors, embedding models, templates, and custom APIs inside this project will be permanently removed.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDeleteProject(null)}>Cancel</Button>
          <Button variant="contained" color="error" onClick={executeDeleteProject}>
            Delete Project
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={srvDialogOpen} onClose={() => setSrvDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle fontWeight={700}>Create Worker Server Instance</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          <Box>
            <Typography variant="caption" color="text.secondary">Assigned Project</Typography>
            <Select fullWidth size="small" value={srvProjectId || projects[0]?.id || ''} onChange={(e) => setSrvProjectId(e.target.value)}>
              {projects.map((pr) => (<MenuItem key={pr.id} value={pr.id}>{pr.name}</MenuItem>))}
            </Select>
          </Box>
          <TextField label="Server Instance Name (Worker ID)" placeholder="e.g. etl-worker-01" size="small" fullWidth value={srvName} onChange={(e) => setSrvName(e.target.value)} />
          <Stack direction="row" spacing={2}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="caption" color="text.secondary">Runtime Environment</Typography>
              <Select fullWidth size="small" value={srvRuntime} onChange={(e) => setSrvRuntime(e.target.value as 'local' | 'docker')}>
                <MenuItem value="local">Local Server Process</MenuItem>
                <MenuItem value="docker">Docker Container</MenuItem>
              </Select>
            </Box>
            <TextField label="Worker Group" placeholder="default / etl / gpu" size="small" sx={{ flex: 1 }} value={srvGroup} onChange={(e) => setSrvGroup(e.target.value)} />
          </Stack>
          {srvRuntime === 'local' ? (
            <Box>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <TextField label="Bind Host / Location" size="small" fullWidth value={srvHost} onChange={(e) => { setSrvHost(e.target.value); }} />
                <TextField label="Port" type="number" size="small" sx={{ width: 130 }} value={srvPort} onChange={(e) => { setSrvPort(Number(e.target.value) || 8001); }} />
              </Stack>
              <Typography component="span" ref={portCheckRef} variant="caption" noWrap sx={{ display: 'block', height: 22, lineHeight: '22px', mt: 0.5, fontWeight: 600 }}>
                {'\u00A0'}
              </Typography>
            </Box>
          ) : (
            <Stack direction="row" spacing={2}>
              <TextField label="Docker Image" size="small" fullWidth value={srvDockerImg} onChange={(e) => setSrvDockerImg(e.target.value)} />
              <TextField label="Host Port" type="number" size="small" sx={{ width: 140 }} value={srvPort} onChange={(e) => setSrvPort(Number(e.target.value) || 8001)} />
            </Stack>
          )}
          <Stack direction="row" spacing={2}>
            <TextField label="Memory Limit (MB)" type="number" size="small" fullWidth value={srvMemMb} onChange={(e) => setSrvMemMb(Number(e.target.value) || 2048)} />
            <TextField label="Max Concurrent Jobs" type="number" size="small" fullWidth value={srvMaxJobs} onChange={(e) => setSrvMaxJobs(Number(e.target.value) || 4)} />
          </Stack>
          <Stack direction="row" spacing={2}>
            <TextField label="Log File Location (optional)" placeholder="Default: logs/worker_<name>.log" size="small" fullWidth value={srvLogPath} onChange={(e) => setSrvLogPath(e.target.value)} />
            <TextField label="Max Log Size (MB)" type="number" size="small" sx={{ width: 170 }} inputProps={{ min: 1 }} value={srvLogMaxMb} onChange={(e) => setSrvLogMaxMb(Math.max(1, Number(e.target.value) || 10))} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setSrvDialogOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreateServerInstance} disabled={!srvName.trim()} sx={{ bgcolor: '#6366f1' }}>Create Server Instance</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(inspectSrv)} onClose={() => setInspectSrv(null)} maxWidth="md" fullWidth>
        <DialogTitle fontWeight={700} sx={{ pb: 1 }}>
          Server Instance: {inspectSrv?.name}
          <Tabs value={inspectTab} onChange={(_, v) => { setInspectTab(v); if (v === 'logs' && inspectSrv) loadSrvLogs(inspectSrv.id); }} sx={{ mt: 1, borderBottom: 1, borderColor: 'divider' }}>
            <Tab value="config" label="Configuration & Log Path" />
            <Tab value="logs" label="Worker Logs" />
            <Tab value="verify" label="Environment Verification" />
            <Tab value="daemons" label="Daemons" />
          </Tabs>
        </DialogTitle>
        <DialogContent sx={{ pt: '16px !important', height: 390, overflowY: 'auto' }}>
          {inspectTab === 'config' && (
            <Stack spacing={2}>
              <Stack direction="row" spacing={2}>
                <Select size="small" sx={{ minWidth: 200 }} value={editSrvForm.project_id || projects[0]?.id || ''} onChange={(e) => setEditSrvForm({ ...editSrvForm, project_id: e.target.value })}>
                  {projects.map((pr) => (<MenuItem key={pr.id} value={pr.id}>{pr.name}</MenuItem>))}
                </Select>
                <TextField label="Server Instance Name" size="small" fullWidth value={editSrvForm.name || ''} onChange={(e) => setEditSrvForm({ ...editSrvForm, name: e.target.value })} />
              </Stack>
              <Stack direction="row" spacing={2}>
                <Select size="small" fullWidth value={editSrvForm.runtime_type || 'local'} onChange={(e) => setEditSrvForm({ ...editSrvForm, runtime_type: e.target.value })}>
                  <MenuItem value="local">Local Server Process</MenuItem>
                  <MenuItem value="docker">Docker Container</MenuItem>
                </Select>
                <TextField label="Worker Group" size="small" fullWidth value={editSrvForm.worker_group || ''} onChange={(e) => setEditSrvForm({ ...editSrvForm, worker_group: e.target.value })} />
              </Stack>
              {editSrvForm.runtime_type === 'docker' ? (
                <TextField label="Docker Image" size="small" fullWidth value={editSrvForm.docker_image || ''} onChange={(e) => setEditSrvForm({ ...editSrvForm, docker_image: e.target.value })} />
              ) : (
                <Box>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <TextField label="Bind Host" size="small" fullWidth value={editSrvForm.host || ''} onChange={(e) => { setEditSrvForm({ ...editSrvForm, host: e.target.value }); }} />
                    <TextField label="Port" type="number" size="small" sx={{ width: 130 }} value={editSrvForm.port || 8001} onChange={(e) => { setEditSrvForm({ ...editSrvForm, port: Number(e.target.value) || 8001 }); }} />
                  </Stack>
                  <Typography component="span" ref={portCheckRef} variant="caption" noWrap sx={{ display: 'block', height: 22, lineHeight: '22px', mt: 0.5, fontWeight: 600 }}>
                    {'\u00A0'}
                  </Typography>
                </Box>
              )}
              <Stack direction="row" spacing={2}>
                <TextField label="Memory Limit (MB)" type="number" size="small" fullWidth value={editSrvForm.memory_limit_mb || 2048} onChange={(e) => setEditSrvForm({ ...editSrvForm, memory_limit_mb: Number(e.target.value) || 2048 })} />
                <TextField label="Max Concurrent Jobs" type="number" size="small" fullWidth value={editSrvForm.max_concurrent_jobs || 4} onChange={(e) => setEditSrvForm({ ...editSrvForm, max_concurrent_jobs: Number(e.target.value) || 4 })} />
              </Stack>
              <Stack direction="row" spacing={2} alignItems="flex-start">
                <Stack direction="row" spacing={1} sx={{ flex: 1 }}>
                  <TextField
                    label="Log File Location"
                    placeholder="Default: logs/worker_<name>.log"
                    helperText={`Active path: ${inspectSrv?.resolved_log_path || ''}`}
                    size="small"
                    fullWidth
                    value={editSrvForm.log_file_path || ''}
                    onChange={(e) => setEditSrvForm({ ...editSrvForm, log_file_path: e.target.value })}
                  />
                  <Button size="small" variant="outlined" onClick={() => setLogFolderPickerOpen('edit')} sx={{ height: 40, whiteSpace: 'nowrap' }}>
                    Browse
                  </Button>
                </Stack>
                <TextField
                  label="Max Size (MB)"
                  type="number"
                  helperText="Rotates when exceeded"
                  size="small"
                  sx={{ width: 170 }}
                  inputProps={{ min: 1 }}
                  value={editSrvForm.log_max_size_mb || 10}
                  onChange={(e) => setEditSrvForm({ ...editSrvForm, log_max_size_mb: Math.max(1, Number(e.target.value) || 10) })}
                />
              </Stack>
            </Stack>
          )}
          {inspectTab === 'logs' && (
            <Stack spacing={1.5}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Box>
                  <Typography variant="caption" sx={{ fontFamily: 'monospace', display: 'block' }}>{srvResolvedLogPath || inspectSrv?.resolved_log_path}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Rotation limit: <strong>{inspectSrv?.log_max_size_mb || 10} MB</strong> ? <Box component="span" onClick={() => setInspectTab('config')} sx={{ color: 'primary.main', cursor: 'pointer', textDecoration: 'underline' }}>Change location or size limit</Box>
                  </Typography>
                </Box>
                <Button size="small" startIcon={<Refresh />} onClick={() => inspectSrv && loadSrvLogs(inspectSrv.id)}>Refresh Logs</Button>
              </Stack>
              {srvLogsLoading ? <CircularProgress size={22} /> : (
                <Box component="pre" ref={srvLogsPreRef} sx={{ p: 1.5, bgcolor: '#0f172a', color: '#e2e8f0', borderRadius: 1.5, fontSize: 12, maxHeight: 320, overflow: 'auto', m: 0 }}>
                  {srvLogsText}
                </Box>
              )}
            </Stack>
          )}
          {inspectTab === 'verify' && (
            <Stack spacing={1.5}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                <Chip
                  icon={inspectSrv?.env_verified ? <CheckCircle /> : <ErrorOutline />}
                  label={inspectSrv?.env_verified ? `Verified at ${inspectSrv?.env_report?.verified_at || ''}` : 'Not Verified Yet'}
                  color={inspectSrv?.env_verified ? 'success' : 'warning'}
                />
                <Stack direction="row" spacing={1}>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={srvActionKey === `${inspectSrv?.id}:provision` ? <CircularProgress size={14} color="inherit" /> : <Build />}
                    disabled={Boolean(srvActionKey?.startsWith(`${inspectSrv?.id}:`))}
                    onClick={() => inspectSrv && handleServerAction(inspectSrv.id, 'provision')}
                    sx={{ bgcolor: '#6366f1' }}
                  >
                    {srvActionKey === `${inspectSrv?.id}:provision`
                      ? (inspectSrv?.runtime_type === 'docker' ? 'Building Image...' : 'Installing Env...')
                      : (inspectSrv?.runtime_type === 'docker' ? 'Build Image' : 'Install Env')}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<Refresh />}
                    disabled={Boolean(srvActionKey?.startsWith(`${inspectSrv?.id}:`))}
                    onClick={() => inspectSrv && handleServerAction(inspectSrv.id, 'provision')}
                  >
                    Run Verification Now
                  </Button>
                </Stack>
              </Stack>
              {inspectSrv?.env_report?.python_executable && (
                <Typography variant="caption" sx={{ fontFamily: 'monospace' }}>
                  Python {inspectSrv.env_report.python_version}: {inspectSrv.env_report.python_executable}
                </Typography>
              )}
              {inspectSrv?.env_report?.packages && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                  {Object.entries(inspectSrv.env_report.packages).map(([pkg, ver]) => (
                    <Chip key={pkg} size="small" label={`${pkg}: ${ver}`} color={ver === 'missing' ? 'error' : 'default'} variant="outlined" />
                  ))}
                </Box>
              )}
              <Box component="pre" sx={{ p: 1.5, bgcolor: '#0f172a', color: '#e2e8f0', borderRadius: 1.5, fontSize: 11.5, maxHeight: 220, overflow: 'auto', m: 0 }}>
                {inspectSrv?.env_report?.output || 'Click "Run Verification Now" or "Install Env" to verify packages & build environment.'}
              </Box>
            </Stack>
          )}
      {inspectTab === 'daemons' && (
          <Box sx={{ p: 0.5 }}>
            <Paper variant="outlined" sx={{ p: 2, mb: 2.5, borderRadius: 2, bgcolor: 'rgba(99,102,241,0.03)' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="subtitle1" fontWeight={700}>Worker Process & Active Workflows</Typography>
                  <Chip size="small" label={srvTelemetry?.process?.alive ? `ONLINE (PID ${srvTelemetry.process.pid ?? 'N/A'})` : 'OFFLINE'} color={srvTelemetry?.process?.alive ? 'success' : 'default'} />
                </Stack>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Chip size="small" variant="outlined" label={`Threads: ${srvTelemetry?.process?.threads ?? 0}`} />
                  <Chip size="small" variant="outlined" label={`CPU: ${srvTelemetry?.process?.cpu_percent ?? 0}%`} />
                  <Chip size="small" variant="outlined" label={`Memory: ${srvTelemetry?.process?.memory_rss_mb ?? 0} / ${srvTelemetry?.process?.memory_limit_mb ?? 2048} MB (${srvTelemetry?.process?.memory_percent ?? 0}%)`} />
                  <Chip size="small" variant="outlined" label={`Active Jobs: ${(srvTelemetry?.active_jobs || []).length} / ${srvTelemetry?.max_concurrent_jobs ?? 4}`} />
                </Stack>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1 }}>
                {isAdmin && (
                  <Button size="small" variant="outlined" color="warning" sx={{ fontSize: 11, py: 0.2 }}
                    onClick={async () => {
                      const oid = activeOrgId || activeOrg?.id;
                      if (!oid || !inspectSrv) return;
                      const res = await fetch(`${API_BASE_URL}/orgs/${oid}/server-instances/${inspectSrv.id}/purge-stuck`, { method: 'POST' });
                      if (res.ok) { const d = await res.json(); setSuccess(`Cleaned ${d.purged ?? 0} stuck job(s)`); await loadSrvTelemetry(inspectSrv.id); }
                    }}>
                    Clean Stuck Queue Jobs
                  </Button>
                )}
              </Box>
              <TableContainer sx={{ maxHeight: 220, border: '1px solid', borderColor: 'divider', borderRadius: 1.5, bgcolor: 'background.paper' }}>
                <Table size="small" stickyHeader>
                  <TableHead><TableRow><TableCell>Thread / Slot</TableCell><TableCell>State</TableCell><TableCell>Job #</TableCell><TableCell>Workflow</TableCell><TableCell>Execution Time</TableCell><TableCell align="right">Action</TableCell></TableRow></TableHead>
                  <TableBody>
                    {(srvTelemetry?.slots || Array.from({ length: srvTelemetry?.max_concurrent_jobs ?? 4 }, (_, i) => ({ slot: i + 1, state: 'idle', job: null }))).map((s: any) => {
                      const j = s.job;
                      const refTs = j?.started_at || j?.assigned_at || j?.created_at;
                      const elapsedSec = refTs ? Math.max(0, Math.floor((Date.now() - new Date(refTs).getTime()) / 1000)) : 0;
                      const execTimeLabel = !j ? '-' : elapsedSec < 60 ? `${elapsedSec}s` : elapsedSec < 3600 ? `${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s` : `${Math.floor(elapsedSec / 3600)}h ${Math.floor((elapsedSec % 3600) / 60)}m`;
                      return (
                        <TableRow key={s.slot}>
                          <TableCell sx={{ fontSize: 12, fontWeight: 600 }}>Slot #{s.slot}</TableCell>
                          <TableCell><Chip size="small" label={s.state === 'active' ? 'ACTIVE' : s.state === 'idle' ? 'IDLE / READY' : 'OFFLINE'} color={s.state === 'active' ? 'info' : s.state === 'idle' ? 'success' : 'default'} sx={{ height: 20, fontSize: 10.5 }} /></TableCell>
                          <TableCell sx={{ fontSize: 12 }}>{j ? `#${j.id}` : '-'}</TableCell>
                          <TableCell sx={{ fontSize: 12, fontWeight: j ? 600 : 400, color: j ? 'text.primary' : 'text.secondary' }}>{j ? `${j.flow_name} (#${j.flow_id})` : 'Waiting for next workflow...'}</TableCell>
                          <TableCell sx={{ fontSize: 12, fontFamily: 'monospace', color: j ? 'info.main' : 'text.secondary', fontWeight: j ? 600 : 400 }}>{execTimeLabel}</TableCell>
                          <TableCell align="right">{j && isAdmin ? <Button size="small" color="error" disabled={cancellingJobId === j.id} onClick={() => handleCancelInstanceJob(j.id)} sx={{ fontSize: 11, py: 0 }}>Abort</Button> : '-'}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={700}>Project Background Daemons Maintenance</Typography>
                <Typography variant="caption" color="text.secondary">Configure heartbeat interval, toggle On/Off, and inspect execution logs for Scheduler and Event Watcher daemons per project</Typography>
              </Box>
              <Stack direction="row" spacing={1} alignItems="center">
                <Select size="small" value={daemonProjectId} onChange={e => setDaemonProjectId(e.target.value)} sx={{ minWidth: 220 }}>
                  {projects.map(p => (<MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>))}
                </Select>
                <Tooltip title="Refresh status & logs"><IconButton size="small" onClick={() => loadProjectDaemons(daemonProjectId)}><Refresh fontSize="small" /></IconButton></Tooltip>
              </Stack>
            </Box>
            {daemonLoading ? (<Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={24} /></Box>) : (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2.5 }}>
                {[
                  { key: 'scheduler' as const, title: 'Scheduler Daemon', sub: 'Checks flw_scheduled_tasks and launches due cron / scheduled workflows', enabled: schedEnabled, setEnabled: setSchedEnabled, interval: schedInterval, setInterval: setSchedInterval, lastTick: schedLastTick, logs: daemonLogs.scheduler || [] },
                  { key: 'events' as const, title: 'Event Watcher Daemon', sub: 'Polls flw_event_triggers (local folders & DB tables) and triggers workflows on new events', enabled: evEnabled, setEnabled: setEvEnabled, interval: evInterval, setInterval: setEvInterval, lastTick: evLastTick, logs: daemonLogs.events || [] },
                ].map(d => (
                  <Paper key={d.key} variant="outlined" sx={{ p: 2.25, borderRadius: 2, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                      <Box>
                        <Stack direction="row" spacing={1} alignItems="center">
                          <Typography variant="subtitle1" fontWeight={700}>{d.title}</Typography>
                          <Chip label={d.enabled ? 'RUNNING' : 'STOPPED'} size="small" color={d.enabled ? 'success' : 'default'} />
                        </Stack>
                        <Typography variant="caption" color="text.secondary">{d.sub}</Typography>
                      </Box>
                      <Switch checked={d.enabled} disabled={!isAdmin} onChange={e => { const next = e.target.checked; d.setEnabled(next); handleSaveDaemon(d.key, next, d.interval); }} />
                    </Box>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <TextField label="Heartbeat Interval (sec)" type="number" size="small" disabled={!isAdmin} value={d.interval} onChange={e => d.setInterval(Math.max(1, Number(e.target.value) || 5))} sx={{ width: 170 }} />
                      {isAdmin && (
                        <>
                          <Button size="small" variant="contained" startIcon={<Save />} onClick={() => handleSaveDaemon(d.key, d.enabled, d.interval)} sx={{ bgcolor: '#6366f1' }}>Save</Button>
                          <Button size="small" variant="outlined" startIcon={<PlayArrow />} disabled={runningDaemon === d.key} onClick={() => handleRunDaemonNow(d.key)}>{runningDaemon === d.key ? 'Running...' : 'Run Tick'}</Button>
                        </>
                      )}
                    </Stack>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography variant="caption" color="text.secondary">Last heartbeat: <strong>{d.lastTick ? new Date(d.lastTick).toLocaleString() : 'Never'}</strong></Typography>
                      {isAdmin && d.logs.length > 0 && (<Button size="small" color="inherit" onClick={() => handleClearDaemonLogs(d.key)} sx={{ fontSize: 11, textTransform: 'none' }}>Clear Logs</Button>)}
                    </Box>
                    <TableContainer sx={{ maxHeight: 240, border: '1px solid', borderColor: 'divider', borderRadius: 1.5 }}>
                      <Table size="small" stickyHeader>
                        <TableHead><TableRow><TableCell>Time</TableCell><TableCell>Status</TableCell><TableCell>Triggered</TableCell><TableCell>Details</TableCell></TableRow></TableHead>
                        <TableBody>
                          {d.logs.length === 0 ? (
                            <TableRow><TableCell colSpan={4} align="center" sx={{ color: 'text.secondary', py: 2 }}>No execution logs recorded yet</TableCell></TableRow>
                          ) : d.logs.map((lg: any) => (
                            <TableRow key={lg.id}>
                              <TableCell sx={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>{lg.executed_at ? new Date(lg.executed_at).toLocaleTimeString() : '-'}</TableCell>
                              <TableCell><Chip label={lg.status} size="small" color={lg.status === 'failed' ? 'error' : 'success'} sx={{ height: 20, fontSize: 10.5 }} /></TableCell>
                              <TableCell sx={{ fontSize: 11.5 }}>{lg.items_triggered}/{lg.items_checked}</TableCell>
                              <TableCell sx={{ fontSize: 11.5 }}>{lg.details} ({lg.duration_ms}ms)</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Paper>
                ))}
              </Box>
            )}
          </Box>
        )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setInspectSrv(null)}>Close</Button>
          {inspectTab === 'config' && (
            <Button variant="contained" startIcon={<Save />} onClick={handleSaveServerEdit} sx={{ bgcolor: '#6366f1' }}>Save Configuration</Button>
          )}
        </DialogActions>
      </Dialog>

      <FolderPickerDialog
        open={Boolean(logFolderPickerOpen)}
        onClose={() => setLogFolderPickerOpen(null)}
        initialPath=""
        onSelect={(folderPath) => {
          const fname = `worker_${(logFolderPickerOpen === 'edit' ? editSrvForm.name : srvName) || 'instance'}.log`.replace(/[^a-zA-Z0-9_.-]/g, '_');
          const sep = folderPath.includes('\\') ? '\\' : '/';
          const full = `${folderPath.replace(/[\\/]+$/, '')}${sep}${fname}`;
          if (logFolderPickerOpen === 'edit') {
            setEditSrvForm((prev: any) => ({ ...prev, log_file_path: full }));
          } else {
            setSrvLogPath(full);
          }
          setLogFolderPickerOpen(null);
        }}
      />
    </Box>
  );
}