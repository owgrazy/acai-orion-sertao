"use client";

import { useEffect } from "react";

export function Toast({ message, actionLabel, onAction, onDismiss }: { message: string; actionLabel?: string; onAction?: () => void; onDismiss?: () => void }) {
  useEffect(() => {
    if (!message || !onDismiss) return;
    const timer = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div className="orion-toast" role="status" aria-live="polite">
      <span>{message}</span>
      {actionLabel && onAction ? <button type="button" className="btn btn--secondary" onClick={onAction}>{actionLabel}</button> : null}
      {onDismiss ? <button type="button" className="orion-toast__close" onClick={onDismiss} aria-label="Fechar notificação">×</button> : null}
    </div>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = "Confirmar", cancelLabel = "Cancelar", onConfirm, onCancel, destructive = false }: { open: boolean; title: string; message: string; confirmLabel?: string; cancelLabel?: string; onConfirm: () => void; onCancel: () => void; destructive?: boolean }) {
  if (!open) return null;
  return (
    <div className="orion-modal-backdrop" role="presentation">
      <section className="orion-modal" role="dialog" aria-modal="true" aria-labelledby="orion-dialog-title">
        <h2 id="orion-dialog-title">{title}</h2>
        <p>{message}</p>
        <div className="form-actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>{cancelLabel}</button>
          <button type="button" className={destructive ? "btn btn--danger" : "btn btn--primary"} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}
