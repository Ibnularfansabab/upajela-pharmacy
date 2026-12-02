import { initializeApp, getApps } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

const isPlaceholder = (value) => !value || value.startsWith('your-') || value.includes('YOUR_');

export const isFirebaseConfigured = Boolean(
  !isPlaceholder(firebaseConfig.apiKey) &&
  !isPlaceholder(firebaseConfig.authDomain) &&
  !isPlaceholder(firebaseConfig.projectId) &&
  !isPlaceholder(firebaseConfig.appId)
);

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured) {
  app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
}

/**
 * Secondary Auth instance used by Admins to create Staff accounts without
 * signing out the current Admin session.
 */
export async function getSecondaryAuth() {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured.');
  }
  const existing = getApps().find((a) => a.name === 'secondary-admin-helper');
  const secondaryApp = existing || initializeApp(firebaseConfig, 'secondary-admin-helper');
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);
  return secondaryAuth;
}

/**
 * Recursively strips `undefined` properties so Firestore writes never fail on
 * optional fields.
 */
export function cleanForFirestore(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : cleanForFirestore(item)));
  }
  const result = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) {
      result[k] = cleanForFirestore(v);
    }
  }
  return result;
}

export { app, auth, db };
