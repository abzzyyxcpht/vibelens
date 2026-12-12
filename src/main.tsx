import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ensureRulesRegistered } from './core/audit/rules';
import { applyThemePreference } from './state/store';
import './styles/tokens.css';
import './styles/shell.css';
import './styles/views.css';
import './styles/workbench.css';
import './styles/overlays.css';
import './styles/landing.css';
import './styles/responsive.css';

// The global rule directory is available before the first project is imported.
ensureRulesRegistered();

try {
  const theme = localStorage.getItem('vibelens.theme');
  applyThemePreference(theme === 'darkroom' || theme === 'gallery' || theme === 'system' ? theme : 'system');
  document.documentElement.dataset.density =
    localStorage.getItem('vibelens.density') === 'compact' ? 'compact' : 'comfortable';
  const codeSize = localStorage.getItem('vibelens.codeSize');
  document.documentElement.dataset.codeSize = codeSize === '12' || codeSize === '14' ? codeSize : '13';
  document.documentElement.dataset.motion =
    localStorage.getItem('vibelens.motion') === 'reduced' ? 'reduced' : 'full';
} catch {
  applyThemePreference('system');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && import.meta.env.MODE !== 'standalone' && 'serviceWorker' in navigator && !window.vibelens?.isDesktop) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', window.location.href);
    navigator.serviceWorker.register(swUrl, { scope: './' }).catch(() => {
      /* 离线骨架注册失败不阻断主流程 */
    });
  });
}
