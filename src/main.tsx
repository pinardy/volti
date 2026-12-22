import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { CrashScreen } from './components/CrashScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles/index.css';
import { installTooltips } from './tooltips';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallback={<CrashScreen />}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

installTooltips();

// iOS Safari only applies :active styles (tap feedback) once a touch listener exists.
document.addEventListener('touchstart', () => {}, { passive: true });

// Offline support: the service worker only exists in production builds.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
