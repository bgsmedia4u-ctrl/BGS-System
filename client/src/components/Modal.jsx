import React, { useEffect, useId, useRef } from 'react';
import { X, AlertTriangle } from 'lucide-react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Accessible modal dialog with focus trap, Escape handling, backdrop dismiss,
 * opener focus restoration, and body scroll lock.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  headerExtra,
  footer,
  maxWidth = 520,
  closeOnBackdrop = true,
  closeOnEscape = true,
  headerVariant = 'light',
  padding = 24,
  children,
}) {
  const titleId = useId();
  const panelRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    previousFocusRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = panel.querySelectorAll(FOCUSABLE_SELECTOR);
      const target = focusables.length > 0 ? focusables[0] : panel;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    }, 0);

    function handleKeyDown(e) {
      if (e.key === 'Escape' && closeOnEscape) {
        e.stopPropagation();
        onClose?.();
        return;
      }

      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(panelRef.current.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
          if (el.closest('[hidden]') || el.getAttribute('aria-hidden') === 'true') return false;
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden';
        });
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [isOpen, closeOnEscape, onClose]);

  if (!isOpen) return null;

  const isMaroonHeader = headerVariant === 'maroon';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className="modal-panel fade-in"
        style={{ maxWidth }}
      >
        {headerVariant !== 'none' && (
          <div
            className="modal-header"
            style={{
              background: isMaroonHeader ? 'var(--maroon-900)' : 'var(--bg-surface-hover)',
              color: isMaroonHeader ? '#FFFFFF' : 'var(--text-main)',
              borderBottom: isMaroonHeader ? 'none' : '1px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {icon}
              <div style={{ minWidth: 0 }}>
                {title && (
                  <h2
                    id={titleId}
                    className="modal-title"
                    style={{
                      margin: 0,
                      fontSize: '1.15rem',
                      fontWeight: 700,
                      color: isMaroonHeader ? '#FFFFFF' : 'var(--maroon-900)',
                    }}
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p
                    style={{
                      margin: '2px 0 0 0',
                      fontSize: '0.84rem',
                      color: isMaroonHeader ? 'rgba(255,255,255,0.86)' : 'var(--text-muted)',
                    }}
                  >
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {headerExtra}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="btn-icon"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: isMaroonHeader ? '#FFFFFF' : 'var(--text-muted)',
                  }}
                >
                  <X size={20} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="modal-body" style={{ padding }}>
          {children}
        </div>

        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * Reusable accessible confirmation dialog replacing window.confirm().
 */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message,
  warningText,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  loading = false,
}) {
  const isDanger = variant === 'danger';
  return (
    <Modal
      isOpen={isOpen}
      onClose={loading ? undefined : onClose}
      closeOnBackdrop={!loading}
      closeOnEscape={!loading}
      headerVariant="none"
      maxWidth={440}
      padding={24}
    >
      <div style={{ textAlign: 'center' }}>
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: isDanger ? '#FEE2E2' : 'var(--maroon-soft)',
            color: isDanger ? '#DC2626' : 'var(--maroon-900)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 14px auto',
          }}
        >
          <AlertTriangle size={24} aria-hidden="true" />
        </div>
        <h2 style={{ margin: '0 0 8px 0', fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-main)' }}>
          {title}
        </h2>
        {message && (
          <p style={{ margin: '0 0 16px 0', fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {message}
          </p>
        )}
        {warningText && (
          <div
            style={{
              background: '#FFF7ED',
              border: '1px solid #FFEDD5',
              padding: 12,
              borderRadius: 8,
              fontSize: '0.82rem',
              color: '#9A3412',
              marginBottom: 18,
              textAlign: 'left',
            }}
          >
            {warningText}
          </div>
        )}
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ flex: 1 }}
            onClick={onClose}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={isDanger ? 'btn btn-danger-solid' : 'btn btn-primary'}
            style={{ flex: 1 }}
            onClick={onConfirm}
            disabled={loading}
          >
            {loading ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default Modal;
