import { UiDialogProvider } from './components/UiDialogProvider';
import { ThemeProvider, CssBaseline, Box, CircularProgress } from '@mui/material';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import rtlPlugin from 'stylis-plugin-rtl';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { createAppTheme } from './theme';
import { LabelsProvider, useLabels } from './contexts/LabelsContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import AppLayout from './layout/AppLayout';
import AdminLayout from './layout/AdminLayout';
import LoginPage from './pages/LoginPage';
import AdvancedWorkflowPage from './pages/AdvancedWorkflowPage';
import WorkflowExecutionsPage from './pages/WorkflowExecutionsPage';
import StateMachinePage from './pages/StateMachinePage';
import TemplatesPage from './pages/TemplatesPage';
import ApiBuilderPage from './pages/ApiBuilderPage';
import ConnectorsPage from './pages/ConnectorsPage';
import EmbeddingModelsPage from './pages/EmbeddingModelsPage';
import PlaygroundPage from './pages/PlaygroundPage';
import OrganizationPage from './pages/OrganizationPage';
import NotFound from './pages/NotFound';

const ltrCache = createCache({ key: 'mui' });
const rtlCache = createCache({ key: 'mui-rtl', stylisPlugins: [rtlPlugin] });
const ltrTheme = createAppTheme('ltr');
const rtlTheme = createAppTheme('rtl');
const routerFuture = { v7_relativeSplatPath: true } as const;

function AppShell() {
  const { direction } = useLabels();
  const { loading, authenticated } = useAuth();
  const isRtl = direction === 'rtl';

  return (
    <CacheProvider value={isRtl ? rtlCache : ltrCache}>
      <ThemeProvider theme={isRtl ? rtlTheme : ltrTheme}>
        <CssBaseline />
        <UiDialogProvider />
        {loading ? (
          <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: '#1a1a2e' }}>
            <CircularProgress sx={{ color: '#8b5cf6' }} />
          </Box>
        ) : !authenticated ? (
          <LoginPage />
        ) : (
          <BrowserRouter future={routerFuture}>
            <Routes>
              <Route path="/" element={<AppLayout />}>
                <Route index element={<Navigate to="/advanced-workflow" replace />} />
                <Route path="advanced-workflow" element={<AdvancedWorkflowPage />} />
            <Route path="executions" element={<WorkflowExecutionsPage />} />
                <Route path="state-machine" element={<StateMachinePage />} />
                <Route path="templates" element={<TemplatesPage />} />
                <Route path="api-builder" element={<ApiBuilderPage />} />
                <Route path="connectors" element={<ConnectorsPage />} />
                <Route path="models" element={<EmbeddingModelsPage />} />
                <Route path="playground" element={<PlaygroundPage />} />                
              </Route>
              <Route path="/admin" element={<AdminLayout />}><Route index element={<OrganizationPage />} /></Route>              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        )}
      </ThemeProvider>
    </CacheProvider>
  );
}

const App = () => (
  <LabelsProvider>
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  </LabelsProvider>
);

export default App;



