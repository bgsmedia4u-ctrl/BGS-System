import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';

export default function PwaUpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error) {
      console.warn('Service Worker registration error:', error);
    }
  });

  if (!needRefresh) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 20,
        right: 20,
        zIndex: 2000,
        background: '#1E293B',
        color: '#F8FAFC',
        padding: '14px 18px',
        borderRadius: 12,
        boxShadow: '0 10px 25px rgba(0, 0, 0, 0.28)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        maxWidth: 360
      }}
    >
      <div style={{ fontSize: '0.88rem', fontWeight: 500, flex: 1 }}>
        Update available. Reload to use the latest version.
      </div>
      <button
        type="button"
        onClick={() => updateServiceWorker(true)}
        style={{
          background: '#3B82F6',
          color: '#fff',
          border: 'none',
          padding: '7px 12px',
          borderRadius: 8,
          fontSize: '0.82rem',
          fontWeight: 600,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 5
        }}
      >
        <RefreshCw size={14} /> Reload
      </button>
      <button
        type="button"
        aria-label="Dismiss update notification"
        onClick={() => setNeedRefresh(false)}
        style={{
          background: 'transparent',
          border: 'none',
          color: '#94A3B8',
          cursor: 'pointer',
          padding: 2,
          display: 'flex'
        }}
      >
        <X size={16} />
      </button>
    </div>
  );
}
