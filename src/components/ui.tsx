import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { formatPercent, toneOf } from '../lib/format';
import { isWhiteLogo, monogramColorFor, monogramFor, realIconUrlFor } from '../lib/icons';
import type { AssetClass } from '../types';

export function Card({
  title,
  hint,
  actions,
  className = '',
  children,
}: {
  title?: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-header">
          <div>
            {title && <h2>{title}</h2>}
            {hint && <p className="hint">{hint}</p>}
          </div>
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// A percentage coloured by direction. The sign carries the meaning on its own;
// colour only repeats it.
export function Delta({ value, digits = 2, className = '' }: { value: number | null | undefined; digits?: number; className?: string }) {
  if (value === null || value === undefined) return <span className={`num muted ${className}`}>—</span>;
  return <span className={`num ${toneOf(value, digits)} ${className}`}>{formatPercent(value, digits)}</span>;
}

export function Stat({ label, sub, title, children }: { label: ReactNode; sub?: ReactNode; title?: string; children: ReactNode }) {
  return (
    <div className="stat" title={title}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{children}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export function SymbolIcon({ symbol, assetClass, size = 34 }: { symbol: string; assetClass: AssetClass; size?: number }) {
  const [failed, setFailed] = useState(false);
  const [logo, setLogo] = useState<'dark' | 'light' | null>(null); // the badge it needs behind it
  const url = realIconUrlFor(symbol, assetClass);
  const text = monogramFor(symbol, assetClass);
  return (
    <span
      className={`symbol-icon ${logo ? `has-logo on-${logo}` : ''}`}
      style={{ width: size, height: size, fontSize: size * (text.length > 2 ? 0.29 : 0.38), background: logo ? undefined : monogramColorFor(symbol) }}
      aria-hidden="true"
    >
      {!logo && text}
      {url && !failed && <img src={url} alt="" loading="lazy" crossOrigin="anonymous" onLoad={(e) => setLogo(isWhiteLogo(e.currentTarget) ? 'dark' : 'light')} onError={() => setFailed(true)} />}
    </span>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <p className="empty-title">{title}</p>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

// The native <dialog> brings the focus trap, Escape and the top layer along.
export function Modal({
  title,
  onClose,
  wide,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  // A click that starts inside (e.g. selecting text) and ends on the backdrop
  // shouldn't close it, hence pointerdown.
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'modal-wide' : ''}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal-body">
        <header className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="關閉" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
