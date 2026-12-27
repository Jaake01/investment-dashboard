import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { isFirebaseConfigured, loadFirebase } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signInError: string;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SIGN_IN_ERRORS: Record<string, string> = {
  'auth/popup-blocked': '登入視窗被瀏覽器封鎖了，請允許彈出式視窗後再試一次',
  'auth/network-request-failed': '網路連線失敗，請稍後再試',
  'auth/unauthorized-domain': '這個網域還沒有加入 Firebase 的授權網域',
};
const CANCELLED = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);

export function AuthProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const active = enabled && isFirebaseConfigured;
  const [user, setUser] = useState<User | null>(null);
  // Starts false (not true) when there's no auth state to wait for, so callers
  // don't see a permanent loading spinner.
  const [loading, setLoading] = useState(active);
  const [signInError, setSignInError] = useState('');

  useEffect(() => {
    if (!active) return;
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    loadFirebase()
      .then(({ auth, authInstance }) => {
        if (cancelled) return;
        unsubscribe = auth.onAuthStateChanged(authInstance, (nextUser) => {
          setUser(nextUser);
          setLoading(false);
        });
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        setSignInError('登入服務載入失敗，請重新整理頁面');
      });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [active]);

  const signInWithGoogle = async () => {
    if (!active) return;
    setSignInError('');
    try {
      const { auth, authInstance } = await loadFirebase();
      await auth.signInWithPopup(authInstance, new auth.GoogleAuthProvider());
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (!CANCELLED.has(code)) setSignInError(SIGN_IN_ERRORS[code] ?? '登入失敗，請稍後再試');
    }
  };

  const signOutUser = async () => {
    if (!active) return;
    const { auth, authInstance } = await loadFirebase();
    await auth.signOut(authInstance);
  };

  return (
    <AuthContext.Provider value={{ user, loading, signInError, signInWithGoogle, signOutUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
