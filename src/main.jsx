import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

const CHUNK_RELOAD_KEY = 'markaz_chunk_reload_v1';

async function recoverFromStaleAssetOnce() {
  try {
    if (window.sessionStorage.getItem(CHUNK_RELOAD_KEY) === '1') return;
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.update().catch(() => {})));
    }
  } catch {
    // ignore storage/cache errors and still attempt a fresh reload
  }
  window.location.reload();
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    void recoverFromStaleAssetOnce();
  });

  window.addEventListener(
    'error',
    (event) => {
      const target = event?.target;
      if (
        target &&
        (target.tagName === 'SCRIPT' || target.tagName === 'LINK') &&
        String(target.src || target.href || '').includes('/assets/')
      ) {
        void recoverFromStaleAssetOnce();
      }
    },
    true
  );

  // Allow future deploys to recover once after the current bundle stays healthy
  window.setTimeout(() => {
    try {
      window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      // ignore
    }
  }, 5000);
}

// Register PWA Service Worker in production for Android TWA / offline app-shell readiness;
// in dev, unregister any prior SW so cached production bundles never shadow live edits.
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          void reg.update().catch(() => {});
        })
        .catch(() => {
          // Service worker registration failure should not block app render
        });
    });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((reg) => reg.unregister()))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
