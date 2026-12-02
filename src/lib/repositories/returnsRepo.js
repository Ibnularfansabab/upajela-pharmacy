import {
  getCollectionDocs,
  saveCollectionDoc,
  saveManyCollectionDocs,
  subscribeCollection,
} from '../firestoreStore.js';

const COLLECTION = 'returns';
const LOCAL_KEY = 'shabab_returns';

const sortNewestFirst = (a, b) => new Date(b.returnDate || 0) - new Date(a.returnDate || 0);

export async function getAllReturns() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}

export function subscribeReturns(onData, onError) {
  return subscribeCollection(COLLECTION, LOCAL_KEY, onData, sortNewestFirst, onError);
}

export async function insertReturn(record) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, record);
  return [saved];
}

export async function upsertMany(returns) {
  return saveManyCollectionDocs(COLLECTION, LOCAL_KEY, returns);
}
