import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useAuth } from '../context/AuthContext';
import { subscribeHoldings, subscribeSettings, writeHoldingChanges, writeSettingsDoc } from '../lib/firestoreSync';
import { reconcileWithCloud } from '../lib/holdings';
import { DEFAULT_SETTINGS, migrateSettings } from '../lib/settings';
import { loadFromStorage, saveToStorage, storageKey } from '../lib/storage';
import { toSyncableSettings, type Holding, type Settings } from '../types';

export type SyncStatus = 'offline' | 'idle' | 'syncing' | 'error';

const SETTINGS_PUSH_DEBOUNCE_MS = 800;
// The account this browser's data was last synced with.
const LAST_UID_KEY = storageKey('lastUid');

interface UseCloudSyncArgs {
  holdings: Holding[];
  setHoldings: Dispatch<SetStateAction<Holding[]>>;
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  // Drops everything else derived from the previous account's Sheets.
  onAccountSwitch: () => void;
}

// Layered on top of PortfolioContext's localStorage-backed state — signed out,
// this hook does nothing. Signed in, it (a) subscribes to this user's
// Firestore docs and applies remote changes via the same setters
// PortfolioContext owns, and (b) exposes push* functions for its mutators.
export function useCloudSync({ holdings, setHoldings, settings, setSettings, onAccountSwitch }: UseCloudSyncArgs) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('offline');
  const [syncError, setSyncError] = useState<string | null>(null);

  // The subscription callbacks are set up once per uid but must read the
  // latest local state, hence a ref rather than closing over the props.
  const latest = useRef({ holdings, settings, onAccountSwitch });
  latest.current = { holdings, settings, onAccountSwitch };

  const reportError = (err: unknown) => {
    setSyncStatus('error');
    setSyncError((err as { code?: string }).code === 'permission-denied' ? '沒有存取權限，請重新登入' : '雲端連線失敗，稍後會再試');
  };

  useEffect(() => {
    if (!uid) {
      setSyncStatus('offline');
      setSyncError(null);
      return;
    }
    setSyncStatus('syncing');
    setSyncError(null);

    // Someone else's data is on this browser (they signed out, which keeps
    // it). It must not be merged into this account.
    const lastUid = loadFromStorage<string | null>(LAST_UID_KEY, null);
    const isOtherAccount = lastUid !== null && lastUid !== uid;
    if (isOtherAccount) {
      setHoldings([]);
      setSettings({ ...DEFAULT_SETTINGS, theme: latest.current.settings.theme });
      latest.current.onAccountSwitch();
    }
    saveToStorage(LAST_UID_KEY, uid);

    let holdingsReady = false;
    let settingsReady = false;
    let cancelled = false;
    const unsubscribers: (() => void)[] = [];
    const keep = (unsubscribe: () => void) => (cancelled ? unsubscribe() : void unsubscribers.push(unsubscribe));
    const maybeGoIdle = () => {
      if (holdingsReady && settingsReady) setSyncStatus('idle');
    };

    subscribeHoldings(
      uid,
      (changes) => {
        if (cancelled) return;
        if (!holdingsReady) {
          // First delivery: every existing doc arrives as an "added" change.
          holdingsReady = true;
          const remote = changes.map((c) => c.data).filter((h): h is Holding => h !== null);
          const local = isOtherAccount ? [] : latest.current.holdings;
          const { next, toUpload, duplicateIds } = reconcileWithCloud(local, remote);
          setHoldings(next);
          if (toUpload.length + duplicateIds.length > 0) writeHoldingChanges(uid, toUpload, duplicateIds).catch(reportError);
          maybeGoIdle();
          return;
        }
        const fromElsewhere = changes.filter((c) => !c.isLocalEcho);
        if (fromElsewhere.length === 0) return;
        setHoldings((prev) => {
          const byId = new Map(prev.map((h) => [h.id, h]));
          for (const c of fromElsewhere) {
            if (c.data) byId.set(c.id, c.data);
            else byId.delete(c.id);
          }
          return Array.from(byId.values());
        });
      },
      reportError,
    ).then(keep, reportError);

    subscribeSettings(
      uid,
      (data, isLocalEcho) => {
        if (cancelled) return;
        const isFirst = !settingsReady;
        settingsReady = true;
        if (data && !isLocalEcho) setSettings((prev) => ({ ...prev, ...migrateSettings(data) }));
        else if (isFirst && !data) {
          const own = isOtherAccount ? DEFAULT_SETTINGS : latest.current.settings;
          writeSettingsDoc(uid, toSyncableSettings(own)).catch(reportError);
        }
        if (isFirst) maybeGoIdle();
      },
      reportError,
    ).then(keep, reportError);

    return () => {
      cancelled = true;
      for (const unsubscribe of unsubscribers) unsubscribe();
    };
  }, [uid, setHoldings, setSettings]);

  const pushHoldings = (changed: Holding[], removedIds: string[] = []) => {
    if (!uid || changed.length + removedIds.length === 0) return;
    writeHoldingChanges(uid, changed, removedIds).catch(reportError);
  };

  const settingsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushSettings = (next: Settings) => {
    if (!uid) return;
    if (settingsDebounceRef.current) clearTimeout(settingsDebounceRef.current);
    settingsDebounceRef.current = setTimeout(() => {
      writeSettingsDoc(uid, toSyncableSettings(next)).catch(reportError);
    }, SETTINGS_PUSH_DEBOUNCE_MS);
  };

  return { syncStatus, syncError, pushHoldings, pushSettings };
}
