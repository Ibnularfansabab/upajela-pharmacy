import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase.js';
import { getCollectionDocs, saveCollectionDoc } from '../firestoreStore.js';

const COLLECTION = 'medicine_history';
const LOCAL_KEY = 'shabab_medicine_history';

const sortNewestFirst = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);

export async function insertMedicineHistory(entry) {
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, entry);
  return [saved];
}

export async function getMedicineHistory(medicineId) {
  if (!isFirebaseConfigured) {
    const rows = await getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
    return rows.filter((row) => row.medicineId === medicineId);
  }
  const q = query(collection(db, COLLECTION), where('medicineId', '==', medicineId));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return rows.sort(sortNewestFirst);
}

export async function getAllMedicineHistory() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}
