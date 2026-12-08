import { useState } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Box, Button, Chip, IconButton, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { useAuth } from '../contexts/AuthContext';
import { Schema, AccountTree, ViewModule, Api, Hub, Psychology, Translate, AdminPanelSettings, AutoAwesome, ChevronLeft, ChevronRight, Logout } from '@mui/icons-material';
import type { ReactNode } from 'react';
import { useLabels } from '../contexts/LabelsContext';

const SIDEBAR_WIDTH = 230;
/** Flow pages size themselves with `calc(100vh - 64px)`, so the header must be exactly 64px. */
const HEADER_HEIGHT = 64;

// Dark theme tokens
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
  { labelKey: 'nav.workflow_builder', path: '/advanced-workflow', icon: <Schema /> },
  { labelKey: 'nav.state_flows', path: '/state-machine', icon: <AccountTree /> },
  { labelKey: 'nav.templates', path: '/templates', icon: <ViewModule /> },
  { labelKey: 'nav.api_registry', path: '/api-builder', icon: <Api /> },
  { labelKey: 'nav.connectors', path: '/connectors', icon: <Hub /> },
  { labelKey: 'nav.embedding_models', path: '/models', icon: <Psychology /> },
  { labelKey: 'AI Playground', path: '/playground', icon: <AutoAwesome /> },
];

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [navCollapsed, setNavCollapsed] = useState(false);
  const { t, language, direction, setLanguage } = useLabels();
  const { deploymentMode, user, orgs, projects, activeOrgId, activeProjectId, setActiveOrg, setActiveProject, createProject, logout } = useAuth();
  const current = NAV_ITEMS.find((n) => location.pathname.startsWith(n.path));
  const activeOrg = orgs.find((o) => o.id === activeOrgId) || orgs[0];
  const isAdmin = activeOrg?.role === 'admin';

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: dark.background }}>
      {/* Sidebar */}
      <Box
        component="nav"
        sx={{
          width: navCollapsed ? 60 : SIDEBAR_WIDTH, transition: 'width 0.18s ease',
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
          <Tooltip title={navCollapsed ? 'Expand sidebar' : 'Snooze sidebar to left'}>
            <IconButton size="small" onClick={() => setNavCollapsed(c => !c)} sx={{ color: '#cbd5e1', bgcolor: 'rgba(255,255,255,0.06)', '&:hover': { bgcolor: 'rgba(99,102,241,0.3)', color: '#fff' } }}>
              {navCollapsed ? <ChevronRight fontSize="small" /> : <ChevronLeft fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Box>

        <List sx={{ px: 1.5, pt: 2, flex: 1 }}>
          {NAV_ITEMS.map((item) => {
            const selected = location.pathname.startsWith(item.path);
            return (
              <ListItemButton
                key={item.path}
                component={NavLink}
                to={item.path}
                selected={selected}
                sx={{
                  borderRadius: 2,
                  mb: 0.5,
                  minHeight: 46,
                  background: selected ? dark.itemSelected : 'transparent',
                  '&:hover': { background: selected ? dark.itemSelected : dark.itemHover },
                  '&.Mui-selected': { background: dark.itemSelected },
                  '&.Mui-selected:hover': { background: dark.itemSelected },
                }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: selected ? '#fff' : dark.textMuted }}>{item.icon}</ListItemIcon>
                {!navCollapsed && <ListItemText
                  primary={item.labelKey.startsWith('nav.') ? t(item.labelKey) : item.labelKey}
                  slotProps={{ primary: { sx: { color: selected ? '#fff' : dark.text, fontSize: 14, fontWeight: selected ? 600 : 400 } } }}
                />}
              </ListItemButton>
            );
          })}
        </List>

        {/* Language switch */}
        <Box sx={{ p: 1.5, borderTop: `1px solid ${dark.border}` }}>
          <ListItemButton
            onClick={() => setLanguage(language === 'en' ? 'he' : 'en')}
            sx={{ borderRadius: 2, minHeight: 44, '&:hover': { bgcolor: dark.itemHover } }}
          >
            <ListItemIcon sx={{ minWidth: 40, color: dark.textMuted }}>
              <Translate />
            </ListItemIcon>
            {!navCollapsed && <ListItemText
              primary={t('app.language_switch')}
              slotProps={{ primary: { sx: { color: dark.text, fontSize: 14 } } }}
            />}
          </ListItemButton>
        </Box>
      </Box>

      {/* Main column */}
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
          <Typography variant="h6" sx={{ color: dark.text, flex: 1 }}>
            {current ? (current.labelKey.startsWith('nav.') ? t(current.labelKey) : current.labelKey) : t('app.name')}
          </Typography>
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
                onClick={() => navigate('/admin')}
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
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}





