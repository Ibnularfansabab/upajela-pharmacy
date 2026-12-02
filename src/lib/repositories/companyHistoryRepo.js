import { getCollectionDocs, saveCollectionDoc } from '../firestoreStore.js';

const COLLECTION = 'company_history';
const LOCAL_KEY = 'shabab_company_history';

const sortNewestFirst = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

export async function insertCompanyHistory(entry) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, entry);
  return [saved];
}

export async function getAllCompanyHistory() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}
