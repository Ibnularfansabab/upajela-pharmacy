import {
  getCollectionDocs,
  saveCollectionDoc,
  saveManyCollectionDocs,
  subscribeCollection,
} from '../firestoreStore.js';

const COLLECTION = 'transactions';
const LOCAL_KEY = 'shabab_transactions';

const sortNewestFirst = (a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0);

export async function getAllTransactions() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}

export function subscribeTransactions(onData, onError) {
  return subscribeCollection(COLLECTION, LOCAL_KEY, onData, sortNewestFirst, onError);
}

export async function insertTransaction(transaction) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, transaction);
  return [saved];
}

export async function upsertMany(transactions) {
  return saveManyCollectionDocs(COLLECTION, LOCAL_KEY, transactions);
}
