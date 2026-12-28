const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// These values aren't secrets by Firebase's own design — they identify the
// project, not grant access (that's Firestore Security Rules + Auth). A
// missing config just means this build/fork never set up cross-device sync;
// every consumer checks this flag first, so the app degrades to local-only.
export const isFirebaseConfigured = Object.values(firebaseConfig).every((v) => Boolean(v));

// The SDK is about half of this app's JavaScript, so it loads on its own after
// the page is up. Call only when isFirebaseConfigured.
async function load() {
  const [app, auth, firestore] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);
  const instance = app.initializeApp(firebaseConfig);
  return {
    auth,
    firestore,
    authInstance: auth.getAuth(instance),
    // Holding's optional fields (name, notes) are often undefined, which
    // Firestore otherwise rejects — failing the whole batch they're in.
    db: firestore.initializeFirestore(instance, { ignoreUndefinedProperties: true }),
  };
}

let loading: ReturnType<typeof load> | null = null;
export function loadFirebase(): ReturnType<typeof load> {
  loading ??= load().catch((err: unknown) => {
    loading = null; // e.g. offline: let the next call try again
    throw err;
  });
  return loading;
}
