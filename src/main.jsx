import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// Register PWA Service Worker in production for Android TWA / offline app-shell readiness;
// in dev, unregister any prior SW so cached production bundles never shadow live edits.
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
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
