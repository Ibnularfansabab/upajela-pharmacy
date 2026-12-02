import React, { useEffect, useState } from 'react';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Dashboard from './components/Dashboard';
import POS from './components/POS';
import Inventory from './components/Inventory';
import Reports from './components/Reports';
import Login from './components/Login';
import CustomerPanel from './components/CustomerPanel';
import CompanyPanel from './components/CompanyPanel';
import Returns from './components/Returns';
import UsersPanel from './components/UsersPanel';
import Toast from './components/Toast';
import { translations } from './utils/translations';
import { formatDateOnly } from './utils/dateUtils';
import { generateDailyReport } from './utils/financialReports';
import { rebuildCustomerHistoryTimeline, summarizeCustomerBalances } from './utils/customerHistory';
import { rebuildCompanyTransactionTimeline, summarizeCompanyBalances } from './utils/companyHistory';
import { formatBatchLabel, normalizeMedicineRecord, getMedicineTotalStock } from './utils/inventoryBatchUtils';
import { useToast } from './utils/toast';
import {
  subscribeMedicines,
  upsertMedicine,
  deleteMedicine,
} from './lib/repositories/medicinesRepo.js';
import { subscribeTransactions } from './lib/repositories/transactionsRepo.js';
import {
  subscribeCustomers,
  upsertCustomer,
  deleteCustomer,
} from './lib/repositories/customersRepo.js';
import {
  subscribeCompanies,
  upsertCompany,
  deleteCompany,
  insertCompanyTransaction,
} from './lib/repositories/companiesRepo.js';
import { subscribeReturns } from './lib/repositories/returnsRepo.js';
import { subscribeShopBalance } from './lib/repositories/shopBalanceRepo.js';
import {
  commitCompanyUpdateAtomic,
  commitCustomerPaymentAtomic,
  commitPosSaleAtomic,
  commitReturnAtomic,
} from './lib/repositories/pharmacyTransactions.js';
import {
  signOutSession,
  subscribeAuthSession,
} from './lib/repositories/usersRepo.js';
import { isFirebaseConfigured } from './lib/firebase.js';
import { addInventoryHistoryRecord, addCompanyHistoryRecord } from './utils/historyUtils';
import { addMedicineHistoryRecord } from './utils/medicineHistoryUtils';
import './App.css';

const buildTransactionIndex = (transactions) => {
  const index = new Map();
  for (const tx of Array.isArray(transactions) ? transactions : []) {
    if (!tx || typeof tx !== 'object') continue;
    if (tx.id && !index.has(tx.id)) {
      index.set(tx.id, tx);
    }
  }
  return index;
};

const enrichSaleHistoryEntries = (customer, transactionIndex) => {
  if (!Array.isArray(customer?.paymentHistory)) return customer;
  const enriched = customer.paymentHistory.map((entry) => {
    if (entry && entry.type === 'sale') {
      const hasMissingProducts = !Array.isArray(entry.products) || entry.products.length === 0;
      const hasMissingFields = !entry.totalPurchaseAmount && !entry.totalBill && !entry.totalAmount;
      if (hasMissingProducts || hasMissingFields) {
        const tx = entry.invoiceNumber ? transactionIndex.get(entry.invoiceNumber) : null;
        if (tx) {
          const products = Array.isArray(tx.items)
            ? tx.items.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price }))
            : [];
          const totalAmount = Number(tx.total || 0);
          const cashReceived = Number(tx.cashReceived || 0);
          const dueAmount = Number(Math.max(0, totalAmount - cashReceived).toFixed(2));
          return {
            ...entry,
            products: hasMissingProducts ? products : entry.products,
            totalPurchaseAmount: entry.totalPurchaseAmount || totalAmount,
            totalBill: entry.totalBill || totalAmount,
            totalAmount: entry.totalAmount || totalAmount,
            cashPaid: entry.cashPaid ?? entry.cashAmount ?? entry.amountReceived ?? cashReceived,
            dueCreated: entry.dueCreated ?? dueAmount,
            cashAmount: entry.cashAmount ?? cashReceived,
            amountReceived: entry.amountReceived ?? cashReceived,
          };
        }
      }
    }
    return entry;
  });

  const enrichedDueEntries = (Array.isArray(customer?.dueEntries) ? customer.dueEntries : []).map((entry) => {
    if (entry && entry.type === 'sale') {
      const hasMissingProducts = !Array.isArray(entry.products) || entry.products.length === 0;
      const hasTotalAmount = typeof entry.totalAmount !== 'undefined' && entry.totalAmount !== null;
      const hasCash = typeof entry.cashAmount !== 'undefined' && entry.cashAmount !== null;
      if (hasMissingProducts || !hasTotalAmount || !hasCash) {
        const tx = entry.invoiceNumber ? transactionIndex.get(entry.invoiceNumber) : null;
        if (tx) {
          const products = Array.isArray(tx.items)
            ? tx.items.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price }))
            : [];
          const totalAmount = Number(tx.total || 0);
          const cashReceived = Number(tx.cashReceived || 0);
          return {
            ...entry,
            products: hasMissingProducts ? products : entry.products,
            totalAmount: entry.totalAmount ?? totalAmount,
            cashAmount: entry.cashAmount ?? cashReceived,
            dueAmount: entry.dueAmount ?? Number(Math.max(0, totalAmount - cashReceived).toFixed(2)),
          };
        }
      }
    }
    return entry;
  });

  return { ...customer, paymentHistory: enriched, dueEntries: enrichedDueEntries };
};

