import { useState } from 'react';
import { Alert, Box, Button, Chip, Divider, Link, Paper, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { AdminPanelSettings, Business, Schema, Security } from '@mui/icons-material';
import { useAuth } from '../contexts/AuthContext';

export default function LoginPage() {
  const { login, register } = useAuth();
  const [view, setView] = useState<'signin' | 'create_org'>('signin');
  const [destination, setDestination] = useState<'/advanced-workflow' | '/admin'>('/advanced-workflow');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [projectName, setProjectName] = useState('Production');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const slugPreview = orgName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'your-org';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (view === 'signin') {
        window.history.replaceState(null, '', destination);
        await login(email, password);
      } else {
        window.history.replaceState(null, '', '/admin');
        await register(email, password, fullName, orgName, projectName);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: '#1a1a2e', p: 2 }}>
      <Paper sx={{ width: '100%', maxWidth: 480, p: 4, borderRadius: 3 }}>
        <Typography variant="h4" sx={{ fontWeight: 700, mb: 0.5, textAlign: 'center' }}>
          Load<span style={{ color: '#8b5cf6' }}>AI</span>
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3, textAlign: 'center' }}>
          {view === 'signin' ? 'Choose your workspace entry point' : 'Create a new Organization & Admin account'}
        </Typography>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {view === 'signin' ? (
          <Box component="form" onSubmit={handleSubmit} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Tabs
              value={destination}
              onChange={(_, v) => setDestination(v)}
              variant="fullWidth"
              sx={{ mb: 0.5, bgcolor: 'action.hover', borderRadius: 2 }}
            >
              <Tab
                value="/advanced-workflow"
                icon={<Schema fontSize="small" />}
                iconPosition="start"
                label="Workflow Management"
              />
              <Tab
                value="/admin"
                icon={<AdminPanelSettings fontSize="small" />}
                iconPosition="start"
                label="Admin Portal"
              />
            </Tabs>

            <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', mt: -1 }}>
              {destination === '/advanced-workflow'
                ? 'Build, test, and run data & AI ingestion workflows'
                : 'Manage organization users, roles, and access permissions'}
            </Typography>

            <TextField label="Work Email" type="email" size="small" required value={email} onChange={e => setEmail(e.target.value)} />
            <TextField label="Password" type="password" size="small" required value={password} onChange={e => setPassword(e.target.value)} />

            <Button type="submit" variant="contained" disabled={submitting} sx={{ py: 1.2, bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' } }}>
              {submitting
                ? 'Signing in...'
                : destination === '/advanced-workflow'
                ? 'Sign In to Workflow Management'
                : 'Sign In to Admin Portal'}
            </Button>

            <Divider sx={{ my: 1 }} />
            <Box sx={{ textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                New company or team?{' '}
                <Link
                  component="button"
                  type="button"
                  underline="hover"
                  fontWeight={600}
                  onClick={() => { setView('create_org'); setError(''); }}
                >
                  Create Organization & Admin User
                </Link>
              </Typography>
            </Box>
          </Box>
        ) : (
          <Box component="form" onSubmit={handleSubmit} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'primary.main' }}>
              <Business fontSize="small" />
              <Typography variant="subtitle2" fontWeight={600}>1. Organization Details</Typography>
            </Box>
            <TextField
              label="Organization Name"
              placeholder="e.g. Acme Data Corp"
              size="small"
              required
              value={orgName}
              onChange={e => setOrgName(e.target.value)}
              helperText={`Workspace ID: ${slugPreview}`}
            />
            <TextField
              label="Initial Project Name"
              size="small"
              required
              value={projectName}
              onChange={e => setProjectName(e.target.value)}
            />

            <Divider />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'primary.main' }}>
              <Security fontSize="small" />
              <Typography variant="subtitle2" fontWeight={600}>2. Organization Admin User</Typography>
            </Box>
            <TextField label="Admin Full Name" size="small" required value={fullName} onChange={e => setFullName(e.target.value)} />
            <TextField label="Admin Work Email" type="email" size="small" required value={email} onChange={e => setEmail(e.target.value)} />
            <TextField
              label="Password"
              type="password"
              size="small"
              required
              inputProps={{ minLength: 6 }}
              helperText="Minimum 6 characters"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />

            <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
              {['Admin', 'Developer', 'QA', 'Analyst', 'Viewer'].map(r => (
                <Chip key={r} label={r} size="small" variant="outlined" />
              ))}
            </Stack>

            <Button type="submit" variant="contained" disabled={submitting} sx={{ py: 1.2, bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' } }}>
              {submitting ? 'Creating Organization...' : 'Create Organization & Open Admin Portal'}
            </Button>

            <Box sx={{ textAlign: 'center' }}>
              <Link
                component="button"
                type="button"
                variant="body2"
                underline="hover"
                onClick={() => { setView('signin'); setError(''); }}
              >
                ← Back to Sign In
              </Link>
            </Box>
          </Box>
        )}
      </Paper>
    </Box>
  );
}
