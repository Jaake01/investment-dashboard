import type { Unsubscribe } from 'firebase/firestore';
import { loadFirebase } from './firebase';
import type { Holding, SyncableSettings } from '../types';

// Firestore's hard limit per writeBatch().
const BATCH_LIMIT = 500;

export interface HoldingChange {
  id: string;
  data: Holding | null; // null = deleted
  // The echo of a write this same client just made (Firestore's optimistic
  // local update, not yet server-acked) — already reflected locally, so
  // re-applying it would loop write -> listener -> write.
  isLocalEcho: boolean;
}

export async function subscribeHoldings(
  uid: string,
  onChanges: (changes: HoldingChange[]) => void,
  onError: (err: unknown) => void,
): Promise<Unsubscribe> {
  const { db, firestore } = await loadFirebase();
  return firestore.onSnapshot(
    firestore.collection(db, 'users', uid, 'holdings'),
    (snap) =>
      onChanges(
        snap.docChanges().map((change) => ({
          id: change.doc.id,
          data: change.type === 'removed' ? null : (change.doc.data() as Holding),
          isLocalEcho: change.doc.metadata.hasPendingWrites,
        })),
      ),
    onError,
  );
}

export async function subscribeSettings(
  uid: string,
  onData: (data: Partial<SyncableSettings> | null, isLocalEcho: boolean) => void,
  onError: (err: unknown) => void,
): Promise<Unsubscribe> {
  const { db, firestore } = await loadFirebase();
  return firestore.onSnapshot(
    firestore.doc(db, 'users', uid, 'settings', 'main'),
    (snap) => onData(snap.exists() ? (snap.data() as Partial<SyncableSettings>) : null, snap.metadata.hasPendingWrites),
    onError,
  );
}

export async function writeSettingsDoc(uid: string, settings: SyncableSettings): Promise<void> {
  const { db, firestore } = await loadFirebase();
  await firestore.setDoc(firestore.doc(db, 'users', uid, 'settings', 'main'), settings);
}

export async function writeHoldingChanges(uid: string, changed: Holding[], removedIds: string[]): Promise<void> {
  const { db, firestore } = await loadFirebase();
  const ref = (id: string) => firestore.doc(db, 'users', uid, 'holdings', id);
  const writes = [
    ...changed.map((holding) => ({ id: holding.id, holding })),
    ...removedIds.map((id) => ({ id, holding: null })),
  ];
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = firestore.writeBatch(db);
    for (const { id, holding } of writes.slice(i, i + BATCH_LIMIT)) {
      if (holding) batch.set(ref(id), holding);
      else batch.delete(ref(id));
    }
    await batch.commit();
  }
}
