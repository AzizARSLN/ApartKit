import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

/** Sağdan açılan panel. Yerel <dialog> odağı içeride tutar, Esc ile kapanır. */
export function Drawer({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      dialog.close();
      // Panel DOM’dan kalktığı için tarayıcı odağı kendisi geri vermez.
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="drawer-body">
        <header className="drawer-head">
          <div className="min-w-0">
            <h2>{title}</h2>
            {subtitle ? <div className="muted text-sm">{subtitle}</div> : null}
          </div>
          <button className="btn btn-ghost btn-icon" type="button" aria-label="Paneli kapat" onClick={onClose}>
            <X size={18} aria-hidden />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Geri alınması zor işlemler için yerinde ikinci onay. */
export function ConfirmButton({
  children,
  question,
  confirmLabel,
  onConfirm,
  pending,
  disabled,
  className = "btn btn-ghost btn-sm",
  ariaLabel,
}: {
  children: ReactNode;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  pending?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        className={className}
        type="button"
        disabled={disabled || pending}
        aria-label={ariaLabel}
        onClick={() => setAsking(true)}
      >
        {children}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span>{question}</span>
      <span className="flex gap-2">
        <button
          className="btn btn-danger btn-sm"
          type="button"
          autoFocus
          disabled={pending}
          onClick={() => {
            setAsking(false);
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAsking(false)}>
          Vazgeç
        </button>
      </span>
    </span>
  );
}

export function Notice({ text, onClose }: { text: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!text) return;
    const timer = window.setTimeout(onClose, 7000);
    return () => window.clearTimeout(timer);
  }, [text, onClose]);
  return (
    <div role="status" aria-live="polite">
      {text ? <div className="notice">{text}</div> : null}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`field ${className}`}>
      <span>{label}</span>
      {children}
      {error ? (
        <small className="text-[var(--danger)]" role="alert">
          {error}
        </small>
      ) : hint ? (
        <small className="muted">{hint}</small>
      ) : null}
    </label>
  );
}
