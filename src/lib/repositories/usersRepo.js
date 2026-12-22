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
import { readLocal, writeLocal } from '../localStore.js';

const LOCAL_SESSION_KEY = 'shabab_local_session';
const LOCAL_LOGGED_IN_KEY = 'shabab_logged_in';
const LOCAL_ROLE_KEY = 'shabab_role';
const LOCAL_USERS_KEY = 'shabab_local_users';
const INTERNAL_DOMAIN = 'upazilapharmacy.local';

const DEFAULT_LOCAL_USERS = [
  {
    uid: 'local-admin',
    name: 'Upazila Admin',
    username: 'admin',
    password: 'admin123',
    role: 'Admin',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    uid: 'local-staff',
    name: 'Counter Staff',
    username: 'staff',
    password: 'staff123',
    role: 'Staff',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

const localUserListeners = new Set();
let isBootstrappingAdmin = false;

function notifyLocalUsers(users) {
  for (const cb of localUserListeners) {
    try {
      cb(users);
    } catch (error) {
      console.error('Local users listener error:', error);
    }
  }
}

export function getLocalUsers() {
  const existing = readLocal(LOCAL_USERS_KEY, null);
  if (Array.isArray(existing) && existing.length > 0) {
    return existing;
  }
  writeLocal(LOCAL_USERS_KEY, DEFAULT_LOCAL_USERS);
  return DEFAULT_LOCAL_USERS;
}

export function toLoginEmail(identifier) {
  const clean = String(identifier || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const normalizedUsername = clean.replace(/[^a-z0-9._-]/g, '');
  return `${normalizedUsername}@${INTERNAL_DOMAIN}`;
}

export function extractUsername(identifier) {
  const clean = String(identifier || '').trim();
  if (!clean) return '';
  const atIndex = clean.indexOf('@');
  return atIndex > 0 ? clean.slice(0, atIndex) : clean;
}

export function authenticateLocalUser(username, password) {
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  const users = getLocalUsers();
  const matched = users.find(
    (u) => String(u.username || '').trim().toLowerCase() === cleanUser && u.password === cleanPass
  );

  if (!matched) {
    throw new Error('Invalid username or password.');
  }
  if (matched.active === false) {
    throw new Error('This account has been deactivated by an Admin.');
  }

  const session = {
    uid: matched.uid,
    username: matched.username,
    email: `${matched.username}@${INTERNAL_DOMAIN}`,
    name: matched.name || matched.username,
    role: matched.role === 'Admin' ? 'Admin' : 'Staff',
    isLocalPreview: true,
  };
  writeLocal(LOCAL_SESSION_KEY, session);
  localStorage.setItem(LOCAL_LOGGED_IN_KEY, 'true');
  localStorage.setItem(LOCAL_ROLE_KEY, session.role);
  return session;
}

export function subscribeAuthSession(onSession, onAuthError) {
  if (!isFirebaseConfigured) {
    const loggedIn = localStorage.getItem(LOCAL_LOGGED_IN_KEY) === 'true';
    const storedSession = readLocal(LOCAL_SESSION_KEY, null);
    if (loggedIn && storedSession) {
      onSession(storedSession);
    } else if (loggedIn) {
      const role = localStorage.getItem(LOCAL_ROLE_KEY) || 'Staff';
      onSession({
        uid: role === 'Admin' ? 'local-admin' : 'local-staff',
        username: role === 'Admin' ? 'admin' : 'staff',
        email: `${role.toLowerCase()}@${INTERNAL_DOMAIN}`,
        name: role,
        role,
        isLocalPreview: true,
      });
    } else {
      onSession(null);
    }
    return () => {};
  }

  let unsubUserDoc = null;

  const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
    if (unsubUserDoc) {
      unsubUserDoc();
      unsubUserDoc = null;
    }

    if (!firebaseUser) {
      onSession(null);
      return;
    }

    const emitProfile = async (profile) => {
      if (profile?.active === false) {
        await signOut(auth);
        onAuthError?.('This account has been deactivated by an Admin.');
        onSession(null);
        return;
      }
      onSession({
        uid: firebaseUser.uid,
        username: profile.username || extractUsername(firebaseUser.email),
        email: firebaseUser.email || profile.email || '',
        name: profile.name || profile.username || firebaseUser.email || 'User',
        role: profile.role === 'Admin' ? 'Admin' : 'Staff',
      });
    };

    try {
      const userRef = doc(db, 'users', firebaseUser.uid);

      if (isBootstrappingAdmin) {
        unsubUserDoc = onSnapshot(userRef, (snap) => {
          if (snap.exists()) {
            emitProfile(snap.data()).catch(console.error);
          }
        });
        return;
      }

      const userSnap = await getDoc(userRef);

      if (userSnap.exists()) {
        await emitProfile(userSnap.data());
        unsubUserDoc = onSnapshot(userRef, (snap) => {
          if (!snap.exists()) {
            signOut(auth).catch(() => {});
            onSession(null);
            return;
          }
          emitProfile(snap.data()).catch(console.error);
        });
        return;
      }

      const bootstrapRef = doc(db, 'settings', 'bootstrap');
      const bootstrapSnap = await getDoc(bootstrapRef);

      if (!bootstrapSnap.exists()) {
        const profile = {
          uid: firebaseUser.uid,
          username: extractUsername(firebaseUser.email) || 'admin',
          email: firebaseUser.email || '',
          name: firebaseUser.displayName || extractUsername(firebaseUser.email) || 'Admin',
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
        await emitProfile(profile);
        unsubUserDoc = onSnapshot(userRef, (snap) => {
          if (snap.exists()) emitProfile(snap.data()).catch(console.error);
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

  return () => {
    if (unsubUserDoc) unsubUserDoc();
    unsubAuth();
  };
}

export async function checkNeedsInitialSetup() {
  if (!isFirebaseConfigured) return false;
  try {
    const snap = await getDoc(doc(db, 'settings', 'bootstrap'));
    return !snap.exists();
  } catch {
    return false;
  }
}

export async function signInWithCredentials(usernameOrEmail, password) {
  if (!isFirebaseConfigured) {
    return authenticateLocalUser(usernameOrEmail, password);
  }
  const email = toLoginEmail(usernameOrEmail);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function registerFirstAdmin({ name, username, password }) {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured.');
  }
  const email = toLoginEmail(username);
  const cleanRaw = String(username || '').trim().toLowerCase();
  const cleanUsername = cleanRaw.includes('@') ? cleanRaw : extractUsername(cleanRaw).toLowerCase();
  isBootstrappingAdmin = true;

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    const profile = {
      uid,
      name: name.trim() || cleanUsername,
      username: cleanUsername,
      email,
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
  } finally {
    isBootstrappingAdmin = false;
  }
}

export async function createPharmacyUser({ name, username, password, role = 'Staff' }) {
  const cleanRaw = String(username || '').trim().toLowerCase();
  const cleanUsername = cleanRaw.includes('@') ? cleanRaw : extractUsername(cleanRaw).toLowerCase();
  if (!cleanUsername) {
    throw new Error('Please enter a valid username.');
  }

  if (!isFirebaseConfigured) {
    const users = getLocalUsers();
    if (users.some((u) => String(u.username || '').toLowerCase() === cleanUsername)) {
      throw new Error('This username already exists.');
    }
    const profile = {
      uid: `local-${Date.now()}`,
      name: name.trim() || cleanUsername,
      username: cleanUsername,
      password,
      role: role === 'Admin' ? 'Admin' : 'Staff',
      active: true,
      createdAt: new Date().toISOString(),
    };
    const next = [...users, profile];
    writeLocal(LOCAL_USERS_KEY, next);
    notifyLocalUsers(next);
    return profile;
  }

  const email = toLoginEmail(username);
  const secondaryAuth = await getSecondaryAuth();
  const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  const newUid = cred.user.uid;
  await signOut(secondaryAuth).catch(() => {});

  const profile = {
    uid: newUid,
    name: name.trim() || cleanUsername,
    username: cleanUsername,
    email,
    role: role === 'Admin' ? 'Admin' : 'Staff',
    active: true,
    createdAt: new Date().toISOString(),
  };

  await setDoc(doc(db, 'users', newUid), cleanForFirestore(profile));
  return profile;
}

export function subscribePharmacyUsers(onData, onError) {
  if (!isFirebaseConfigured) {
    onData(getLocalUsers());
    localUserListeners.add(onData);
    return () => {
      localUserListeners.delete(onData);
    };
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
  if (!isFirebaseConfigured) {
    const users = getLocalUsers();
    const next = users.map((u) => (u.uid === uid ? { ...u, ...updates } : u));
    writeLocal(LOCAL_USERS_KEY, next);
    notifyLocalUsers(next);
    return;
  }
  await setDoc(doc(db, 'users', uid), cleanForFirestore(updates), { merge: true });
}

export async function signOutSession() {
  if (!isFirebaseConfigured) {
    localStorage.removeItem(LOCAL_LOGGED_IN_KEY);
    localStorage.removeItem(LOCAL_SESSION_KEY);
    return;
  }
  await signOut(auth);
}
