import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
} from 'firebase/firestore';
import { cleanForFirestore, db, isFirebaseConfigured } from './firebase.js';
import { nextNumericId, readLocal, upsertById, writeLocal } from './localStore.js';

const localListeners = new Map();

function notifyLocal(localKey, value) {
  const listeners = localListeners.get(localKey);
  if (!listeners) return;
  for (const cb of listeners) {
    try {
      cb(value);
    } catch (error) {
      console.error('Local subscriber error:', error);
    }
  }
}

export function writeLocalAndNotify(localKey, value) {
  writeLocal(localKey, value);
  notifyLocal(localKey, value);
}

export function upsertLocalAndNotify(localKey, incoming) {
  const next = upsertById(localKey, incoming);
  notifyLocal(localKey, next);
  return next;
}

export async function getCollectionDocs(collectionName, localKey, sortFn = null) {
  if (!isFirebaseConfigured) {
    const rows = readLocal(localKey, []);
    return sortFn ? [...rows].sort(sortFn) : rows;
  }

  const snap = await getDocs(collection(db, collectionName));
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return sortFn ? rows.sort(sortFn) : rows;
}

export function subscribeCollection(collectionName, localKey, onData, sortFn = null, onError = null) {
  if (!isFirebaseConfigured) {
    const emit = (rows) => {
      const list = Array.isArray(rows) ? rows : [];
      onData(sortFn ? [...list].sort(sortFn) : list);
    };
    emit(readLocal(localKey, []));
    const set = localListeners.get(localKey) || new Set();
    set.add(emit);
    localListeners.set(localKey, set);
    return () => {
      set.delete(emit);
    };
  }

  return onSnapshot(
    collection(db, collectionName),
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onData(sortFn ? rows.sort(sortFn) : rows);
    },
    (error) => {
      console.error(`Firestore listener error on ${collectionName}:`, error);
      onError?.(error);
    }
  );
}

export async function saveCollectionDoc(collectionName, localKey, item) {
  if (!item || typeof item !== 'object') return item;
  const existingLocal = !isFirebaseConfigured ? readLocal(localKey, []) : [];
  const docId = item.id !== undefined && item.id !== null && item.id !== ''
    ? String(item.id)
    : String(
        isFirebaseConfigured
          ? `${collectionName}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
          : nextNumericId(existingLocal)
      );
  const record = { ...item, id: docId };

  if (!isFirebaseConfigured) {
    upsertLocalAndNotify(localKey, record);
    return record;
  }

  await setDoc(doc(db, collectionName, docId), cleanForFirestore(record), { merge: true });
  return record;
}

export async function saveManyCollectionDocs(collectionName, localKey, items) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  if (!isFirebaseConfigured) {
    upsertLocalAndNotify(localKey, list);
    return list;
  }
  await Promise.all(list.map((item) => saveCollectionDoc(collectionName, localKey, item)));
  return list;
}

export async function deleteCollectionDoc(collectionName, localKey, id) {
  const docId = String(id);
  if (!isFirebaseConfigured) {
    const remaining = readLocal(localKey, []).filter((row) => String(row?.id) !== docId);
    writeLocalAndNotify(localKey, remaining);
    return;
  }
  await deleteDoc(doc(db, collectionName, docId));
}

export async function getSingleDoc(collectionName, docId, localKey, fallback = null) {
  if (!isFirebaseConfigured) {
    return readLocal(localKey, fallback);
  }
  const snap = await getDoc(doc(db, collectionName, docId));
  return snap.exists() ? snap.data() : fallback;
}

export function subscribeSingleDoc(collectionName, docId, localKey, fallback, onData, onError = null) {
  if (!isFirebaseConfigured) {
    const emit = (val) => onData(val ?? fallback);
    emit(readLocal(localKey, fallback));
    const set = localListeners.get(localKey) || new Set();
    set.add(emit);
    localListeners.set(localKey, set);
    return () => {
      set.delete(emit);
    };
  }

  return onSnapshot(
    doc(db, collectionName, docId),
    (snap) => {
      onData(snap.exists() ? snap.data() : fallback);
    },
    (error) => {
      console.error(`Firestore listener error on ${collectionName}/${docId}:`, error);
      onError?.(error);
    }
  );
}

export async function saveSingleDoc(collectionName, docId, localKey, payload) {
  if (!isFirebaseConfigured) {
    writeLocalAndNotify(localKey, payload);
    return payload;
  }
  await setDoc(doc(db, collectionName, docId), cleanForFirestore(payload), { merge: true });
  return payload;
}
