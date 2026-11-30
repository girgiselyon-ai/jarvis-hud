import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { CrashGuard } from './components/CrashGuard';
import { COPY } from './lib/copy';
import './styles/hud.css';

const container = document.getElementById('root');
if (!container) throw new Error('Root container missing');

document.title = COPY.title;
createRoot(container).render(
  <StrictMode>
    <CrashGuard><App /></CrashGuard>
  </StrictMode>,
);
