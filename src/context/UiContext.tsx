import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { formatCompact, formatMoney, formatShares } from '../lib/format';
import { storageKey } from '../lib/storage';
import type { AssetClass } from '../types';

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'error';
  action?: { label: string; run: () => void };
}

interface UiContextValue {
  hideAmounts: boolean;
  toggleHideAmounts: () => void;
  toasts: Toast[];
  showToast: (message: string, opts?: Partial<Pick<Toast, 'tone' | 'action'>>) => void;
  dismissToast: (id: number) => void;
  // Which holding's detail dialog is open.
  detailId: string | null;
  openDetail: (id: string | null) => void;
}

const UiContext = createContext<UiContextValue | null>(null);

const TOAST_MS = 6_000;

export function UiProvider({ children }: { children: ReactNode }) {
  // Per device, not synced: whether amounts are safe to show depends on where
  // this screen is.
  const [hideAmounts, setHideAmounts] = useLocalStorage(storageKey('hideAmounts'), false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [detailId, openDetail] = useState<string | null>(null);
  const nextId = useRef(1);

  const dismissToast = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);
  const showToast = useCallback<UiContextValue['showToast']>(
    (message, opts) => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone: 'info', ...opts }]);
      setTimeout(() => dismissToast(id), TOAST_MS);
    },
    [dismissToast],
  );
  const toggleHideAmounts = useCallback(() => setHideAmounts((v) => !v), [setHideAmounts]);

  const value = useMemo(
    () => ({ hideAmounts, toggleHideAmounts, toasts, showToast, dismissToast, detailId, openDetail }),
    [hideAmounts, toggleHideAmounts, toasts, showToast, dismissToast, detailId],
  );
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi(): UiContextValue {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error('useUi must be used within a UiProvider');
  return ctx;
}

const MASK = '••••••';

// Formatters for anything that reveals how much money there is, masked in 隱私
// 模式. Percentages and market prices aren't: they say nothing about size.
export function useAmounts() {
  const { hideAmounts } = useUi();
  return useMemo(
    () => ({
      money: (value: number | null, currency: string, opts?: { signed?: boolean }) =>
        value === null ? '—' : hideAmounts ? MASK : formatMoney(value, currency, opts),
      compact: (value: number, currency?: string, digits?: number) => (hideAmounts ? '•••' : formatCompact(value, currency, digits)),
      shares: (value: number, assetClass: AssetClass) => (hideAmounts ? MASK : formatShares(value, assetClass)),
    }),
    [hideAmounts],
  );
}
