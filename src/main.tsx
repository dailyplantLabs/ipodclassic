import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Unregister any legacy Service Workers and clear old caches from previous PWA builds
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => {
            regs.forEach((reg) => {
              reg.unregister().catch(() => {});
            });
          })
          .catch(() => {});
      }
      if ('caches' in window) {
        caches
          .keys()
          .then((keys) => {
            keys
              .filter((k) => k.startsWith('ipod-classic-shell-'))
              .forEach((k) => {
                caches.delete(k).catch(() => {});
              });
          })
          .catch(() => {});
      }
    } catch {
      // ignore unsupported environments
    }
  });
}
