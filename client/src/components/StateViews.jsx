import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';

export function Spinner({ label = 'Loading...', fullHeight = false, size = 'md' }) {
  const dim = size === 'sm' ? 24 : size === 'lg' ? 56 : 44;
  return (
    <div
      className="loading-spinner"
      role="status"
      aria-live="polite"
      style={fullHeight ? { minHeight: '60vh' } : undefined}
    >
      <div
        className="spinner"
        aria-hidden="true"
        style={{ width: dim, height: dim }}
      />
      {label && (
        <span style={{ fontSize: 'var(--text-sm, 0.875rem)', color: 'var(--text-muted)', fontWeight: 500 }}>
          {label}
        </span>
      )}
    </div>
  );
}

export function SkeletonList({ rows = 4, cardHeight = 64 }) {
  return (
    <div aria-busy="true" aria-label="Loading content" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="skeleton"
          style={{ height: cardHeight, width: '100%', borderRadius: 'var(--radius-md, 12px)' }}
        />
      ))}
    </div>
  );
}

export function EmptyState({ title = 'No records found', description = '', actionLabel, onAction, icon: Icon = Inbox }) {
  return (
    <div className="card empty-state" style={{ padding: '44px 20px', textAlign: 'center' }}>
      <Icon size={40} style={{ color: 'var(--maroon-900)', opacity: 0.45, marginBottom: 12 }} aria-hidden="true" />
      <h3 style={{ margin: '0 0 6px 0', fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-heading)' }}>
        {title}
      </h3>
      {description && (
        <p style={{ margin: '0 auto 16px auto', maxWidth: 420, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorBanner({ message = 'Something went wrong while loading data.', onRetry }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      style={{
        background: '#FEF2F2',
        border: '1px solid #FCA5A5',
        color: '#991B1B',
        borderRadius: 'var(--radius-md, 12px)',
        padding: '14px 18px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 16
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.9rem', fontWeight: 600 }}>
        <AlertTriangle size={18} aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn btn-danger btn-sm" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden="true" /> Retry
        </button>
      )}
    </div>
  );
}
