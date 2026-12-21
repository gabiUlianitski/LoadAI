import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Chip, Collapse, IconButton, List, ListItemButton, ListItemIcon, ListItemText, Snackbar, Tooltip, Typography } from '@mui/material';
import { API_BASE_URL } from '../config';
import { useAuth } from '../contexts/AuthContext';
import {
  Schema, History, AccountTree, ViewModule, Api, Hub, Psychology, Translate, AdminPanelSettings,
  AutoAwesome, ChevronLeft, ChevronRight, Logout, ExpandMore, Folder, FolderOpen, NightsStay,
} from '@mui/icons-material';
import type { ReactNode } from 'react';
import { useLabels } from '../contexts/LabelsContext';

const SIDEBAR_WIDTH = 250;
const HEADER_HEIGHT = 64;

const dark = {
  background: '#1a1a2e',
  sidebarBg: 'linear-gradient(180deg, #1e1e32 0%, #252545 100%)',
  headerBg: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)',
  itemHover: '#2a2a45',
  itemSelected: 'linear-gradient(90deg, #6366f1 0%, #8b5cf6 100%)',
  border: '#3a3a5a',
  text: '#e0e0f0',
  textMuted: '#8080a0',
  accent: '#8b5cf6',
};

interface NavItem {
  labelKey: string;
  path: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { labelKey: 'nav.workflow_builder', path: '/advanced-workflow', icon: <Schema fontSize="small" /> },
    { labelKey: 'Executions', path: '/executions', icon: <History fontSize="small" /> },
  { labelKey: 'nav.state_flows', path: '/state-machine', icon: <AccountTree fontSize="small" /> },
  { labelKey: 'nav.templates', path: '/templates', icon: <ViewModule fontSize="small" /> },
  { labelKey: 'nav.api_registry', path: '/api-builder', icon: <Api fontSize="small" /> },
  { labelKey: 'nav.connectors', path: '/connectors', icon: <Hub fontSize="small" /> },
  { labelKey: 'nav.embedding_models', path: '/models', icon: <Psychology fontSize="small" /> },
  { labelKey: 'AI Playground', path: '/playground', icon: <AutoAwesome fontSize="small" /> },
];

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [dragOverProjectId, setDragOverProjectId] = useState<string | null>(null);
  const [moveNotice, setMoveNotice] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const [projectRefreshKey, setProjectRefreshKey] = useState(0);

  const handleDropWorkflowOnProject = async (e: React.DragEvent, targetProj: { id: string; name: string }) => {
    e.preventDefault();
    setDragOverProjectId(null);
    const rawFlow = e.dataTransfer.getData('flow');
    if (!rawFlow || !activeOrgId) return;
    try {
      const flowObj = JSON.parse(rawFlow);
      if (!flowObj?.id || targetProj.id === activeProj?.id) return;
      const res = await fetch(`${API_BASE_URL}/orgs/${activeOrgId}/flows/${flowObj.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target_project_id: targetProj.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to move workflow');
      setOpenProjectId(targetProj.id);
      setActiveProject(targetProj.id);
      setProjectRefreshKey((k) => k + 1);
      setMoveNotice({ severity: 'success', text: `Copied "${flowObj.flow_name || 'Workflow'}" to ${targetProj.name}` });
    } catch (err: any) {
      setMoveNotice({ severity: 'error', text: err.message || 'Could not move workflow' });
    }
  };
  const { t, language, direction, setLanguage } = useLabels();
  const { deploymentMode, user, orgs, projects, activeOrgId, activeProjectId, setActiveProject, logout } = useAuth();

  const current = NAV_ITEMS.find((n) => location.pathname.startsWith(n.path));
  const activeOrg = orgs.find((o) => o.id === activeOrgId) || orgs[0];
  const isAdmin = activeOrg?.role === 'admin';
  const activeProj = projects.find((p) => p.id === activeProjectId) || projects[0];

const currentOpenProjectId = openProjectId === '' ? null : (openProjectId ?? activeProj?.id ?? null);

  const toggleProjectSnooze = (projectId: string) => {
    setOpenProjectId((prev) => {
      const cur = prev === '' ? null : (prev ?? activeProj?.id ?? null);
      return cur === projectId ? '' : projectId;
    });
  };

  const guardedNavigate = (action: () => void) => {
    const guard = (window as any).__loadaiGuardLeave as ((cb: () => void) => void) | undefined;
    if (guard) {
      guard(action);
    } else {
      action();
    }
  };

  const handleSelectProjectItem = (projectId: string, path: string) => {
    if (projectId === activeProjectId && location.pathname.startsWith(path)) return;
    guardedNavigate(() => {
      setOpenProjectId(projectId);
      if (projectId !== activeProjectId) {
        setActiveProject(projectId);
      }
      navigate(path);
    });
  };

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: dark.background }}>
      <Box
        component="nav"
        sx={{
          width: navCollapsed ? 60 : SIDEBAR_WIDTH,
          transition: 'width 0.18s ease',
          flexShrink: 0,
          background: dark.sidebarBg,
          borderInlineEnd: `1px solid ${dark.border}`,
          position: 'sticky',
          top: 0,
          height: '100vh',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Box sx={{ height: HEADER_HEIGHT, px: navCollapsed ? 1 : 2, display: 'flex', alignItems: 'center', justifyContent: navCollapsed ? 'center' : 'space-between', borderBottom: `1px solid ${dark.border}` }}>
          {!navCollapsed && (
            <Typography variant="h6" sx={{ color: '#fff', fontWeight: 700, letterSpacing: 0.5 }}>
              Load<span style={{ color: dark.accent }}>AI</span>
            </Typography>
          )}
          <Tooltip title={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <IconButton size="small" onClick={() => setNavCollapsed((c) => !c)} sx={{ color: '#cbd5e1', bgcolor: 'rgba(255,255,255,0.06)', '&:hover': { bgcolor: 'rgba(99,102,241,0.3)', color: '#fff' } }}>
              {navCollapsed ? <ChevronRight fontSize="small" /> : <ChevronLeft fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Box>

        {!navCollapsed && (
          <Box sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
            <Typography variant="caption" sx={{ color: dark.textMuted, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase' }}>
              Projects ({projects.length})
            </Typography>
          </Box>
        )}
        <List sx={{ px: 1, pt: 0.5, flex: 1, overflowY: 'auto' }}>
          {projects.length === 0 && (
            <Box sx={{ px: navCollapsed ? 0 : 0.5 }}>
              {NAV_ITEMS.map((item) => {
                const selected = location.pathname.startsWith(item.path);
                return (
                  <ListItemButton
                    key={`default-${item.path}`}
                    onClick={() => { if (!location.pathname.startsWith(item.path)) guardedNavigate(() => navigate(item.path)); }}
                    sx={{
                      borderRadius: 1.5,
                      mb: 0.5,
                      minHeight: 38,
                      px: navCollapsed ? 1 : 1.5,
                      justifyContent: navCollapsed ? 'center' : 'flex-start',
                      background: selected ? dark.itemSelected : 'transparent',
                      '&:hover': { bgcolor: selected ? undefined : dark.itemHover },
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: navCollapsed ? 0 : 30, color: selected ? '#fff' : dark.textMuted }}>
                      {item.icon}
                    </ListItemIcon>
                    {!navCollapsed && (
                      <ListItemText
                        primary={t(item.labelKey)}
                        slotProps={{ primary: { sx: { color: selected ? '#fff' : dark.text, fontSize: 13.5, fontWeight: selected ? 600 : 500 } } }}
                      />
                    )}
                  </ListItemButton>
                );
              })}
            </Box>
          )}
          {projects.map((proj) => {
            const isProjActive = proj.id === (activeProj?.id || '');
            const isSnoozed = currentOpenProjectId !== proj.id;
            const isExpanded = currentOpenProjectId === proj.id;

            return (
              <Box
                key={proj.id}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('flow') && !isProjActive) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    if (dragOverProjectId !== proj.id) setDragOverProjectId(proj.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverProjectId === proj.id) setDragOverProjectId(null);
                }}
                onDrop={(e) => handleDropWorkflowOnProject(e, proj)}
                sx={{
                  mb: 1,
                  borderRadius: 2,
                  p: dragOverProjectId === proj.id ? 0.5 : 0,
                  border: dragOverProjectId === proj.id ? '2px dashed #a78bfa' : '2px solid transparent',
                  bgcolor: dragOverProjectId === proj.id ? 'rgba(139,92,246,0.22)' : 'transparent',
                  transition: 'all 0.15s ease',
                }}
              >
                <ListItemButton
                  onClick={() => {
                    if (!isProjActive) {
                      guardedNavigate(() => {
                        setActiveProject(proj.id);
                        setOpenProjectId(proj.id);
                      });
                    } else {
                      toggleProjectSnooze(proj.id);
                    }
                  }}
                  sx={{
                    borderRadius: 1.5,
                    minHeight: 38,
                    px: 1.2,
                    bgcolor: isProjActive ? 'rgba(139,92,246,0.18)' : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${isProjActive ? 'rgba(139,92,246,0.45)' : 'transparent'}`,
                    opacity: isSnoozed && !isProjActive ? 0.65 : 1,
                    '&:hover': { bgcolor: 'rgba(139,92,246,0.25)' },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 28, color: isProjActive ? '#c4b5fd' : dark.textMuted }}>
                    {isExpanded ? <FolderOpen fontSize="small" /> : <Folder fontSize="small" />}
                  </ListItemIcon>
                  {!navCollapsed && (
                    <>
                      <ListItemText
                        primary={proj.name}
                        slotProps={{
                          primary: {
                            sx: {
                              color: isProjActive ? '#fff' : dark.text,
                              fontSize: 13.5,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            },
                          },
                        }}
                      />
                      <Tooltip title={isSnoozed ? 'Wake & expand project' : 'Snooze (collapse) project'}>
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleProjectSnooze(proj.id);
                          }}
                          sx={{ color: isSnoozed ? '#fbbf24' : dark.textMuted, p: 0.3 }}
                        >
                          {isSnoozed ? <NightsStay sx={{ fontSize: 15 }} /> : <ExpandMore fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                    </>
                  )}
                </ListItemButton>

                <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                  <List disablePadding sx={{ pl: navCollapsed ? 0 : 1.5, pt: 0.5 }}>
                    {NAV_ITEMS.map((item) => {
                      const selected = isProjActive && location.pathname.startsWith(item.path);
                      return (
                        <ListItemButton
                          key={`${proj.id}-${item.path}`}
                          onClick={() => handleSelectProjectItem(proj.id, item.path)}
                          selected={selected}
                          sx={{
                            borderRadius: 1.5,
                            mb: 0.35,
                            minHeight: 38,
                            py: 0.5,
                            px: 1.2,
                            background: selected ? dark.itemSelected : 'transparent',
                            '&:hover': { background: selected ? dark.itemSelected : dark.itemHover },
                            '&.Mui-selected': { background: dark.itemSelected },
                            '&.Mui-selected:hover': { background: dark.itemSelected },
                          }}
                        >
                          <ListItemIcon sx={{ minWidth: 32, color: selected ? '#fff' : dark.textMuted }}>
                            {item.icon}
                          </ListItemIcon>
                          {!navCollapsed && (
                            <ListItemText
                              primary={item.labelKey.startsWith('nav.') ? t(item.labelKey) : item.labelKey}
                              slotProps={{
                                primary: {
                                  sx: {
                                    color: selected ? '#fff' : dark.text,
                                    fontSize: 13,
                                    fontWeight: selected ? 600 : 400,
                                  },
                                },
                              }}
                            />
                          )}
                        </ListItemButton>
                      );
                    })}
                  </List>
                </Collapse>
              </Box>
            );
          })}
        </List>
        <Box sx={{ p: 1.5, borderTop: `1px solid ${dark.border}` }}>
          <ListItemButton
            onClick={() => setLanguage(language === 'en' ? 'he' : 'en')}
            sx={{ borderRadius: 2, minHeight: 40, '&:hover': { bgcolor: dark.itemHover } }}
          >
            <ListItemIcon sx={{ minWidth: 36, color: dark.textMuted }}>
              <Translate fontSize="small" />
            </ListItemIcon>
            {!navCollapsed && (
              <ListItemText
                primary={t('app.language_switch')}
                slotProps={{ primary: { sx: { color: dark.text, fontSize: 13 } } }}
              />
            )}
          </ListItemButton>
        </Box>
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Box
          component="header"
          sx={{
            height: HEADER_HEIGHT,
            flexShrink: 0,
            px: 3,
            display: 'flex',
            alignItems: 'center',
            background: dark.headerBg,
            borderBottom: `1px solid ${dark.border}`,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.2, flex: 1 }}>
            {activeProj && (
              <Chip
                icon={<FolderOpen sx={{ color: '#c4b5fd !important', fontSize: 16 }} />}
                label={activeProj.name}
                size="small"
                sx={{ bgcolor: 'rgba(139,92,246,0.2)', color: '#e9d5ff', fontWeight: 600 }}
              />
            )}
            <Typography variant="h6" sx={{ color: dark.text }}>
              {current ? (current.labelKey.startsWith('nav.') ? t(current.labelKey) : current.labelKey) : t('app.name')}
            </Typography>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            {activeOrg && deploymentMode === 'saas' && (
              <Chip
                label={`${activeOrg.name} (${activeOrg.role})`}
                size="small"
                sx={{ bgcolor: 'rgba(255,255,255,0.08)', color: '#e2e8f0' }}
              />
            )}
            {isAdmin && (
              <Button
                size="small"
                variant="outlined"
                startIcon={<AdminPanelSettings />}
                onClick={() => guardedNavigate(() => navigate('/admin'))}
                sx={{ color: '#e9d5ff', borderColor: 'rgba(139,92,246,0.6)', '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.18)' } }}
              >
                Admin Portal
              </Button>
            )}
            {deploymentMode === 'saas' && user && (
              <Button
                size="small"
                startIcon={<Logout />}
                onClick={logout}
                sx={{ color: '#cbd5e1', '&:hover': { bgcolor: 'rgba(255,255,255,0.08)' } }}
              >
                Sign Out
              </Button>
            )}
          </Box>
        </Box>

        <Box component="main" dir={direction} sx={{ flex: 1, minHeight: 0, overflow: 'auto', bgcolor: '#f5f5f5' }}>
        <Outlet key={`${activeProj?.id || 'default'}-${projectRefreshKey}`} />
        </Box>
      </Box>
      <Snackbar
        open={Boolean(moveNotice)}
        autoHideDuration={4000}
        onClose={() => setMoveNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {moveNotice ? (
          <Alert severity={moveNotice.severity} onClose={() => setMoveNotice(null)} sx={{ width: '100%' }}>
            {moveNotice.text}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}


