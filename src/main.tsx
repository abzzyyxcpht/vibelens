import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import './styles/app.css';
import './styles/modern.css';

try {
  const theme = localStorage.getItem('vibelens.theme');
  document.documentElement.dataset.theme = theme === 'darkroom' ? 'darkroom' : 'gallery';
} catch {
  document.documentElement.dataset.theme = 'gallery';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator && !window.vibelens?.isDesktop) {
  window.addEventListener('load', () => {
    const swUrl = new URL('sw.js', window.location.href);
    navigator.serviceWorker.register(swUrl, { scope: './' }).catch(() => {
      /* 离线骨架注册失败不阻断主流程 */
    });
  });
}
