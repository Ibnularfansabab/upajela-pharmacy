import { doc, getDoc } from 'firebase/firestore';
import { db, isFirebaseConfigured } from '../firebase.js';
import { getCollectionDocs, saveCollectionDoc } from '../firestoreStore.js';
import { readLocal } from '../localStore.js';

const COLLECTION = 'financial_reports';
const LOCAL_KEY = 'shabab_financial_reports';

const sortNewestFirst = (a, b) => String(b.reportDate || '').localeCompare(String(a.reportDate || ''));

export async function upsertFinancialReport(report) {
  const docId = report?.reportDate || report?.id;
  const saved = await saveCollectionDoc(COLLECTION, LOCAL_KEY, { ...report, id: docId });
  return [saved];
}

export async function getFinancialReportByDate(reportDate) {
  if (!isFirebaseConfigured) {
    const reports = readLocal(LOCAL_KEY, []);
    return reports.find((r) => r?.reportDate === reportDate || r?.id === reportDate) || null;
  }
  const snap = await getDoc(doc(db, COLLECTION, reportDate));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function getAllFinancialReports() {
  return getCollectionDocs(COLLECTION, LOCAL_KEY, sortNewestFirst);
}
