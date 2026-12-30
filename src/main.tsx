import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <Toaster
      position="bottom-right"
      toastOptions={{
        style: {
          fontFamily: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
          border: '1px solid rgba(255, 255, 255, 0.85)',
          color: '#172B18',
          background: 'rgba(255, 255, 255, 0.86)',
          backdropFilter: 'blur(18px) saturate(160%)',
          boxShadow: '0 12px 32px -8px rgba(23, 43, 24, 0.16), inset 0 1px 0 rgba(255,255,255,0.9)',
        },
      }}
    />
  </StrictMode>
);
