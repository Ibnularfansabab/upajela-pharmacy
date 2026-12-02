import {
  deleteCollectionDoc,
  getCollectionDocs,
  saveCollectionDoc,
  saveManyCollectionDocs,
  subscribeCollection,
} from '../firestoreStore.js';

const COLLECTION = 'customers';
const LOCAL_KEY = 'shabab_customers';

export async function getAllCustomers() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY);
}

export function subscribeCustomers(onData, onError) {
  return subscribeCollection(COLLECTION, LOCAL_KEY, onData, null, onError);
}

export async function upsertCustomer(customer) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, customer);
  return [saved];
}

export async function upsertMany(customers) {
  return saveManyCollectionDocs(COLLECTION, LOCAL_KEY, customers);
}

export async function deleteCustomer(id) {
  return deleteCollectionDoc(COLLECTION, LOCAL_KEY, id);
}
