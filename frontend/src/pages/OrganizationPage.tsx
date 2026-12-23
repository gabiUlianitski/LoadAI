import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControlLabel, IconButton, MenuItem, Paper, Select, Stack, Switch, Tab,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField,
  Tooltip, Typography,
} from '@mui/material';
import {
  Add, AdminPanelSettings, Business, ContentCopy, Delete, Edit, FolderSpecial, Group, Memory, PersonAdd, PlayArrow, Refresh, Save, Security,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';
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

  const [tab, setTab] = useState<'members' | 'roles' | 'projects' | 'daemons'>('members');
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
  }, [activeOrgId]);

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

  useEffect(() => {
    if (!daemonProjectId && projects.length > 0) setDaemonProjectId(projects[0].id);
  }, [projects, daemonProjectId]);

  const loadProjectDaemons = useCallback(async (pid: string, silent = false) => {
    if (!activeOrgId || !pid) return;
    if (!silent) setDaemonLoading(true);
    const ctrl = new AbortController();
    const tid = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${pid}/daemons`, { signal: ctrl.signal });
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
  }, [activeOrgId]);

  useEffect(() => {
    if (tab !== 'daemons' || !daemonProjectId) return;
    loadProjectDaemons(daemonProjectId, false);
    const timer = window.setInterval(() => {
      loadProjectDaemons(daemonProjectId, true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [tab, daemonProjectId, loadProjectDaemons]);

  const handleSaveDaemon = async (daemonName: 'scheduler' | 'events', enabledVal: boolean, secVal: number) => {
    if (!activeOrgId || !daemonProjectId) return;
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}`, {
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
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}/run-now`, { method: 'POST' });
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
    await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/projects/${daemonProjectId}/daemons/${daemonName}/logs`, { method: 'DELETE' });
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
          <Tab value="daemons" icon={<Memory fontSize="small" />} iconPosition="start" label="Daemons Maintenance" />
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
        {tab === 'daemons' && (
          <Box sx={{ p: 3 }}>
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
    </Box>
  );
}