const normalizeCustomer = (customer) => {
  const source = customer && typeof customer === 'object' ? customer : {};
  const historySummary = summarizeCustomerBalances(Array.isArray(source.paymentHistory) ? source.paymentHistory : []);
  const hasHistory = historySummary.paymentHistory.length > 0;
  let totalPurchaseAmount = Number(hasHistory ? historySummary.totalPurchaseAmount : (source.totalPurchaseAmount ?? 0));
  const cashPaid = Number(hasHistory ? historySummary.cashPaid : (source.cashPaid ?? 0));
  const dueAmount = Number(hasHistory ? historySummary.dueAmount : (source.dueAmount ?? source.totalDue ?? 0));

  const expectedTotal = Number((cashPaid + dueAmount).toFixed(2));
  if (totalPurchaseAmount < expectedTotal) {
    totalPurchaseAmount = expectedTotal;
  }

  return {
    ...source,
    totalPurchaseAmount,
    cashPaid,
    dueAmount,
    totalDue: dueAmount,
    paymentHistory: historySummary.paymentHistory,
  };
};

const cleanupCustomer = (customer, transactionIndex) => {
  const enriched = enrichSaleHistoryEntries(customer, transactionIndex);
  return normalizeCustomer(enriched);
};

const normalizeCompany = (company) => {
  const source = company && typeof company === 'object' ? company : {};
  const historySummary = summarizeCompanyBalances(Array.isArray(source.transactionHistory) ? source.transactionHistory : []);
  const hasHistory = historySummary.transactionHistory.length > 0;
  const totalPurchaseAmount = Number(hasHistory ? historySummary.totalPurchaseAmount : (source.totalPurchaseAmount ?? 0));
  const amountPaid = Number(hasHistory ? historySummary.amountPaid : (source.amountPaid ?? 0));
  const dueAmount = Number(hasHistory ? historySummary.dueAmount : (source.dueAmount ?? (totalPurchaseAmount - amountPaid)));

  return {
    ...source,
    contact: source.contact || '',
    address: source.address || '',
    totalPurchaseAmount,
    amountPaid,
    dueAmount,
    transactionHistory: historySummary.transactionHistory,
  };
};

const withTime = (value) => {
  const day = (value || '').slice(0, 10) || formatDateOnly();
  const time = new Date().toTimeString().slice(0, 8);
  return new Date(`${day}T${time}`).toISOString();
};

const parseBatchNumber = (label) => {
  const match = String(label || '').match(/Batch\s+(\d+)/i);
  return match ? Number(match[1]) : null;
};

