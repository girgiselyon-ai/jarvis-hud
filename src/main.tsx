import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { CrashGuard } from './components/CrashGuard';
import { COPY } from './lib/copy';
import { watchRouteChanges } from './lib/analytics';
import './styles/hud.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');

document.title = COPY.title;
createRoot(container).render(
  <StrictMode>
    <CrashGuard><App /></CrashGuard>
  </StrictMode>,
);

// The boot guard in /boot-guard.js stops waiting once the app is mounted.
(window as unknown as { __jarvisBooted?: boolean }).__jarvisBooted = true;
try { window.sessionStorage.removeItem('jarvisChunkReloadAt'); } catch { /* storage may be off */ }

// GA4: count every hash route change (the tag in index.html counts only the first load).
watchRouteChanges();

// PWA: register the service worker so the HUD is installable. No push subscription
// here: closed-app reminders need Elyon's own VAPID keys step (roadmap, parked).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
