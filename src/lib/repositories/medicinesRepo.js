import {
  deleteCollectionDoc,
  getCollectionDocs,
  saveCollectionDoc,
  saveManyCollectionDocs,
  subscribeCollection,
} from '../firestoreStore.js';

const COLLECTION = 'medicines';
const LOCAL_KEY = 'shabab_medicines';

export async function getAllMedicines() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY);
}

export function subscribeMedicines(onData, onError) {
  return subscribeCollection(COLLECTION, LOCAL_KEY, onData, null, onError);
}

export async function upsertMedicine(medicine) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, medicine);
  return [saved];
}

export async function upsertMany(medicines) {
  return saveManyCollectionDocs(COLLECTION, LOCAL_KEY, medicines);
}

export async function deleteMedicine(id) {
  return deleteCollectionDoc(COLLECTION, LOCAL_KEY, id);
}
