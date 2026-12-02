import {
  deleteCollectionDoc,
  getCollectionDocs,
  saveCollectionDoc,
  saveManyCollectionDocs,
  subscribeCollection,
} from '../firestoreStore.js';

const COLLECTION = 'companies';
const LOCAL_KEY = 'shabab_companies';
const TX_COLLECTION = 'company_transactions';
const TX_LOCAL_KEY = 'shabab_company_transactions';

const sortNewestFirst = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

export async function getAllCompanies() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY);
}

export function subscribeCompanies(onData, onError) {
  return subscribeCollection(COLLECTION, LOCAL_KEY, onData, null, onError);
}

export async function upsertCompany(company) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, company);
  return [saved];
}

export async function upsertMany(companies) {
  return saveManyCollectionDocs(COLLECTION, LOCAL_KEY, companies);
}

export async function deleteCompany(id) {
  return deleteCollectionDoc(COLLECTION, LOCAL_KEY, id);
}

export async function getAllCompanyTransactions() {
  return getCollectionDocs(TX_COLLECTION, TX_LOCAL_KEY, sortNewestFirst);
}

export async function insertCompanyTransaction(entry) {
  const saved = await saveCollectionDoc(TX_COLLECTION, TX_LOCAL_KEY, entry);
  return [saved];
}
