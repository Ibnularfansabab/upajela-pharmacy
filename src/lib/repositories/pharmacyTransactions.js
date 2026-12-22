import { doc, runTransaction } from 'firebase/firestore';
import { cleanForFirestore, db, isFirebaseConfigured } from '../firebase.js';
import { upsertLocalAndNotify, writeLocalAndNotify } from '../firestoreStore.js';
import { readLocal } from '../localStore.js';

/**
 * Atomically deducts medicine stock, records the transaction, updates customer
 * balance/history (creating the customer if new), and increments shop balance.
 */
export async function commitPosSaleAtomic({
  transaction,
  customerId,
  newCustomer,
  saleSummary,
  applyMedicineSale,
  applyCustomerSale,
}) {
  const medIds = [...new Set((transaction.items || []).map((i) => i.medicineId || i.id).filter(Boolean))];
  const cashDelta = customerId
    ? Number(saleSummary?.cashAmount || 0)
    : Number(Math.min(Number(transaction?.cashReceived || 0), Number(transaction?.total || 0)) || 0);

  if (!isFirebaseConfigured) {
    const allMeds = readLocal('shabab_medicines', []);
    const historyEvents = [];
    const nextMeds = allMeds.map((med) => {
      if (!medIds.includes(med.id)) return med;
      const lines = (transaction.items || []).filter((i) => (i.medicineId || i.id) === med.id);
      const { nextMedicine, logs } = applyMedicineSale(med, lines);
      historyEvents.push(...logs);
      return nextMedicine;
    });
    writeLocalAndNotify('shabab_medicines', nextMeds);
    upsertLocalAndNotify('shabab_transactions', transaction);

    if (customerId && saleSummary) {
      const allCustomers = readLocal('shabab_customers', []);
      const baseCustomers = newCustomer && !allCustomers.some((c) => c.id === customerId)
        ? [newCustomer, ...allCustomers]
        : allCustomers;
      const nextCustomers = baseCustomers.map((c) => (c.id === customerId ? applyCustomerSale(c, saleSummary) : c));
      writeLocalAndNotify('shabab_customers', nextCustomers);
    }

    if (cashDelta > 0) {
      const balData = readLocal('shabab_shop_balance', { value: 0 });
      const current = Number(typeof balData === 'number' ? balData : balData?.value || 0);
      const next = Number((current + cashDelta).toFixed(2));
      writeLocalAndNotify('shabab_shop_balance', { id: 'shop_balance', value: next });
    }
    return { historyEvents };
  }

  const historyEvents = [];
  await runTransaction(db, async (fsTx) => {
    const medSnaps = await Promise.all(medIds.map((id) => fsTx.get(doc(db, 'medicines', String(id)))));
    const customerRef = customerId ? doc(db, 'customers', String(customerId)) : null;
    const customerSnap = customerRef && !newCustomer ? await fsTx.get(customerRef) : null;
    const balanceRef = doc(db, 'settings', 'shop_balance');
    const balanceSnap = cashDelta > 0 ? await fsTx.get(balanceRef) : null;

    const updatedMeds = [];
    for (const snap of medSnaps) {
      if (!snap.exists()) continue;
      const med = { id: snap.id, ...snap.data() };
      const lines = (transaction.items || []).filter((i) => (i.medicineId || i.id) === med.id);
      const { nextMedicine, logs } = applyMedicineSale(med, lines);
      historyEvents.push(...logs);
      updatedMeds.push({ ref: snap.ref, data: nextMedicine });
    }

    let nextCustomer = null;
    if (customerRef && saleSummary) {
      const baseCustomer = newCustomer || (customerSnap?.exists() ? { id: customerSnap.id, ...customerSnap.data() } : null);
      if (baseCustomer) {
        nextCustomer = applyCustomerSale(baseCustomer, saleSummary);
      }
    }

    for (const entry of updatedMeds) {
      fsTx.set(entry.ref, cleanForFirestore(entry.data), { merge: true });
    }
    fsTx.set(doc(db, 'transactions', String(transaction.id)), cleanForFirestore(transaction));
    if (customerRef && nextCustomer) {
      fsTx.set(customerRef, cleanForFirestore(nextCustomer), { merge: true });
    }
    if (balanceSnap) {
      const current = Number(balanceSnap.exists() ? balanceSnap.data()?.value || 0 : 0);
      const next = Number((current + cashDelta).toFixed(2));
      fsTx.set(balanceRef, { id: 'shop_balance', value: next }, { merge: true });
    }
  });

  return { historyEvents };
}

