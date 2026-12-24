import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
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

const DEFAULT_ADMIN_USERNAME = 'admin';
const DEFAULT_ADMIN_PASSWORD = 'admin123';
const DEFAULT_ADMIN_EMAIL = `${DEFAULT_ADMIN_USERNAME}@${INTERNAL_DOMAIN}`;

const DEFAULT_LOCAL_USERS = [
  {
    uid: 'local-admin',
    name: 'Upazila Admin',
    username: DEFAULT_ADMIN_USERNAME,
    password: DEFAULT_ADMIN_PASSWORD,
    role: 'Admin',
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
    const filtered = existing.filter((u) => u && u.uid !== 'local-staff');
    if (filtered.length !== existing.length) {
      writeLocal(LOCAL_USERS_KEY, filtered.length > 0 ? filtered : DEFAULT_LOCAL_USERS);
    }
    return filtered.length > 0 ? filtered : DEFAULT_LOCAL_USERS;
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
      const userEmail = String(firebaseUser.email || '').trim().toLowerCase();

      if (!bootstrapSnap.exists() && userEmail === DEFAULT_ADMIN_EMAIL) {
        const profile = {
          uid: firebaseUser.uid,
          username: DEFAULT_ADMIN_USERNAME,
          email: DEFAULT_ADMIN_EMAIL,
          name: 'Upazila Admin',
          role: 'Admin',
          active: true,
          createdAt: new Date().toISOString(),
        };
        await runTransaction(db, async (tx) => {
          const check = await tx.get(bootstrapRef);
          if (check.exists()) {
            throw new Error('Default Admin is already initialized.');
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
      onAuthError?.('Account not registered for this pharmacy. Ask the Admin to add your Staff account.');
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

async function provisionDefaultFirebaseAdmin() {
  isBootstrappingAdmin = true;
  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      DEFAULT_ADMIN_EMAIL,
      DEFAULT_ADMIN_PASSWORD
    );
    const uid = cred.user.uid;
    const profile = {
      uid,
      name: 'Upazila Admin',
      username: DEFAULT_ADMIN_USERNAME,
      email: DEFAULT_ADMIN_EMAIL,
      role: 'Admin',
      active: true,
      createdAt: new Date().toISOString(),
    };

    try {
      await runTransaction(db, async (tx) => {
        const bootstrapRef = doc(db, 'settings', 'bootstrap');
        const check = await tx.get(bootstrapRef);
        if (check.exists()) {
          throw new Error('Default Admin account already exists.');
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

    return cred.user;
  } finally {
    isBootstrappingAdmin = false;
  }
}

export async function signInWithCredentials(usernameOrEmail, password) {
  if (!isFirebaseConfigured) {
    return authenticateLocalUser(usernameOrEmail, password);
  }

  const rawInput = String(usernameOrEmail || '').trim().toLowerCase();
  const cleanInput = rawInput.includes('@')
    ? rawInput
    : rawInput.replace(/[^a-z0-9._-]/g, '');

  let email = toLoginEmail(usernameOrEmail);

  try {
    const adminLoginSnap = await getDoc(doc(db, 'settings', 'admin_login'));
    if (adminLoginSnap.exists()) {
      const adminAlias = adminLoginSnap.data() || {};
      const activeAdminUsername = String(adminAlias.username || '').trim().toLowerCase();
      const activeAdminEmail = String(adminAlias.authEmail || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
      if (cleanInput && (cleanInput === activeAdminUsername || rawInput === activeAdminEmail)) {
        email = activeAdminEmail;
      } else if (
        cleanInput === DEFAULT_ADMIN_USERNAME &&
        activeAdminUsername &&
        activeAdminUsername !== DEFAULT_ADMIN_USERNAME
      ) {
        throw new Error('Invalid username or password.');
      }
    }
  } catch (lookupErr) {
    if (lookupErr?.message === 'Invalid username or password.') {
      throw lookupErr;
    }
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    return cred.user;
  } catch (err) {
    const code = err?.code || '';
    const isDefaultAdminAttempt =
      email === DEFAULT_ADMIN_EMAIL && String(password || '') === DEFAULT_ADMIN_PASSWORD;
    const canProvisionDefaultAdmin =
      isDefaultAdminAttempt &&
      (code === 'auth/user-not-found' || code === 'auth/invalid-credential');

    if (canProvisionDefaultAdmin) {
      const bootstrapSnap = await getDoc(doc(db, 'settings', 'bootstrap'));
      if (!bootstrapSnap.exists()) {
        return provisionDefaultFirebaseAdmin();
      }
    }
    throw err;
  }
}

export async function createPharmacyUser({ name, username, password, role = 'Staff' }) {
  if (role === 'Admin') {
    throw new Error('Admin accounts cannot be created.');
  }

  const cleanRaw = String(username || '').trim().toLowerCase();
  const cleanUsername = cleanRaw.includes('@') ? cleanRaw : extractUsername(cleanRaw).toLowerCase();
  if (!cleanUsername) {
    throw new Error('Please enter a valid username.');
  }
  if (cleanUsername === DEFAULT_ADMIN_USERNAME) {
    throw new Error('The default admin username is reserved.');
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
      role: 'Staff',
      active: true,
      createdAt: new Date().toISOString(),
    };
    const next = [...users, profile];
    writeLocal(LOCAL_USERS_KEY, next);
    notifyLocalUsers(next);
    return profile;
  }

  const usersSnap = await getDocs(collection(db, 'users'));
  const usernameTaken = usersSnap.docs.some(
    (d) => String(d.data()?.username || '').trim().toLowerCase() === cleanUsername
  );
  if (usernameTaken) {
    throw new Error('This username already exists.');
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
    role: 'Staff',
    active: true,
    createdAt: new Date().toISOString(),
  };

  await setDoc(doc(db, 'users', newUid), cleanForFirestore(profile));
  return profile;
}

export async function updateAdminCredentials({ uid, currentPassword, newUsername, newPassword = '' }) {
  const cleanRaw = String(newUsername || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(cleanRaw)) {
    throw new Error('Username must be 3-32 characters (letters, numbers, dot, underscore, or hyphen).');
  }
  if (!currentPassword) {
    throw new Error('Please enter your current password to save changes.');
  }
  if (newPassword && newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  if (!isFirebaseConfigured) {
    const users = getLocalUsers();
    const adminUser = users.find((u) => (uid ? u.uid === uid : u.role === 'Admin'));
    if (!adminUser || adminUser.role !== 'Admin') {
      throw new Error('Admin account not found.');
    }
    if (adminUser.password !== currentPassword) {
      throw new Error('Current password is incorrect.');
    }
    const duplicate = users.some(
      (u) => u.uid !== adminUser.uid && String(u.username || '').trim().toLowerCase() === cleanRaw
    );
    if (duplicate) {
      throw new Error('This username is already in use by another account.');
    }

    const updatedUser = {
      ...adminUser,
      username: cleanRaw,
      password: newPassword || adminUser.password,
      updatedAt: new Date().toISOString(),
    };
    const nextUsers = users.map((u) => (u.uid === adminUser.uid ? updatedUser : u));
    writeLocal(LOCAL_USERS_KEY, nextUsers);
    notifyLocalUsers(nextUsers);

    const updatedSession = {
      uid: updatedUser.uid,
      username: updatedUser.username,
      email: `${updatedUser.username}@${INTERNAL_DOMAIN}`,
      name: updatedUser.name || updatedUser.username,
      role: 'Admin',
      isLocalPreview: true,
    };
    writeLocal(LOCAL_SESSION_KEY, updatedSession);
    return updatedSession;
  }

  const firebaseUser = auth.currentUser;
  if (!firebaseUser) {
    throw new Error('No active authenticated Admin session.');
  }

  try {
    const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
    await reauthenticateWithCredential(firebaseUser, credential);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('Current password is incorrect.');
    }
    throw err;
  }

  const usersSnap = await getDocs(collection(db, 'users'));
  const duplicate = usersSnap.docs.some(
    (d) => d.id !== firebaseUser.uid && String(d.data()?.username || '').trim().toLowerCase() === cleanRaw
  );
  if (duplicate) {
    throw new Error('This username is already in use by another account.');
  }

  if (newPassword) {
    await updatePassword(firebaseUser, newPassword);
  }

  const nowIso = new Date().toISOString();
  await Promise.all([
    setDoc(
      doc(db, 'users', firebaseUser.uid),
      cleanForFirestore({ username: cleanRaw, updatedAt: nowIso }),
      { merge: true }
    ),
    setDoc(
      doc(db, 'settings', 'admin_login'),
      cleanForFirestore({
        username: cleanRaw,
        authEmail: firebaseUser.email,
        adminUid: firebaseUser.uid,
        updatedAt: nowIso,
      })
    ),
  ]);

  return {
    uid: firebaseUser.uid,
    username: cleanRaw,
    email: firebaseUser.email || '',
    name: firebaseUser.displayName || cleanRaw,
    role: 'Admin',
  };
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
  if (updates && 'role' in updates) {
    throw new Error('User roles cannot be elevated to Admin.');
  }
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
