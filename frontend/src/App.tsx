import { ThemeProvider, CssBaseline } from '@mui/material';
import { CacheProvider } from '@emotion/react';
import createCache from '@emotion/cache';
import rtlPlugin from 'stylis-plugin-rtl';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { createAppTheme } from './theme';
import { LabelsProvider, useLabels } from './contexts/LabelsContext';
import AppLayout from './layout/AppLayout';
import AdvancedWorkflowPage from './pages/AdvancedWorkflowPage';
import StateMachinePage from './pages/StateMachinePage';
import TemplatesPage from './pages/TemplatesPage';
import ApiBuilderPage from './pages/ApiBuilderPage';
import ConnectorsPage from './pages/ConnectorsPage';
import EmbeddingModelsPage from './pages/EmbeddingModelsPage';
import PlaygroundPage from './pages/PlaygroundPage';
import NotFound from './pages/NotFound';

// One emotion cache and one theme per direction; the right pair is picked at runtime.
const ltrCache = createCache({ key: 'mui' });
const rtlCache = createCache({ key: 'mui-rtl', stylisPlugins: [rtlPlugin] });
const ltrTheme = createAppTheme('ltr');
const rtlTheme = createAppTheme('rtl');

/** Opt in to React Router v7 splat matching (silences dev warning for `path="*"`). */
const routerFuture = { v7_relativeSplatPath: true } as const;

function AppShell() {
  const { direction } = useLabels();
  const isRtl = direction === 'rtl';

  return (
    <CacheProvider value={isRtl ? rtlCache : ltrCache}>
      <ThemeProvider theme={isRtl ? rtlTheme : ltrTheme}>
        <CssBaseline />
        <BrowserRouter future={routerFuture}>
          <Routes>
            <Route path="/" element={<AppLayout />}>
              <Route index element={<Navigate to="/advanced-workflow" replace />} />
              <Route path="advanced-workflow" element={<AdvancedWorkflowPage />} />
              <Route path="state-machine" element={<StateMachinePage />} />
              <Route path="templates" element={<TemplatesPage />} />
              <Route path="api-builder" element={<ApiBuilderPage />} />
              <Route path="connectors" element={<ConnectorsPage />} />
              <Route path="models" element={<EmbeddingModelsPage />} />
              <Route path="playground" element={<PlaygroundPage />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </ThemeProvider>
    </CacheProvider>
  );
}

const App = () => (
  <LabelsProvider>
    <AppShell />
  </LabelsProvider>
);

export default App;
