import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './contexts/AuthContext.tsx'
import { GizlilikSayfasi } from './components/GizlilikSayfasi.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Herkese açık gizlilik sayfası: oturum ve veri yüklemesi gerektirmez */}
    {window.location.pathname.replace(/\/+$/, '') === '/gizlilik' ? (
      <GizlilikSayfasi />
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </StrictMode>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}