/**
 * Atomically records a customer due payment and updates shop balance.
 * `applyPayment` may return either an updated customer object or `{ updatedCustomer, shopBalanceDelta }`.
 */
export async function commitCustomerPaymentAtomic({
  customerId,
  shopBalanceDelta = 0,
  applyPayment,
}) {
  if (!isFirebaseConfigured) {
    const customers = readLocal('shabab_customers', []);
    let resolvedDelta = Number(shopBalanceDelta || 0);
    const nextCustomers = customers.map((c) => {
      if (c.id !== customerId) return c;
      const res = applyPayment(c);
      if (res && res.updatedCustomer) {
        resolvedDelta = Number(res.shopBalanceDelta ?? resolvedDelta);
        return res.updatedCustomer;
      }
      return res;
    });
    writeLocalAndNotify('shabab_customers', nextCustomers);

    if (resolvedDelta !== 0) {
      const balData = readLocal('shabab_shop_balance', { value: 0 });
      const current = Number(typeof balData === 'number' ? balData : balData?.value || 0);
      const next = Number((current + resolvedDelta).toFixed(2));
      writeLocalAndNotify('shabab_shop_balance', { id: 'shop_balance', value: next });
    }
    return;
  }

  await runTransaction(db, async (fsTx) => {
    const customerRef = doc(db, 'customers', String(customerId));
    const customerSnap = await fsTx.get(customerRef);
    if (!customerSnap.exists()) throw new Error('Customer not found.');

    const res = applyPayment({ id: customerSnap.id, ...customerSnap.data() });
    const updated = res && res.updatedCustomer ? res.updatedCustomer : res;
    const resolvedDelta = res && res.updatedCustomer
      ? Number(res.shopBalanceDelta ?? shopBalanceDelta)
      : Number(shopBalanceDelta || 0);

    const balanceRef = doc(db, 'settings', 'shop_balance');
    const balanceSnap = resolvedDelta !== 0 ? await fsTx.get(balanceRef) : null;

    fsTx.set(customerRef, cleanForFirestore(updated), { merge: true });

    if (balanceSnap) {
      const current = Number(balanceSnap.exists() ? balanceSnap.data()?.value || 0 : 0);
      const next = Number((current + resolvedDelta).toFixed(2));
      fsTx.set(balanceRef, { id: 'shop_balance', value: next }, { merge: true });
    }
  });
}

const getItemReturnKey = (item) => `${item.medicineId || item.id}::${Number(item.batchNumber || 0)}`;

/**
 * Atomically records returns, restores medicine batch stock, adjusts customer
 * due/refund/history (including cash sales), and updates shop balance.
 */
