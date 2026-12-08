import { Outlet, useNavigate } from 'react-router-dom';
import { Box, Button, Chip, Divider, Typography } from '@mui/material';
import { AdminPanelSettings, ArrowBack, Group, Logout } from '@mui/icons-material';
import { useAuth } from '../contexts/AuthContext';

export default function AdminLayout() {
  const navigate = useNavigate();
  const { deploymentMode, user, orgs, activeOrgId, logout } = useAuth();
  const activeOrg = orgs.find(o => o.id === activeOrgId) || orgs[0];

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f8fafc', display: 'flex', flexDirection: 'column' }}>
      {/* Dedicated Admin Header */}
      <Box
        sx={{
          height: 64,
          px: 3,
          bgcolor: '#1e1e32',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid #3a3a5a',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            Load<span style={{ color: '#8b5cf6' }}>AI</span>
          </Typography>
          <Chip
            icon={<AdminPanelSettings sx={{ color: '#c4b5fd !important' }} />}
            label="Admin Portal"
            size="small"
            sx={{ bgcolor: 'rgba(139,92,246,0.2)', color: '#e9d5ff', fontWeight: 600 }}
          />
          {activeOrg && (
            <Typography variant="body2" sx={{ color: '#94a3b8', ml: 1 }}>
              • Organization: {activeOrg.name}
            </Typography>
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<ArrowBack />}
            onClick={() => navigate('/advanced-workflow')}
            sx={{ color: '#e2e8f0', borderColor: '#475569', '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.12)' } }}
          >
            Workflow Management
          </Button>
          {deploymentMode === 'saas' && user && (
            <Button
              size="small"
              color="inherit"
              startIcon={<Logout />}
              onClick={logout}
              sx={{ color: '#cbd5e1' }}
            >
              Sign Out
            </Button>
          )}
        </Box>
      </Box>

      {/* Admin Sub-Navigation Bar (expandable for future Admin modules) */}
      <Box sx={{ px: 3, py: 1, bgcolor: '#fff', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 1 }}>
        <Chip
          icon={<Group fontSize="small" />}
          label="User & Role Management"
          color="primary"
          variant="filled"
          size="small"
        />
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
        <Typography variant="caption" color="text.secondary">
          Additional organization administration modules will appear here
        </Typography>
      </Box>

      {/* Admin Content */}
      <Box sx={{ flex: 1 }}>
        <Outlet />
      </Box>
    </Box>
  );
}

