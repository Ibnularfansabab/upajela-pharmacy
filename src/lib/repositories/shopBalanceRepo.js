import { getSingleDoc, saveSingleDoc, subscribeSingleDoc } from '../firestoreStore.js';

const COLLECTION = 'settings';
const DOC_ID = 'shop_balance';
const LOCAL_KEY = 'shabab_shop_balance';

export async function getShopBalance() {
  const data = await getSingleDoc(COLLECTION, DOC_ID, LOCAL_KEY, { value: 0 });
  return Number(typeof data === 'number' ? data : data?.value || 0);
}

export function subscribeShopBalance(onData, onError) {
  return subscribeSingleDoc(
    COLLECTION,
    DOC_ID,
    LOCAL_KEY,
    { value: 0 },
    (data) => onData(Number(typeof data === 'number' ? data : data?.value || 0)),
    onError
  );
}

export async function setShopBalance(value) {
  const numeric = Number(value || 0);
  const safe = Number.isFinite(numeric) ? Number(numeric.toFixed(2)) : 0;
  await saveSingleDoc(COLLECTION, DOC_ID, LOCAL_KEY, { id: DOC_ID, value: safe });
}
