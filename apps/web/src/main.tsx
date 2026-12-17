/**
 * OfficeForge Suite - application entry and routes
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 */
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import './index.css';
import Landing from '@/pages/Landing';
import DownloadPage from '@/pages/Download';
import { AddOnsGuide } from '@/pages/AddOns';
import { SiteLayout, useThemeSync } from '@/components/common';
import WorkspaceLayout from '@/pages/workspace/WorkspaceLayout';
import { AboutPage, ModulePage, WorkspaceHome } from '@/pages/workspace/WorkspacePages';
import { runtimeBridge } from '@/services/runtimeBridge';

const SpreadsheetStudio = lazy(() => import('@/modules/spreadsheet/SpreadsheetStudio'));
const PdfStudio = lazy(() => import('@/modules/pdf/PdfStudio'));
const ConvertStudio = lazy(() => import('@/modules/convert/ConvertStudio'));
const BatchTools = lazy(() => import('@/modules/spreadsheet/BatchTools'));

const Loading = () => <div className="muted p-8 text-sm">Loading the module</div>;

// The desktop shell loads the app from a custom protocol with no server-side
// route fallback, so it uses hash routes. The website keeps clean URLs.
const Router = runtimeBridge.isDesktop ? HashRouter : BrowserRouter;

function App() {
  useThemeSync();
  return (
    <Routes>
      {/* The installed app opens straight into the workspace. */}
      <Route path="/" element={runtimeBridge.isDesktop ? <Navigate to="/app" replace /> : <Landing />} />
      <Route path="/download" element={<DownloadPage />} />
      <Route path="/setup" element={<SiteLayout><AddOnsGuide /></SiteLayout>} />
      <Route path="/app" element={<WorkspaceLayout />}>
        <Route index element={<WorkspaceHome />} />
        <Route path="m/spreadsheet" element={<Suspense fallback={<Loading />}><SpreadsheetStudio /></Suspense>} />
        <Route path="m/spreadsheet/batch" element={<Suspense fallback={<Loading />}><BatchTools /></Suspense>} />
        <Route path="m/pdf" element={<Suspense fallback={<Loading />}><PdfStudio /></Suspense>} />
        <Route path="m/convert" element={<Suspense fallback={<Loading />}><ConvertStudio /></Suspense>} />
        <Route path="m/ocr" element={<Suspense fallback={<Loading />}><ConvertStudio key="ocr" only="OCR" /></Suspense>} />
        <Route path="m/:moduleId" element={<ModulePage />} />
        <Route path="about" element={<AboutPage />} />
        <Route path="addons" element={<AddOnsGuide />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Router>
      <App />
    </Router>
  </StrictMode>,
);
