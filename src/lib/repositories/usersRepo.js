import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  cleanForFirestore,
  db,
  getSecondaryAuth,
  isFirebaseConfigured,
} from '../firebase.js';

const LOCAL_LOGGED_IN_KEY = 'shabab_logged_in';
const LOCAL_ROLE_KEY = 'shabab_role';

export function subscribeAuthSession(onSession, onAuthError) {
  if (!isFirebaseConfigured) {
    const loggedIn = localStorage.getItem(LOCAL_LOGGED_IN_KEY) === 'true';
    const role = localStorage.getItem(LOCAL_ROLE_KEY) || 'Staff';
    onSession(
      loggedIn
        ? { uid: 'local-user', email: 'local@preview', name: role, role, isLocalPreview: true }
        : null
    );
    return () => {};
  }

  return onAuthStateChanged(auth, async (firebaseUser) => {
    if (!firebaseUser) {
      onSession(null);
      return;
    }

    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        const profile = userSnap.data();
        if (profile?.active === false) {
          await signOut(auth);
          onAuthError?.('This account has been deactivated by an Admin.');
          onSession(null);
          return;
        }
        onSession({
          uid: firebaseUser.uid,
          email: firebaseUser.email || profile.email || '',
          name: profile.name || firebaseUser.email || 'User',
          role: profile.role === 'Admin' ? 'Admin' : 'Staff',
        });
        return;
      }

      // If no user doc exists yet and bootstrap hasn't run (e.g. first user created in Console),
      // promote this first authenticated user to Admin once.
      const bootstrapRef = doc(db, 'settings', 'bootstrap');
      const bootstrapSnap = await getDoc(bootstrapRef);

      if (!bootstrapSnap.exists()) {
        const profile = {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          name: firebaseUser.displayName || firebaseUser.email || 'Admin',
          role: 'Admin',
          active: true,
          createdAt: new Date().toISOString(),
        };
        await runTransaction(db, async (tx) => {
          const check = await tx.get(bootstrapRef);
          if (check.exists()) {
            throw new Error('Pharmacy already initialized.');
          }
          tx.set(bootstrapRef, {
            initializedAt: new Date().toISOString(),
            adminUid: firebaseUser.uid,
          });
          tx.set(userRef, cleanForFirestore(profile));
        });
        onSession({
          uid: profile.uid,
          email: profile.email,
          name: profile.name,
          role: 'Admin',
        });
        return;
      }

      await signOut(auth);
      onAuthError?.('Account not registered for this pharmacy. Ask an Admin to add your user.');
      onSession(null);
    } catch (error) {
      console.error('Failed to resolve Firebase user profile:', error);
      onAuthError?.(error?.message || 'Failed to verify user account.');
      onSession(null);
    }
  });
}

export async function checkNeedsInitialSetup() {
  if (!isFirebaseConfigured) return false;
  try {
    const snap = await getDoc(doc(db, 'settings', 'bootstrap'));
    return !snap.exists();
  } catch {
    // If rules deny unauthenticated reads on settings/bootstrap, fallback gracefully
    return false;
  }
}

export async function signInWithEmail(email, password) {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured.');
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function registerFirstAdmin({ name, email, password }) {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured.');
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const uid = cred.user.uid;
  const profile = {
    uid,
    name: name.trim() || email.trim(),
    email: email.trim(),
    role: 'Admin',
    active: true,
    createdAt: new Date().toISOString(),
  };

  try {
    await runTransaction(db, async (tx) => {
      const bootstrapRef = doc(db, 'settings', 'bootstrap');
      const check = await tx.get(bootstrapRef);
      if (check.exists()) {
        throw new Error('An Admin account is already set up. Please sign in instead.');
      }
      tx.set(bootstrapRef, {
        initializedAt: new Date().toISOString(),
        adminUid: uid,
      });
      tx.set(doc(db, 'users', uid), cleanForFirestore(profile));
    });
  } catch (error) {
    await signOut(auth).catch(() => {});
    throw error;
  }

  return profile;
}

export async function createPharmacyUser({ name, email, password, role = 'Staff' }) {
  if (!isFirebaseConfigured) {
    throw new Error('User creation requires Firebase to be configured.');
  }
  const secondaryAuth = await getSecondaryAuth();
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email.trim(), password);
  const newUid = cred.user.uid;
  await signOut(secondaryAuth).catch(() => {});

  const profile = {
    uid: newUid,
    name: name.trim() || email.trim(),
    email: email.trim(),
    role: role === 'Admin' ? 'Admin' : 'Staff',
    active: true,
    createdAt: new Date().toISOString(),
  };

  await setDoc(doc(db, 'users', newUid), cleanForFirestore(profile));
  return profile;
}

export function subscribePharmacyUsers(onData, onError) {
  if (!isFirebaseConfigured) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const users = snap.docs
        .map((d) => ({ uid: d.id, ...d.data() }))
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      onData(users);
    },
    (error) => {
      console.error('Failed to subscribe to users:', error);
      onError?.(error);
    }
  );
}

export async function updatePharmacyUser(uid, updates) {
  if (!isFirebaseConfigured) return;
  await setDoc(doc(db, 'users', uid), cleanForFirestore(updates), { merge: true });
}

export async function signOutSession() {
  if (!isFirebaseConfigured) {
    localStorage.removeItem(LOCAL_LOGGED_IN_KEY);
    return;
  }
  await signOut(auth);
}