export async function commitReturnAtomic({
  returnRecords,
  originalTransaction,
  returnItems,
  applyMedicineReturn,
  applyCustomerReturn,
}) {
  const medIds = [...new Set((returnItems || []).map((i) => i.medicineId).filter(Boolean))];
  const customerId = originalTransaction?.customer?.id || null;
  const totalRefund = returnRecords.reduce((sum, r) => sum + Number(r.refundAmount || 0), 0);

  if (!isFirebaseConfigured) {
    const existingReturns = readLocal('shabab_returns', []);
    for (const r of returnItems || []) {
      const origItem = (originalTransaction?.items || []).find(
        (i) => (i.medicineId || i.id) === r.medicineId && Number(i.batchNumber || 0) === Number(r.batchNumber || 0)
      );
      const soldQty = Number(origItem?.quantity || 0);
      const alreadyReturned = existingReturns
        .filter((er) => er.originalInvoiceId === originalTransaction?.id && er.medicineId === r.medicineId && Number(er.batchNumber || 0) === Number(r.batchNumber || 0))
        .reduce((sum, er) => sum + Number(er.returnQuantity || 0), 0);
      if (soldQty > 0 && alreadyReturned + Number(r.quantity || 0) > soldQty) {
        throw new Error(`Return quantity exceeds remaining sold quantity for ${origItem?.name || r.medicineId}.`);
      }
    }

    const allMeds = readLocal('shabab_medicines', []);
    const nextMeds = allMeds.map((med) => {
      if (!medIds.includes(med.id)) return med;
      return applyMedicineReturn(med, returnItems.filter((r) => r.medicineId === med.id));
    });
    writeLocalAndNotify('shabab_medicines', nextMeds);
    upsertLocalAndNotify('shabab_returns', returnRecords);

    let shopBalanceDelta = 0;
    let nextCustomers = readLocal('shabab_customers', []);
    let customerMatched = false;
    if (totalRefund > 0) {
      if (customerId) {
        nextCustomers = nextCustomers.map((c) => {
          if (c.id !== customerId) return c;
          customerMatched = true;
          const res = applyCustomerReturn(c);
          shopBalanceDelta += Number(res.shopBalanceDelta || 0);
          return res.updatedCustomer;
        });
        if (customerMatched) {
          writeLocalAndNotify('shabab_customers', nextCustomers);
        }
      }
      if (!customerId || !customerMatched) {
        shopBalanceDelta -= totalRefund;
      }
    }

    if (shopBalanceDelta !== 0) {
      const balData = readLocal('shabab_shop_balance', { value: 0 });
      const current = Number(typeof balData === 'number' ? balData : balData?.value || 0);
      const next = Number((current + shopBalanceDelta).toFixed(2));
      writeLocalAndNotify('shabab_shop_balance', { id: 'shop_balance', value: next });
    }

    return { updatedMedicines: nextMeds, updatedCustomers: nextCustomers };
  }

  let resultMedicines = [];
  let resultCustomers = [];

  await runTransaction(db, async (fsTx) => {
    const medSnaps = await Promise.all(medIds.map((id) => fsTx.get(doc(db, 'medicines', String(id)))));
    const txRef = originalTransaction?.id ? doc(db, 'transactions', String(originalTransaction.id)) : null;
    const txSnap = txRef ? await fsTx.get(txRef) : null;
    const customerRef = customerId && totalRefund > 0 ? doc(db, 'customers', String(customerId)) : null;
    const customerSnap = customerRef ? await fsTx.get(customerRef) : null;
    const balanceRef = doc(db, 'settings', 'shop_balance');
    const balanceSnap = await fsTx.get(balanceRef);

    let nextReturnedQuantities = null;
    if (txSnap?.exists()) {
      const txData = txSnap.data();
      const returnedMap = { ...(txData.returnedQuantities || {}) };
      for (const r of returnItems || []) {
        const key = getItemReturnKey(r);
        const origItem = (txData.items || []).find(
          (i) => (i.medicineId || i.id) === r.medicineId && Number(i.batchNumber || 0) === Number(r.batchNumber || 0)
        );
        const soldQty = Number(origItem?.quantity || 0);
        const already = Number(returnedMap[key] || 0);
        if (soldQty > 0 && already + Number(r.quantity || 0) > soldQty) {
          throw new Error(`Return quantity exceeds remaining sold quantity for ${origItem?.name || r.medicineId}.`);
        }
        returnedMap[key] = already + Number(r.quantity || 0);
      }
      nextReturnedQuantities = returnedMap;
    }

    const updatedMeds = [];
    for (const snap of medSnaps) {
      if (!snap.exists()) continue;
      const med = { id: snap.id, ...snap.data() };
      const nextMed = applyMedicineReturn(med, returnItems.filter((r) => r.medicineId === med.id));
      updatedMeds.push({ ref: snap.ref, data: nextMed });
    }

    let shopBalanceDelta = 0;
    let updatedCustomer = null;
    if (totalRefund > 0) {
      if (customerSnap?.exists()) {
        const res = applyCustomerReturn({ id: customerSnap.id, ...customerSnap.data() });
        updatedCustomer = res.updatedCustomer;
        shopBalanceDelta += Number(res.shopBalanceDelta || 0);
      } else {
        shopBalanceDelta -= totalRefund;
      }
    }

    for (const entry of updatedMeds) {
      fsTx.set(entry.ref, cleanForFirestore(entry.data), { merge: true });
    }
    for (const rec of returnRecords) {
      fsTx.set(doc(db, 'returns', String(rec.id)), cleanForFirestore(rec));
    }
    if (txRef && nextReturnedQuantities) {
      fsTx.set(txRef, { returnedQuantities: nextReturnedQuantities }, { merge: true });
    }
    if (customerRef && updatedCustomer) {
      fsTx.set(customerRef, cleanForFirestore(updatedCustomer), { merge: true });
      resultCustomers = [updatedCustomer];
    }
    if (shopBalanceDelta !== 0) {
      const current = Number(balanceSnap.exists() ? balanceSnap.data()?.value || 0 : 0);
      const next = Number((current + shopBalanceDelta).toFixed(2));
      fsTx.set(balanceRef, { id: 'shop_balance', value: next }, { merge: true });
    }
    resultMedicines = updatedMeds.map((u) => u.data);
  });

  return { updatedMedicines: resultMedicines, updatedCustomers: resultCustomers };
}

