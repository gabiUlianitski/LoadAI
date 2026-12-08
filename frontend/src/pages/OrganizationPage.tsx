import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControlLabel, IconButton, MenuItem, Paper, Select, Stack, Switch, Tab,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, TextField,
  Tooltip, Typography,
} from '@mui/material';
import {
  Add, AdminPanelSettings, Business, Delete, Edit, FolderSpecial, Group, PersonAdd, Security,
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

  const [tab, setTab] = useState<'members' | 'roles' | 'projects'>('members');
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogGroup[]>([]);
  const [error, setError] = useState('');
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

  const loadAll = useCallback(async () => {
    if (!activeOrgId) return;
    setError('');
    try {
      const [mRes, rRes, cRes] = await Promise.all([
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/members`),
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/roles`),
        fetch(`${API_BASE_URL}/orgs/${activeOrgId}/permission-catalog`),
      ]);
      if (mRes.ok) setMembers((await mRes.json()).members || []);
      if (rRes.ok) setRoles((await rRes.json()).roles || []);
      if (cRes.ok) setCatalog((await cRes.json()).catalog || []);
    } catch (e: any) {
      setError(e.message || 'Failed to load organization details');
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

  const handleRemoveMember = async (memberId: string, email: string) => {
    if (!window.confirm(`Remove ${email} from this organization?`)) return;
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

  const handleDeleteRole = async (role: RoleItem) => {
    if (!window.confirm(`Delete custom role "${role.name}"?`)) return;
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
                  onClick={async () => {
                    const nextName = window.prompt('Enter new Organization Name:', activeOrg.name);
                    if (!nextName || !nextName.trim() || nextName.trim() === activeOrg.name) return;
                    const res = await fetch(`${API_BASE_URL}/orgs/${activeOrg.id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ name: nextName.trim() }),
                    });
                    if (res.ok) window.location.reload();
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

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess('')}>{success}</Alert>}

      <Paper sx={{ borderRadius: 2.5, overflow: 'hidden' }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}>
          <Tab value="members" icon={<Group fontSize="small" />} iconPosition="start" label={`Users & Members (${members.length})`} />
          <Tab value="roles" icon={<Security fontSize="small" />} iconPosition="start" label={`Roles & Component Permissions (${roles.length})`} />
          <Tab value="projects" icon={<FolderSpecial fontSize="small" />} iconPosition="start" label={`Projects (${projects.length})`} />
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
                              <IconButton size="small" color="error" disabled={m.user_id === user?.id} onClick={() => handleRemoveMember(m.member_id, m.email)}>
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
                            <IconButton size="small" color="error" onClick={() => handleDeleteRole(r)}><Delete fontSize="small" /></IconButton>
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
                <Paper key={p.id} variant="outlined" sx={{ p: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Box>
                    <Typography fontWeight={600}>{p.name}</Typography>
                    <Typography variant="caption" color="text.secondary">Slug: {p.slug} • ID: {p.id}</Typography>
                  </Box>
                </Paper>
              ))}
            </Stack>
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
    </Box>
  );
}