const applyMedicineSale = (medicine, saleLines, role) => {
  const normalizedMedicine = normalizeMedicineRecord(medicine);
  const originalTotalStock = Number(normalizedMedicine.stock || 0);
  const runningBatches = normalizedMedicine.batches.map((batch) => ({ ...batch }));
  const logs = [];

  saleLines.forEach((line) => {
    const batchNumber = Number(line.batchNumber || parseBatchNumber(line.batchNo));
    const batchLabel = line.batchNo || formatBatchLabel(batchNumber);
    const batchIndex = runningBatches.findIndex(
      (batch) => batch.batchNumber === batchNumber || batch.batchLabel === batchLabel
    );

    if (batchIndex === -1) return;

    const targetBatch = runningBatches[batchIndex];
    const previousBatchStock = Number(targetBatch.quantity || 0);
    const requestedQty = Number(line.quantity || 0);
    if (previousBatchStock < requestedQty) {
      throw new Error(`Insufficient stock for ${normalizedMedicine.name} (${batchLabel}). Available: ${previousBatchStock}`);
    }

    const currentBatchStock = Math.max(0, previousBatchStock - requestedQty);
    runningBatches[batchIndex] = { ...targetBatch, quantity: currentBatchStock };

    const purchaseCost = Number(targetBatch.purchaseCost || normalizedMedicine.cost || 0);
    const sellingPrice = Number(targetBatch.sellingPrice || normalizedMedicine.price || 0);
    const expiryDate = targetBatch.expiryDate || normalizedMedicine.expiryDate;
    const shelfLocation = targetBatch.location || normalizedMedicine.location;

    logs.push({
      kind: 'inventory',
      record: {
        medicineName: normalizedMedicine.name,
        companyName: '-',
        category: normalizedMedicine.category,
        animalType: normalizedMedicine.animalType,
        batchNo: batchLabel,
        batchNumber,
        previousStock: previousBatchStock,
        addedQuantity: -requestedQty,
        newTotalStock: currentBatchStock,
        purchaseCost,
        sellingPrice,
        totalAmount: Number((purchaseCost * requestedQty).toFixed(2)),
        expiryDate,
        shelfLocation,
        addedBy: role,
        action: 'Sold',
      },
    });

    if (currentBatchStock < 15 && previousBatchStock >= 15) {
      logs.push({
        kind: 'inventory',
        record: {
          medicineName: normalizedMedicine.name,
          companyName: '-',
          category: normalizedMedicine.category,
          animalType: normalizedMedicine.animalType,
          batchNo: batchLabel,
          batchNumber,
          previousStock: previousBatchStock,
          addedQuantity: 0,
          newTotalStock: currentBatchStock,
          purchaseCost,
          sellingPrice,
          totalAmount: 0,
          expiryDate,
          shelfLocation,
          addedBy: role,
          action: 'Status Changed',
        },
      });
    }

    if (currentBatchStock === 0 && previousBatchStock > 0) {
      logs.push({
        kind: 'inventory',
        record: {
          medicineName: normalizedMedicine.name,
          companyName: '-',
          category: normalizedMedicine.category,
          animalType: normalizedMedicine.animalType,
          batchNo: batchLabel,
          batchNumber,
          previousStock: previousBatchStock,
          addedQuantity: 0,
          newTotalStock: currentBatchStock,
          purchaseCost,
          sellingPrice,
          totalAmount: 0,
          expiryDate,
          shelfLocation,
          addedBy: role,
          action: 'Status Changed',
          notes: 'Completed / Stock Finished',
        },
      });
    }

    logs.push({
      kind: 'medicine',
      record: {
        medicineId: normalizedMedicine.id,
        medicineName: normalizedMedicine.name,
        genericName: normalizedMedicine.genericName,
        category: normalizedMedicine.category,
        animalType: normalizedMedicine.animalType,
        action: 'Sold',
        previousStock: previousBatchStock,
        addedQuantity: -requestedQty,
        currentStock: currentBatchStock,
        purchaseCost,
        sellingPrice,
        expiryDate,
        shelfLocation,
        batchNo: batchLabel,
        batchNumber,
        supplier: '-',
        notes: `Sold via POS - ${requestedQty} unit(s)`,
      },
    });

    if (currentBatchStock < 15 && previousBatchStock >= 15) {
      logs.push({
        kind: 'medicine',
        record: {
          medicineId: normalizedMedicine.id,
          medicineName: normalizedMedicine.name,
          genericName: normalizedMedicine.genericName,
          category: normalizedMedicine.category,
          animalType: normalizedMedicine.animalType,
          action: 'Status Changed',
          previousStock: previousBatchStock,
          addedQuantity: 0,
          currentStock: currentBatchStock,
          purchaseCost,
          sellingPrice,
          expiryDate,
          shelfLocation,
          batchNo: batchLabel,
          batchNumber,
          supplier: '-',
          notes: 'Low stock warning - stock below 15',
        },
      });
    }
  });

  const nextMedicine = {
    ...normalizedMedicine,
    batches: runningBatches,
    stock: runningBatches.reduce((sum, batch) => sum + Number(batch.quantity || 0), 0),
  };

  if (nextMedicine.stock < 15 && originalTotalStock >= 15) {
    logs.push({
      kind: 'medicine',
      record: {
        medicineId: normalizedMedicine.id,
        medicineName: normalizedMedicine.name,
        genericName: normalizedMedicine.genericName,
        category: normalizedMedicine.category,
        animalType: normalizedMedicine.animalType,
        action: 'Status Changed',
        previousStock: originalTotalStock,
        addedQuantity: 0,
        currentStock: nextMedicine.stock,
        purchaseCost: Number(nextMedicine.cost || 0),
        sellingPrice: Number(nextMedicine.price || 0),
        expiryDate: nextMedicine.expiryDate,
        shelfLocation: nextMedicine.location,
        batchNo: '-',
        supplier: '-',
        notes: 'Low stock warning - stock below 15',
      },
    });
  }

  return { nextMedicine, logs };
};