/**
 * Atomically updates a company document from its latest server state (or creates it
 * from `createIfMissing`), and optionally adjusts shop balance if `applyCompanyChange`
 * returns `{ company, shopBalanceDelta }`.
 */
export async function commitCompanyUpdateAtomic(companyId, applyCompanyChange, createIfMissing = null) {
  const unwrap = (res) => (res && res.company ? { company: res.company, shopBalanceDelta: Number(res.shopBalanceDelta || 0) } : { company: res, shopBalanceDelta: 0 });

  if (!isFirebaseConfigured) {
    const companies = readLocal('shabab_companies', []);
    let updatedCompany = null;
    let resolvedDelta = 0;
    const exists = companies.some((c) => c.id === companyId);
    const next = exists
      ? companies.map((c) => {
          if (c.id !== companyId) return c;
          const res = unwrap(applyCompanyChange(c));
          updatedCompany = res.company;
          resolvedDelta = res.shopBalanceDelta;
          return updatedCompany;
        })
      : (() => {
          if (!createIfMissing) throw new Error('Company not found.');
          const res = unwrap(applyCompanyChange({ ...createIfMissing, id: companyId }));
          updatedCompany = res.company;
          resolvedDelta = res.shopBalanceDelta;
          return [updatedCompany, ...companies];
        })();
    writeLocalAndNotify('shabab_companies', next);

    if (resolvedDelta !== 0) {
      const balData = readLocal('shabab_shop_balance', { value: 0 });
      const current = Number(typeof balData === 'number' ? balData : balData?.value || 0);
      const nextBal = Number((current + resolvedDelta).toFixed(2));
      writeLocalAndNotify('shabab_shop_balance', { id: 'shop_balance', value: nextBal });
    }
    return updatedCompany;
  }

  let result = null;
  await runTransaction(db, async (fsTx) => {
    const companyRef = doc(db, 'companies', String(companyId));
    const snap = await fsTx.get(companyRef);
    const base = snap.exists()
      ? { id: snap.id, ...snap.data() }
      : (() => {
          if (!createIfMissing) throw new Error('Company not found.');
          return { ...createIfMissing, id: String(companyId) };
        })();

    const { company, shopBalanceDelta } = unwrap(applyCompanyChange(base));
    result = company;

    const balanceRef = doc(db, 'settings', 'shop_balance');
    const balanceSnap = shopBalanceDelta !== 0 ? await fsTx.get(balanceRef) : null;

    fsTx.set(companyRef, cleanForFirestore(result), { merge: true });

    if (balanceSnap) {
      const current = Number(balanceSnap.exists() ? balanceSnap.data()?.value || 0 : 0);
      const nextBal = Number((current + shopBalanceDelta).toFixed(2));
      fsTx.set(balanceRef, { id: 'shop_balance', value: nextBal }, { merge: true });
    }
  });
  return result;
}
