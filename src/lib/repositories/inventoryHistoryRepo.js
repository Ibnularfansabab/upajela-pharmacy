import { getCollectionDocs, saveCollectionDoc } from '../firestoreStore.js';

const COLLECTION = 'inventory_history';
const LOCAL_KEY = 'shabab_inventory_history';

const sortNewestFirst = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

export async function insertInventoryHistory(entry) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, entry);
  return [saved];
}

export async function getAllInventoryHistory() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}