const applyCustomerSale = (customer, saleSummary) => {
  const normalizedCustomer = normalizeCustomer(customer);
  const totalAmount = Number(saleSummary?.totalAmount || 0);
  const cashAmount = Number(saleSummary?.cashAmount || 0);
  const dueAmount = Number(Math.max(0, totalAmount - cashAmount).toFixed(2));
  const purchaseDate = saleSummary?.purchaseDate || new Date().toISOString();
  const overallDueAfterSale = Number((normalizedCustomer.dueAmount + dueAmount).toFixed(2));
  const saleInvoice = saleSummary?.invoiceNumber || `TX-${Math.floor(1000 + Math.random() * 9000)}`;

  const nextEntries = [
    ...(normalizedCustomer.dueEntries || []),
    {
      id: `sale-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      type: 'sale',
      createdAt: purchaseDate,
      purchaseDate,
      invoiceNumber: saleInvoice,
      products: Array.isArray(saleSummary?.products) ? saleSummary.products : [],
      totalAmount,
      cashAmount,
      dueAmount,
      totalOutstandingDue: overallDueAfterSale,
      paymentType: saleSummary?.paymentType || 'cash',
    },
  ];

  const paymentHistoryEntry = {
    id: `history-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    type: 'sale',
    createdAt: purchaseDate,
    purchaseDate,
    invoiceNumber: saleInvoice,
    products: Array.isArray(saleSummary?.products) ? saleSummary.products : [],
    totalPurchaseAmount: totalAmount,
    cashPaid: cashAmount,
    dueCreated: dueAmount,
    totalOutstandingDue: overallDueAfterSale,
    paymentStatus: overallDueAfterSale <= 0 ? 'Paid' : cashAmount > 0 ? 'Partial Due' : 'Full Due',
  };

  const nextPurchaseAmount = Number((normalizedCustomer.totalPurchaseAmount + totalAmount).toFixed(2));
  const nextCashPaid = Number((normalizedCustomer.cashPaid + cashAmount).toFixed(2));
  const nextDueAmount = Number((normalizedCustomer.dueAmount + dueAmount).toFixed(2));

  return {
    ...normalizedCustomer,
    createdAt: normalizedCustomer.createdAt || new Date().toISOString(),
    totalPurchaseAmount: nextPurchaseAmount,
    cashPaid: nextCashPaid,
    dueAmount: nextDueAmount,
    totalDue: nextDueAmount,
    dueEntries: nextEntries,
    paymentHistory: rebuildCustomerHistoryTimeline([...(normalizedCustomer.paymentHistory || []), paymentHistoryEntry]),
  };
};

function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [authError, setAuthError] = useState('');
  const [localLoggedIn, setLocalLoggedIn] = useState(() => (
    !isFirebaseConfigured && localStorage.getItem('shabab_logged_in') === 'true'
  ));
  const [localRole, setLocalRole] = useState(() => (
    localStorage.getItem('shabab_role') || 'Staff'
  ));

  const isLoggedIn = isFirebaseConfigured ? Boolean(currentUser) : localLoggedIn;
  const currentRole = isFirebaseConfigured ? (currentUser?.role || 'Staff') : localRole;

  const [language, setLanguage] = useState(() => localStorage.getItem('shabab_language') || 'en');

  const lockFinanceRef = React.useRef(null);
  const registerLockFinance = (lockFn) => {
    lockFinanceRef.current = lockFn;
  };

  const currentRoleRef = React.useRef(currentRole);
  React.useEffect(() => {
    currentRoleRef.current = currentRole;
  }, [currentRole]);

  const lockFinance = () => {
    if (lockFinanceRef.current) {
      lockFinanceRef.current();
    }
  };

  const { toast, hide: hideToast, notify } = useToast();

  const [medicines, setMedicines] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [rawCustomers, setRawCustomers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [shopBalance, setShopBalance] = useState(0);
  const [returns, setReturns] = useState([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [inventoryFilter, setInventoryFilter] = useState('All');

  // Subscribe to Firebase Auth session (or local preview session)
  useEffect(() => {
    const unsub = subscribeAuthSession(
      (session) => {
        setCurrentUser(session);
        setAuthReady(true);
      },
      (errMsg) => {
        setAuthError(errMsg || '');
        setAuthReady(true);
      }
    );
    return () => unsub();
  }, []);

  // Real-time multi-device subscriptions when authenticated
  useEffect(() => {
    if (!isLoggedIn) {
      setMedicines([]);
      setTransactions([]);
      setRawCustomers([]);
      setCompanies([]);
      setReturns([]);
      setShopBalance(0);
      return undefined;
    }

    const unsubs = [
      subscribeMedicines((meds) => setMedicines(meds.map(normalizeMedicineRecord))),
      subscribeTransactions((txs) => setTransactions(txs)),
      subscribeCustomers((custs) => setRawCustomers(custs)),
      subscribeCompanies((comps) => setCompanies(comps.map(normalizeCompany))),
      subscribeReturns((rets) => setReturns(rets)),
      subscribeShopBalance((bal) => setShopBalance(Number(bal || 0))),
    ];

    return () => {
      unsubs.forEach((unsub) => unsub?.());
    };
  }, [isLoggedIn]);

  const customers = React.useMemo(() => {
    const txIndex = buildTransactionIndex(transactions);
    return rawCustomers.map((c) => cleanupCustomer(c, txIndex));
  }, [rawCustomers, transactions]);

  useEffect(() => {
    localStorage.setItem('shabab_language', language);
  }, [language]);

  // Redirect Staff away from Admin-only tabs
  useEffect(() => {
    if (currentRole === 'Staff' && (activeTab === 'reports' || activeTab === 'users')) {
      setActiveTab('dashboard');
    }
  }, [currentRole, activeTab]);

  // Authentication Handlers
  const handleLocalLogin = (role) => {
    setLocalRole(role);
    setLocalLoggedIn(true);
    localStorage.setItem('shabab_role', role);
    localStorage.setItem('shabab_logged_in', 'true');
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    lockFinance();
    await signOutSession();
    if (!isFirebaseConfigured) {
      setLocalLoggedIn(false);
    }
    setActiveTab('dashboard');
  };

  // Inventory Management handlers
  const handleAddMedicine = async (newMed) => {
    try {
      const normalized = normalizeMedicineRecord(newMed);
      await upsertMedicine(normalized);
    } catch (error) {
      console.error('Failed to add medicine:', error);
      notify(error?.message || 'Failed to add medicine. Please try again.', 'error');
    }
  };

  const handleUpdateMedicine = async (updatedMed) => {
    try {
      const normalized = normalizeMedicineRecord({ ...updatedMed, batches: updatedMed.batches || [] });
      await upsertMedicine(normalized);
    } catch (error) {
      console.error('Failed to update medicine:', error);
      notify(error?.message || 'Failed to update medicine. Please try again.', 'error');
    }
  };

  const handleDeleteMedicine = async (id) => {
    try {
      await deleteMedicine(id);
    } catch (error) {
      console.error('Failed to delete medicine:', error);
      notify(error?.message || 'Failed to delete medicine. Please try again.', 'error');
    }
  };

  // Atomic POS checkout across medicines, transactions, customer due, and shop balance
  const handleCompletePosSale = async ({ transaction, customerId, newCustomer, saleSummary }) => {
    const role = currentRoleRef.current || 'Staff';
    const normalizedNewCustomer = newCustomer
      ? normalizeCustomer({ ...newCustomer, createdAt: newCustomer.createdAt || new Date().toISOString() })
      : null;

    const { historyEvents } = await commitPosSaleAtomic({
      transaction,
      customerId,
      newCustomer: normalizedNewCustomer,
      saleSummary,
      applyMedicineSale: (med, lines) => applyMedicineSale(med, lines, role),
      applyCustomerSale,
    });

    for (const evt of historyEvents) {
      if (evt.kind === 'inventory') {
        addInventoryHistoryRecord(evt.record, role);
      } else if (evt.kind === 'medicine') {
        addMedicineHistoryRecord(evt.record, role);
      }
    }
  };

  const handleAddCustomer = async (newCustomer) => {
    try {
      const normalizedCustomer = normalizeCustomer({
        ...newCustomer,
        createdAt: newCustomer.createdAt || new Date().toISOString(),
      });
      await upsertCustomer(normalizedCustomer);
    } catch (error) {
      console.error('Failed to add customer:', error);
      notify(error?.message || 'Failed to add customer. Please try again.', 'error');
    }
  };

  const handleUpdateCustomer = async (updatedCustomer) => {
    try {
      const normalizedCustomer = normalizeCustomer(updatedCustomer);
      await upsertCustomer(normalizedCustomer);
    } catch (error) {
      console.error('Failed to update customer:', error);
      notify(error?.message || 'Failed to update customer. Please try again.', 'error');
    }
  };

  const handleDeleteCustomer = async (id) => {
    try {
      await deleteCustomer(id);
    } catch (error) {
      console.error('Failed to delete customer:', error);
      notify(error?.message || 'Failed to delete customer. Please try again.', 'error');
    }
  };

  const handleReceivePayment = async (customerId, amount, paymentDate, paymentDelta = 0) => {
    try {
      await commitCustomerPaymentAtomic({
        customerId,
        shopBalanceDelta: Number(paymentDelta || 0),
        applyPayment: (customer) => {
          const normalizedCustomer = normalizeCustomer(customer);
          const paymentAmount = Number(amount || 0);
          const paymentDateValue = paymentDate || new Date().toISOString();
          const previousDue = Number(normalizedCustomer.dueAmount || 0);
          const nextDueAmount = Number(Math.max(0, previousDue - paymentAmount).toFixed(2));

          const nextEntries = [
            ...(normalizedCustomer.dueEntries || []),
            {
              id: `payment-${Date.now()}-${Math.random().toString(16).slice(2)}`,
              type: 'payment',
              createdAt: paymentDateValue,
              paymentDate: paymentDateValue,
              paymentAmount,
              previousDue,
              remainingDue: nextDueAmount,
            },
          ];

          const nextHistory = [...(normalizedCustomer.paymentHistory || [])];
          const openEntryIndex = nextHistory.slice().reverse().findIndex((entry) => entry.type === 'sale' && Number(entry.remainingDue || 0) > 0);
          const targetIndex = openEntryIndex >= 0 ? nextHistory.length - 1 - openEntryIndex : -1;
          const affectedInvoice = targetIndex >= 0 ? nextHistory[targetIndex].invoiceNumber : null;
          const targetPreviousDue = targetIndex >= 0
            ? Number(nextHistory[targetIndex].remainingDue ?? nextHistory[targetIndex].totalOutstandingDue ?? normalizedCustomer.dueAmount ?? 0)
            : Number(normalizedCustomer.dueAmount || 0);

          nextHistory.push({
            id: `pay-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            type: 'payment',
            createdAt: withTime(paymentDateValue),
            paymentDate: paymentDateValue,
            invoiceNumber: affectedInvoice,
            paymentAmount,
            previousDue: targetPreviousDue,
            remainingDue: nextDueAmount,
            totalOutstandingDue: nextDueAmount,
          });
          const rebuiltSummary = summarizeCustomerBalances(nextHistory);

          return {
            ...normalizedCustomer,
            cashPaid: Number((normalizedCustomer.cashPaid + paymentAmount).toFixed(2)),
            dueAmount: rebuiltSummary.dueAmount,
            totalDue: rebuiltSummary.totalDue,
            dueEntries: nextEntries,
            paymentHistory: rebuiltSummary.paymentHistory,
          };
        },
      });
    } catch (error) {
      console.error('Failed to record customer payment:', error);
      notify(error?.message || 'Failed to record customer payment. Please try again.', 'error');
    }
  };

  const handleProcessReturn = async ({ returns: returnRecords, originalTransaction, returnItems }) => {
    try {
      const totalRefund = returnRecords.reduce((sum, r) => sum + r.refundAmount, 0);

      const { updatedMedicines, updatedCustomers } = await commitReturnAtomic({
        returnRecords,
        originalTransaction,
        returnItems,
        applyMedicineReturn: (medicine, medReturnItems) => {
          const normalized = normalizeMedicineRecord(medicine);
          const updatedBatches = normalized.batches.map((batch) => {
            const returnItem = medReturnItems.find((r) => r.batchNumber === batch.batchNumber);
            if (!returnItem) return batch;
            return {
              ...batch,
              quantity: Number(batch.quantity || 0) + returnItem.quantity,
            };
          });
          return normalizeMedicineRecord({
            ...normalized,
            batches: updatedBatches,
            stock: getMedicineTotalStock({ batches: updatedBatches }),
          });
        },
        applyCustomerReturn: (customer) => {
          const normalized = normalizeCustomer(customer);
          const previousDue = Number(normalized.dueAmount || 0);
          const dueAdjustment = Math.min(previousDue, totalRefund);
          const newDue = Math.max(0, previousDue - totalRefund);
          const cashRefund = Number((totalRefund - dueAdjustment).toFixed(2));

          const nextHistory = [...(normalized.paymentHistory || [])];
          nextHistory.push({
            id: `return-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            type: 'return',
            createdAt: new Date().toISOString(),
            purchaseDate: new Date().toISOString(),
            invoiceNumber: originalTransaction.id,
            products: returnItems.map((r) => {
              const originalItem = originalTransaction.items.find((i) => i.medicineId === r.medicineId && i.batchNumber === r.batchNumber);
              return {
                medicineId: r.medicineId,
                name: originalItem?.name || '',
                batchNumber: r.batchNumber,
                quantity: r.quantity,
                price: originalItem?.price || 0,
              };
            }),
            totalPurchaseAmount: totalRefund,
            cashPaid: cashRefund,
            dueCreated: 0,
            totalOutstandingDue: newDue,
            paymentStatus: newDue <= 0 ? 'Paid' : 'Partial Due',
          });
          const rebuilt = summarizeCustomerBalances(nextHistory);
          return {
            shopBalanceDelta: cashRefund > 0 ? -cashRefund : 0,
            updatedCustomer: {
              ...normalized,
              totalPurchaseAmount: Number((normalized.totalPurchaseAmount - totalRefund).toFixed(2)),
              dueAmount: newDue,
              totalDue: newDue,
              paymentHistory: rebuilt.paymentHistory,
            },
          };
        },
      });

      const role = currentRoleRef.current || 'Staff';
      returnRecords.forEach((record) => {
        const medicine = medicines.find((m) => m.id === record.medicineId);
        const previousStock = medicine ? getMedicineTotalStock({ batches: medicine.batches }) : 0;
        const newStock = previousStock + Number(record.returnQuantity);

        addInventoryHistoryRecord({
          medicineName: record.medicineName,
          companyName: '-',
          category: '-',
          animalType: '-',
          batchNo: record.batchLabel,
          batchLabel: record.batchLabel,
          previousStock,
          addedQuantity: record.returnQuantity,
          newTotalStock: newStock,
          purchaseCost: 0,
          sellingPrice: record.refundAmount / record.returnQuantity,
          totalAmount: record.refundAmount,
          expiryDate: '-',
          shelfLocation: '-',
          addedBy: role,
          action: 'Return',
        }, role);

        addMedicineHistoryRecord({
          medicineId: record.medicineId,
          medicineName: record.medicineName,
          genericName: '-',
          category: '-',
          animalType: '-',
          action: 'Returned',
          previousStock,
          addedQuantity: record.returnQuantity,
          currentStock: newStock,
          purchaseCost: 0,
          sellingPrice: record.refundAmount / record.returnQuantity,
          expiryDate: '-',
          shelfLocation: '-',
          batchNo: record.batchLabel,
          supplier: '-',
          notes: `Returned: ${record.reason}`,
        }, role);
      });

      if (returnRecords.length > 0) {
        const mergedMedicines = medicines.map((m) => updatedMedicines.find((u) => u.id === m.id) || m);
        const mergedCustomers = customers.map((c) => updatedCustomers.find((u) => u.id === c.id) || c);
        await generateDailyReport(
          formatDateOnly(),
          transactions,
          mergedMedicines,
          mergedCustomers,
          companies,
          [...returnRecords, ...returns]
        );
      }
    } catch (error) {
      console.error('Failed to process return:', error);
      notify(error?.message || 'Failed to process return. Please try again.', 'error');
    }
  };

  const handleAddCompany = async (newCompany) => {
    try {
      const normalizedCompany = normalizeCompany({
        ...newCompany,
        transactionHistory: rebuildCompanyTransactionTimeline(
          Array.isArray(newCompany.transactionHistory) ? newCompany.transactionHistory : []
        ),
      });
      await upsertCompany(normalizedCompany);

      const role = currentRoleRef.current || 'Staff';
      addCompanyHistoryRecord({
        companyName: normalizedCompany.name,
        medicineNames: '-',
        quantity: 0,
        totalAmount: 0,
        amountPaid: 0,
        remainingPayable: 0,
        paymentStatus: 'Paid',
        addedBy: role,
      }, role);
    } catch (error) {
      console.error('Failed to add company:', error);
      notify(error?.message || 'Failed to add company. Please try again.', 'error');
    }
  };

  const handleUpdateCompany = async (updatedCompany) => {
    try {
      const normalizedCompany = normalizeCompany(updatedCompany);
      await upsertCompany(normalizedCompany);

      const role = currentRoleRef.current || 'Staff';
      addCompanyHistoryRecord({
        companyName: normalizedCompany.name,
        medicineNames: '-',
        quantity: 0,
        totalAmount: 0,
        amountPaid: 0,
        remainingPayable: 0,
        paymentStatus: 'Paid',
        addedBy: role,
      }, role);
    } catch (error) {
      console.error('Failed to update company:', error);
      notify(error?.message || 'Failed to update company. Please try again.', 'error');
    }
  };

  const handleDeleteCompany = async (id) => {
    try {
      await deleteCompany(id);
    } catch (error) {
      console.error('Failed to delete company:', error);
      notify(error?.message || 'Failed to delete company. Please try again.', 'error');
    }
  };

  const handleAddCompanyPurchase = async (companyId, summary) => {
    try {
      const totalAmount = Number(summary?.totalAmount || 0);
      const amountPaid = Number(summary?.amountPaid || 0);
      const purchaseDate = summary?.purchaseDate || new Date().toISOString();
      let purchaseTx = null;

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        purchaseTx = {
          id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'purchase',
          createdAt: withTime(purchaseDate),
          date: purchaseDate,
          products: Array.isArray(summary?.products) ? summary.products : [],
          totalAmount,
          amountPaid,
          dueAmount: Number((totalAmount - amountPaid).toFixed(2)),
          dueDate: summary?.dueDate || null,
          paymentDate: amountPaid >= totalAmount ? purchaseDate : null,
          totalOutstandingDue: Number((normalizedCompany.dueAmount + Math.max(0, totalAmount - amountPaid)).toFixed(2)),
        };

        const rebuilt = summarizeCompanyBalances([...(normalizedCompany.transactionHistory || []), purchaseTx]);
        return {
          ...normalizedCompany,
          totalPurchaseAmount: rebuilt.totalPurchaseAmount,
          amountPaid: rebuilt.amountPaid,
          dueAmount: rebuilt.dueAmount,
          transactionHistory: rebuilt.transactionHistory,
        };
      });

      const role = currentRoleRef.current || 'Staff';
      const medicineNames = Array.isArray(summary?.products)
        ? summary.products.map((p) => p.name).join(', ')
        : '-';
      const quantity = Array.isArray(summary?.products)
        ? summary.products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0)
        : 0;

      addCompanyHistoryRecord({
        companyName: newCompanyState.name,
        medicineNames,
        quantity,
        totalAmount,
        amountPaid,
        remainingPayable: Number((totalAmount - amountPaid).toFixed(2)),
        paymentStatus: amountPaid >= totalAmount ? 'Paid' : 'Due',
        addedBy: role,
      }, role);

      if (purchaseTx) {
        await insertCompanyTransaction({
          ...purchaseTx,
          company_id: companyId,
          totalOutstandingDue: newCompanyState.dueAmount,
        });
      }
    } catch (error) {
      console.error('Failed to add company purchase:', error);
      notify(error?.message || 'Failed to add company purchase. Please try again.', 'error');
    }
  };

  const handleRecordCompanyPayment = async (companyId, amount, paymentDate) => {
    try {
      const paymentAmount = Number(amount || 0);
      const paymentDateValue = paymentDate || new Date().toISOString();
      let paymentTx = null;

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const previousDue = Number(normalizedCompany.dueAmount || 0);
        const nextDue = Number(Math.max(0, previousDue - paymentAmount).toFixed(2));

        paymentTx = {
          id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'payment',
          createdAt: withTime(paymentDateValue),
          date: paymentDateValue,
          amount: paymentAmount,
          previousDue,
          remainingDue: nextDue,
          totalOutstandingDue: nextDue,
        };

        const rebuilt = summarizeCompanyBalances([...(normalizedCompany.transactionHistory || []), paymentTx]);
        return {
          ...normalizedCompany,
          amountPaid: rebuilt.amountPaid,
          dueAmount: rebuilt.dueAmount,
          transactionHistory: rebuilt.transactionHistory,
        };
      });

      const role = currentRoleRef.current || 'Staff';
      addCompanyHistoryRecord({
        companyName: newCompanyState.name,
        medicineNames: '-',
        quantity: 0,
        totalAmount: 0,
        amountPaid: paymentAmount,
        remainingPayable: newCompanyState.dueAmount,
        paymentStatus: newCompanyState.dueAmount <= 0 ? 'Paid' : 'Partial',
        addedBy: role,
      }, role);

      if (paymentTx) {
        await insertCompanyTransaction({
          ...paymentTx,
          company_id: companyId,
        });
      }
    } catch (error) {
      console.error('Failed to record company payment:', error);
      notify(error?.message || 'Failed to record company payment. Please try again.', 'error');
    }
  };

  const handleEditCompanyTransaction = async (companyId, txId, updated) => {
    try {
      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const nextHistory = (normalizedCompany.transactionHistory || []).map((tx) => {
          if (tx.id !== txId || tx.type !== 'purchase') return tx;

          const totalAmount = Number(updated.totalAmount || 0);
          const amountPaid = Number(updated.amountPaid || 0);
          const purchaseDate = updated.purchaseDate || tx.date;

          return {
            ...tx,
            products: Array.isArray(updated.products) ? updated.products : tx.products,
            totalAmount,
            amountPaid,
            dueAmount: Number((totalAmount - amountPaid).toFixed(2)),
            createdAt: new Date().toISOString(),
            date: purchaseDate,
            paymentDate: amountPaid >= totalAmount ? purchaseDate : (tx.paymentDate || null),
          };
        });
        const rebuilt = summarizeCompanyBalances(nextHistory);
        return {
          ...normalizedCompany,
          totalPurchaseAmount: rebuilt.totalPurchaseAmount,
          amountPaid: rebuilt.amountPaid,
          dueAmount: rebuilt.dueAmount,
          transactionHistory: rebuilt.transactionHistory,
        };
      });

      const role = currentRoleRef.current || 'Staff';
      const medicineNames = Array.isArray(updated?.products)
        ? updated.products.map((p) => p.name).join(', ')
        : '-';
      const quantity = Array.isArray(updated?.products)
        ? updated.products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0)
        : 0;
      const totalAmount = Number(updated?.totalAmount || 0);
      const amountPaid = Number(updated?.amountPaid || 0);

      addCompanyHistoryRecord({
        companyName: newCompanyState.name,
        medicineNames,
        quantity,
        totalAmount,
        amountPaid,
        remainingPayable: Number((totalAmount - amountPaid).toFixed(2)),
        paymentStatus: amountPaid >= totalAmount ? 'Paid' : 'Due',
        addedBy: role,
      }, role);
    } catch (error) {
      console.error('Failed to edit company transaction:', error);
      notify(error?.message || 'Failed to edit company transaction. Please try again.', 'error');
    }
  };

  const t = translations[language];

  const renderActiveView = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <Dashboard
            medicines={medicines}
            transactions={transactions}
            currentRole={currentRole}
            setActiveTab={setActiveTab}
            setInventoryFilter={setInventoryFilter}
            language={language}
            t={t}
          />
        );
      case 'pos':
        return (
          <POS
            medicines={medicines}
            onCompleteSale={handleCompletePosSale}
            onAddCustomer={handleAddCustomer}
            customers={customers}
            currentRole={currentRole}
            language={language}
            t={t}
          />
        );
      case 'inventory':
        return (
          <Inventory
            medicines={medicines}
            onAddMedicine={handleAddMedicine}
            onUpdateMedicine={handleUpdateMedicine}
            onDeleteMedicine={handleDeleteMedicine}
            currentRole={currentRole}
            alertFilter={inventoryFilter}
            setAlertFilter={setInventoryFilter}
            language={language}
            t={t}
          />
        );
      case 'reports':
        return (
          <Reports
            transactions={transactions}
            medicines={medicines}
            customers={customers}
            companies={companies}
            returns={returns}
            currentRole={currentRole}
            language={language}
            t={t}
            onNavigateAway={registerLockFinance}
          />
        );
      case 'customers':
        return (
          <CustomerPanel
            customers={customers}
            shopBalance={shopBalance}
            onAddCustomer={handleAddCustomer}
            onUpdateCustomer={handleUpdateCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onReceivePayment={handleReceivePayment}
            language={language}
            t={t}
          />
        );
      case 'companies':
        return (
          <CompanyPanel
            companies={companies}
            onAddCompany={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            onDeleteCompany={handleDeleteCompany}
            onAddCompanyPurchase={handleAddCompanyPurchase}
            onRecordCompanyPayment={handleRecordCompanyPayment}
            onEditCompanyTransaction={handleEditCompanyTransaction}
            language={language}
            t={t}
          />
        );
      case 'returns':
        return (
          <Returns
            transactions={transactions}
            medicines={medicines}
            customers={customers}
            returns={returns}
            onProcessReturn={handleProcessReturn}
            currentRole={currentRole}
            language={language}
            t={t}
          />
        );
      case 'users':
        return <UsersPanel currentUser={currentUser} notify={notify} />;
      default:
        return (
          <Dashboard
            medicines={medicines}
            transactions={transactions}
            currentRole={currentRole}
            setActiveTab={setActiveTab}
            setInventoryFilter={setInventoryFilter}
            language={language}
            t={t}
          />
        );
    }
  };

  if (!authReady) {
    return (
      <div className="login-page-container">
        <div className="glass-card" style={{ padding: '32px', textAlign: 'center' }}>
          Loading Upazila Pharmacy...
        </div>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <Login
        onLoginSuccess={handleLocalLogin}
        externalError={authError}
        language={language}
        setLanguage={setLanguage}
        t={t}
      />
    );
  }

  return (
    <div className="app-container">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          if (activeTab === 'reports' && tab !== 'reports') {
            lockFinance();
          }
          setActiveTab(tab);
          if (tab === 'inventory') {
            setInventoryFilter('All');
          }
        }}
        currentRole={currentRole}
        language={language}
        t={t}
      />

      <div className="main-content">
        <Header
          currentRole={currentRole}
          currentUser={currentUser}
          onLogout={handleLogout}
          language={language}
          setLanguage={setLanguage}
          t={t}
        />
        {renderActiveView()}
        <Toast toast={toast} onClose={hideToast} />
      </div>
    </div>
  );
}

export default App;
