import { insertMedicineHistory, getMedicineHistory as fetchMedicineHistory } from '../lib/repositories/medicineHistoryRepo.js';

const now = () => new Date().toISOString();

export const loadMedicineHistory = () => [];

export const addMedicineHistoryRecord = (record, currentUserRole) => {
  const entry = {
    createdAt: now(),
    updatedBy: currentUserRole || 'Staff',
    ...record,
  };
  insertMedicineHistory(entry).catch(console.error);
  return entry;
};

export const getMedicineHistory = async (medicineId) => {
  return fetchMedicineHistory(medicineId);
};
