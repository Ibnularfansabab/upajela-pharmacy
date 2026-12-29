import React, { useEffect, useMemo, useState } from 'react';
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
import Settings from './components/Settings';
import SellingHistory from './components/SellingHistory';
import Toast from './components/Toast';
import { translations } from './utils/translations';
import { formatDateOnly } from './utils/dateUtils';
import { generateDailyReport } from './utils/financialReports';
import { rebuildCustomerHistoryTimeline, summarizeCustomerBalances } from './utils/customerHistory';
import { rebuildCompanyTransactionTimeline, summarizeCompanyBalances } from './utils/companyHistory';
import {
  addOrMergeBatchByExpiry,
  formatBatchLabel,
  normalizeMedicineRecord,
  getMedicineTotalStock,
  findDuplicateMedicine,
  deductExpiredBatchStock,
  normalizeExpiryDateString,
} from './utils/inventoryBatchUtils';
import { useToast } from './utils/toast';
import {
  collectUniqueSuggestions,
  getStoredAddresses,
  recordAddressSuggestion,
} from './utils/suggestionUtils';
import {
  subscribeMedicines,
  upsertMedicine,
  upsertMany as upsertMedicines,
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
            ? tx.items.map((item) => ({
                id: item.id,
                medicineId: item.medicineId,
                name: item.name,
                batchNumber: item.batchNumber,
                batchNo: item.batchNo,
                quantity: item.quantity,
                price: item.price,
                cost: item.cost,
              }))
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
            ? tx.items.map((item) => ({
                id: item.id,
                medicineId: item.medicineId,
                name: item.name,
                batchNumber: item.batchNumber,
                batchNo: item.batchNo,
                quantity: item.quantity,
                price: item.price,
                cost: item.cost,
              }))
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
  const returnCredit = Number(hasHistory ? historySummary.returnCredit : (source.returnCredit ?? 0));

  return {
    ...source,
    contact: source.contact || '',
    address: source.address || '',
    totalPurchaseAmount,
    amountPaid,
    dueAmount,
    returnCredit,
    replacementRequests: Array.isArray(source.replacementRequests) ? source.replacementRequests : [],
    transactionHistory: historySummary.transactionHistory,
  };
};

const withTime = (value) => {
  const day = (value || '').slice(0, 10) || formatDateOnly();
  if (day === formatDateOnly()) {
    return new Date().toISOString();
  }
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

  const navigateTab = (tab) => {
    if (activeTab === 'reports' && tab !== 'reports') {
      lockFinance();
    }
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab === 'inventory') {
      setInventoryFilter('All');
    }
  };

  const goToDashboard = () => navigateTab('dashboard');

  const { toast, hide: hideToast, notify } = useToast();

  const [medicines, setMedicines] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [rawCustomers, setRawCustomers] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [shopBalance, setShopBalance] = useState(0);
  const [returns, setReturns] = useState([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [inventoryFilter, setInventoryFilter] = useState('All');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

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
    if (
      currentRole === 'Staff' &&
      (activeTab === 'reports' || activeTab === 'users' || activeTab === 'settings')
    ) {
      setActiveTab('dashboard');
    }
  }, [currentRole, activeTab]);

  // Authentication Handlers
  const handleLocalLogin = (session) => {
    const role = session?.role === 'Admin' ? 'Admin' : 'Staff';
    setCurrentUser(session);
    setLocalRole(role);
    setLocalLoggedIn(true);
    localStorage.setItem('shabab_role', role);
    localStorage.setItem('shabab_logged_in', 'true');
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    lockFinance();
    setMobileMenuOpen(false);
    await signOutSession();
    if (!isFirebaseConfigured) {
      setLocalLoggedIn(false);
    }
    setActiveTab('dashboard');
  };

  // Inventory Management handlers
  const handleAddMedicine = async (newMed) => {
    try {
      const duplicate = findDuplicateMedicine(medicines, newMed?.name, newMed?.companyName);
      if (duplicate) {
        const incomingExpiry = normalizeExpiryDateString(newMed?.batches?.[0]?.expiryDate ?? newMed?.expiryDate);
        const sourceBatch = newMed?.batches?.[0] || {};
        const { medicine: updated } = addOrMergeBatchByExpiry(duplicate, {
          quantity: sourceBatch.quantity ?? newMed.stock ?? 0,
          purchaseCost: sourceBatch.purchaseCost ?? newMed.cost ?? 0,
          sellingPrice: sourceBatch.sellingPrice ?? newMed.price ?? 0,
          location: sourceBatch.location ?? newMed.location ?? '',
          expiryDate: incomingExpiry,
          stockInDate: sourceBatch.stockInDate || new Date().toISOString(),
          purchaseDate: sourceBatch.purchaseDate || new Date().toISOString(),
          notes: sourceBatch.notes || newMed.description || '',
        });
        await upsertMedicine(updated);
        return updated;
      }
      const normalized = normalizeMedicineRecord(newMed);
      await upsertMedicine(normalized);
      return normalized;
    } catch (error) {
      console.error('Failed to add medicine:', error);
      notify(error?.message || 'Failed to add medicine. Please try again.', 'error');
      throw error;
    }
  };

  const handleUpdateMedicine = async (updatedMed) => {
    try {
      const normalized = normalizeMedicineRecord({ ...updatedMed, batches: updatedMed.batches || [] });
      await upsertMedicine(normalized);
    } catch (error) {
      console.error('Failed to update medicine:', error);
      notify(error?.message || 'Failed to update medicine. Please try again.', 'error');
      throw error;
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

  const seedCustomerOpeningDueIfNeeded = (customer) => {
    const history = Array.isArray(customer?.paymentHistory) ? [...customer.paymentHistory] : [];
    const due = Number(customer?.dueAmount ?? customer?.totalDue ?? 0);
    if (history.length === 0 && due > 0) {
      const createdAt = customer?.createdAt || new Date(0).toISOString();
      history.push({
        id: `opening-due-${customer?.id || Date.now()}`,
        type: 'opening_due',
        createdAt,
        purchaseDate: createdAt,
        totalPurchaseAmount: Number(customer?.totalPurchaseAmount || due),
        cashPaid: 0,
        dueCreated: due,
        notes: 'Opening Balance',
      });
    }
    return history;
  };

  const seedCompanyOpeningDueIfNeeded = (company) => {
    const history = Array.isArray(company?.transactionHistory) ? [...company.transactionHistory] : [];
    const due = Number(company?.dueAmount || 0);
    if (history.length === 0 && due > 0) {
      const createdAt = company?.createdAt || new Date(0).toISOString();
      history.push({
        id: `opening-due-${company?.id || Date.now()}`,
        type: 'purchase',
        createdAt,
        date: createdAt.slice(0, 10),
        products: [{ name: 'Opening Balance', quantity: 1 }],
        totalAmount: Number(company?.totalPurchaseAmount || due),
        amountPaid: Number(company?.amountPaid || 0),
        dueAmount: due,
      });
    }
    return history;
  };

  const handleAddCustomer = async (newCustomer) => {
    try {
      const createdAt = newCustomer.createdAt || new Date().toISOString();
      const initialDue = Number(newCustomer.dueAmount ?? newCustomer.totalDue ?? 0);
      const seededHistory = Array.isArray(newCustomer.paymentHistory) && newCustomer.paymentHistory.length > 0
        ? newCustomer.paymentHistory
        : (initialDue > 0 ? [{
            id: `opening-due-${newCustomer.id || Date.now()}`,
            type: 'opening_due',
            createdAt,
            purchaseDate: createdAt,
            totalPurchaseAmount: initialDue,
            cashPaid: 0,
            dueCreated: initialDue,
            notes: 'Opening Balance',
          }] : []);
      const normalizedCustomer = normalizeCustomer({
        ...newCustomer,
        createdAt,
        paymentHistory: seededHistory,
      });
      await upsertCustomer(normalizedCustomer);
      if (normalizedCustomer.address) {
        recordAddressSuggestion(normalizedCustomer.address);
      }
    } catch (error) {
      console.error('Failed to add customer:', error);
      notify(error?.message || 'Failed to add customer. Please try again.', 'error');
    }
  };

  const handleUpdateCustomer = async (updatedCustomer) => {
    try {
      const normalizedCustomer = normalizeCustomer(updatedCustomer);
      await upsertCustomer(normalizedCustomer);
      if (normalizedCustomer.address) {
        recordAddressSuggestion(normalizedCustomer.address);
      }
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

  const handleReceivePayment = async (customerId, amount, paymentDate) => {
    try {
      await commitCustomerPaymentAtomic({
        customerId,
        applyPayment: (customer) => {
          const normalizedCustomer = normalizeCustomer(customer);
          const requestedPayment = Math.max(0, Number(amount || 0));
          const paymentDateValue = paymentDate || new Date().toISOString();
          const previousDue = Number(normalizedCustomer.dueAmount || 0);
          const paymentAmount = previousDue > 0 ? Math.min(requestedPayment, previousDue) : 0;
          if (paymentAmount <= 0) {
            throw new Error('Customer has no remaining due or payment amount is invalid.');
          }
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

          const nextHistory = seedCustomerOpeningDueIfNeeded(normalizedCustomer);
          const openEntryIndex = nextHistory.slice().reverse().findIndex((entry) => entry.type === 'sale' && Number(entry.remainingDue || 0) > 0);
          const targetIndex = openEntryIndex >= 0 ? nextHistory.length - 1 - openEntryIndex : -1;
          const affectedInvoice = targetIndex >= 0 ? nextHistory[targetIndex].invoiceNumber : null;
          const targetPreviousDue = targetIndex >= 0
            ? Number(nextHistory[targetIndex].remainingDue ?? nextHistory[targetIndex].totalOutstandingDue ?? normalizedCustomer.dueAmount ?? 0)
            : previousDue;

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
            shopBalanceDelta: paymentAmount,
            updatedCustomer: {
              ...normalizedCustomer,
              totalPurchaseAmount: rebuiltSummary.totalPurchaseAmount,
              cashPaid: rebuiltSummary.cashPaid,
              dueAmount: rebuiltSummary.dueAmount,
              totalDue: rebuiltSummary.totalDue,
              dueEntries: nextEntries,
              paymentHistory: rebuiltSummary.paymentHistory,
            },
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
      const totalRefund = Number(returnRecords.reduce((sum, r) => sum + Number(r.refundAmount || 0), 0).toFixed(2));
      const isDueOrPartial = originalTransaction?.paymentType === 'due' || originalTransaction?.paymentType === 'partial';

      const { updatedMedicines, updatedCustomers } = await commitReturnAtomic({
        returnRecords,
        originalTransaction,
        returnItems,
        applyMedicineReturn: (medicine, medReturnItems) => {
          const normalized = normalizeMedicineRecord(medicine);
          const runningBatches = normalized.batches.map((b) => ({ ...b }));
          for (const r of medReturnItems) {
            const targetBatchNo = Number(r.batchNumber || 0);
            const idx = runningBatches.findIndex((b) => Number(b.batchNumber || 0) === targetBatchNo);
            if (idx >= 0) {
              runningBatches[idx] = {
                ...runningBatches[idx],
                quantity: Number(runningBatches[idx].quantity || 0) + Number(r.quantity || 0),
              };
            } else {
              const fallbackNo = targetBatchNo || (runningBatches.length + 1);
              runningBatches.push({
                id: `batch-${fallbackNo}`,
                batchNumber: fallbackNo,
                batchLabel: formatBatchLabel(fallbackNo),
                quantity: Number(r.quantity || 0),
                purchaseCost: Number(normalized.cost || 0),
                sellingPrice: Number(normalized.price || 0),
                location: normalized.location || '',
                stockInDate: new Date().toISOString(),
                purchaseDate: new Date().toISOString(),
                notes: 'Restored via Return',
              });
            }
          }
          return normalizeMedicineRecord({
            ...normalized,
            batches: runningBatches,
            stock: getMedicineTotalStock({ batches: runningBatches }),
          });
        },
        applyCustomerReturn: (customer) => {
          const normalized = normalizeCustomer(customer);
          const previousDue = isDueOrPartial ? Number(normalized.dueAmount || 0) : 0;
          const dueAdjustment = isDueOrPartial ? Number(Math.min(previousDue, totalRefund).toFixed(2)) : 0;
          const newDue = isDueOrPartial ? Number(Math.max(0, previousDue - dueAdjustment).toFixed(2)) : Number(normalized.dueAmount || 0);
          const cashRefund = Number((totalRefund - dueAdjustment).toFixed(2));

          const nextHistory = seedCustomerOpeningDueIfNeeded(normalized);
          nextHistory.push({
            id: `return-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            type: 'return',
            createdAt: new Date().toISOString(),
            purchaseDate: new Date().toISOString(),
            invoiceNumber: originalTransaction.id,
            products: returnItems.map((r) => {
              const originalItem = originalTransaction.items.find(
                (i) => (i.medicineId || i.id) === r.medicineId && Number(i.batchNumber || 0) === Number(r.batchNumber || 0)
              );
              return {
                medicineId: r.medicineId,
                name: originalItem?.name || '',
                batchNumber: r.batchNumber,
                quantity: r.quantity,
                price: originalItem?.price || 0,
              };
            }),
            totalPurchaseAmount: totalRefund,
            dueAdjustment,
            cashRefund,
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
              totalPurchaseAmount: rebuilt.totalPurchaseAmount,
              cashPaid: rebuilt.cashPaid,
              dueAmount: rebuilt.dueAmount,
              totalDue: rebuilt.totalDue,
              paymentHistory: rebuilt.paymentHistory,
            },
          };
        },
      });

      const role = currentRoleRef.current || 'Staff';
      const runningStockMap = new Map(
        medicines.map((m) => [m.id, getMedicineTotalStock({ batches: m.batches })])
      );
      returnRecords.forEach((record) => {
        const medicine = medicines.find((m) => m.id === record.medicineId);
        const previousStock = runningStockMap.get(record.medicineId) ?? 0;
        const newStock = previousStock + Number(record.returnQuantity || 0);
        runningStockMap.set(record.medicineId, newStock);

        addInventoryHistoryRecord({
          medicineName: record.medicineName,
          companyName: medicine?.companyName || '-',
          category: medicine?.category || '-',
          animalType: medicine?.animalType || '-',
          batchNo: record.batchLabel,
          batchLabel: record.batchLabel,
          previousStock,
          addedQuantity: record.returnQuantity,
          newTotalStock: newStock,
          purchaseCost: Number(medicine?.cost || 0),
          sellingPrice: Number(record.refundAmount || 0) / Math.max(1, Number(record.returnQuantity || 1)),
          totalAmount: record.refundAmount,
          shelfLocation: medicine?.location || '-',
          addedBy: role,
          action: 'Return',
        }, role);

        addMedicineHistoryRecord({
          medicineId: record.medicineId,
          medicineName: record.medicineName,
          genericName: medicine?.genericName || '-',
          category: medicine?.category || '-',
          animalType: medicine?.animalType || '-',
          action: 'Returned',
          previousStock,
          addedQuantity: record.returnQuantity,
          currentStock: newStock,
          purchaseCost: Number(medicine?.cost || 0),
          sellingPrice: Number(record.refundAmount || 0) / Math.max(1, Number(record.returnQuantity || 1)),
          shelfLocation: medicine?.location || '-',
          batchNo: record.batchLabel,
          supplier: medicine?.companyName || '-',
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
      const initialPaid = Number(normalizedCompany.amountPaid || 0);
      await commitCompanyUpdateAtomic(
        normalizedCompany.id,
        () => ({
          company: normalizedCompany,
          shopBalanceDelta: initialPaid > 0 ? -initialPaid : 0,
        }),
        normalizedCompany
      );
      if (normalizedCompany.address) {
        recordAddressSuggestion(normalizedCompany.address);
      }

      if (normalizedCompany.totalPurchaseAmount > 0 || initialPaid > 0) {
        const role = currentRoleRef.current || 'Staff';
        const firstPurchase = normalizedCompany.transactionHistory.find((tx) => tx.type === 'purchase');
        const medicineNames = Array.isArray(firstPurchase?.products)
          ? firstPurchase.products.map((p) => p.name).join(', ')
          : '-';
        const quantity = Array.isArray(firstPurchase?.products)
          ? firstPurchase.products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0)
          : 0;
        addCompanyHistoryRecord({
          companyName: normalizedCompany.name,
          medicineNames,
          quantity,
          totalAmount: normalizedCompany.totalPurchaseAmount,
          amountPaid: initialPaid,
          remainingPayable: normalizedCompany.dueAmount,
          paymentStatus: normalizedCompany.dueAmount <= 0 ? 'Paid' : initialPaid > 0 ? 'Partial' : 'Due',
          addedBy: role,
        }, role);
      }
    } catch (error) {
      console.error('Failed to add company:', error);
      notify(error?.message || 'Failed to add company. Please try again.', 'error');
    }
  };

  const handleUpdateCompany = async (updatedCompany, previousName = '') => {
    try {
      const normalizedCompany = normalizeCompany(updatedCompany);
      await upsertCompany(normalizedCompany);
      if (normalizedCompany.address) {
        recordAddressSuggestion(normalizedCompany.address);
      }

      const oldKey = String(previousName || '').trim().toLowerCase();
      const newName = String(normalizedCompany.name || '').trim();
      if (oldKey && newName && oldKey !== newName.toLowerCase()) {
        const medsToRename = medicines
          .filter((m) => String(m?.companyName || '').trim().toLowerCase() === oldKey)
          .map((m) => ({ ...m, companyName: newName }));
        if (medsToRename.length > 0) {
          await upsertMedicines(medsToRename);
        }
      }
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
      const amountPaid = Math.max(0, Number(summary?.amountPaid || 0));
      const purchaseDate = summary?.purchaseDate || formatDateOnly();
      let purchaseTx = null;
      let appliedCredit = 0;

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);
        const availableCredit = Number(normalizedCompany.returnCredit || 0);
        const remainderAfterCash = Number(Math.max(0, totalAmount - amountPaid).toFixed(2));
        appliedCredit = Number(Math.min(availableCredit, remainderAfterCash).toFixed(2));
        const dueAmount = Number(Math.max(0, remainderAfterCash - appliedCredit).toFixed(2));

        purchaseTx = {
          id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'purchase',
          createdAt: withTime(purchaseDate),
          date: purchaseDate,
          products: Array.isArray(summary?.products) ? summary.products : [],
          totalAmount,
          creditUsed: appliedCredit,
          amountPaid,
          dueAmount,
          dueDate: summary?.dueDate || null,
          paymentDate: dueAmount <= 0 ? purchaseDate : null,
          note: appliedCredit > 0 ? `Used ৳${appliedCredit.toFixed(2)} expired return credit` : '',
          totalOutstandingDue: Number((normalizedCompany.dueAmount + dueAmount).toFixed(2)),
        };

        const rebuilt = summarizeCompanyBalances([...baseHistory, purchaseTx]);
        return {
          shopBalanceDelta: amountPaid > 0 ? -amountPaid : 0,
          company: {
            ...normalizedCompany,
            totalPurchaseAmount: rebuilt.totalPurchaseAmount,
            amountPaid: rebuilt.amountPaid,
            dueAmount: rebuilt.dueAmount,
            returnCredit: rebuilt.returnCredit,
            transactionHistory: rebuilt.transactionHistory,
          },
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
        amountPaid: Number((amountPaid + appliedCredit).toFixed(2)),
        remainingPayable: Number(purchaseTx?.dueAmount ?? 0),
        paymentStatus: (purchaseTx?.dueAmount ?? 0) <= 0 ? 'Paid' : 'Due',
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

  const handleInventoryCompanyPurchase = async ({ companyName, medicineName, quantity, unitCost, purchaseDate }) => {
    const cleanName = String(companyName || '').trim();
    if (!cleanName || cleanName === '-') return;

    try {
      const existingCompany = companies.find(
        (c) => String(c?.name || '').trim().toLowerCase() === cleanName.toLowerCase()
      );
      const companyId = existingCompany?.id || `COMP-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`;
      const qty = Math.max(0, Number(quantity || 0));
      const cost = Math.max(0, Number(unitCost || 0));
      const totalAmount = Number((qty * cost).toFixed(2));
      if (qty <= 0 || totalAmount <= 0) return;

      const dateStr = purchaseDate || formatDateOnly();
      let purchaseTx = null;
      let appliedCredit = 0;

      const baseCompany = {
        id: companyId,
        name: cleanName,
        contact: '',
        address: '',
        totalPurchaseAmount: 0,
        amountPaid: 0,
        dueAmount: 0,
        returnCredit: 0,
        transactionHistory: [],
      };

      const newCompanyState = await commitCompanyUpdateAtomic(
        companyId,
        (company) => {
          const normalizedCompany = normalizeCompany(company);
          const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);
          const availableCredit = Number(normalizedCompany.returnCredit || 0);
          appliedCredit = Number(Math.min(availableCredit, totalAmount).toFixed(2));
          const dueAmount = Number(Math.max(0, totalAmount - appliedCredit).toFixed(2));

          purchaseTx = {
            id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
            type: 'purchase',
            createdAt: withTime(dateStr),
            date: dateStr,
            products: [{ name: medicineName || '-', quantity: qty, cost }],
            totalAmount,
            creditUsed: appliedCredit,
            amountPaid: 0,
            dueAmount,
            dueDate: null,
            paymentDate: dueAmount <= 0 ? dateStr : null,
            note: appliedCredit > 0 ? `Used ৳${appliedCredit.toFixed(2)} expired return credit` : '',
            totalOutstandingDue: Number((normalizedCompany.dueAmount + dueAmount).toFixed(2)),
          };

          const rebuilt = summarizeCompanyBalances([...baseHistory, purchaseTx]);
          return {
            ...normalizedCompany,
            totalPurchaseAmount: rebuilt.totalPurchaseAmount,
            amountPaid: rebuilt.amountPaid,
            dueAmount: rebuilt.dueAmount,
            returnCredit: rebuilt.returnCredit,
            transactionHistory: rebuilt.transactionHistory,
          };
        },
        baseCompany
      );

      if (purchaseTx) {
        const role = currentRoleRef.current || 'Staff';
        addCompanyHistoryRecord({
          companyName: newCompanyState.name,
          medicineNames: medicineName || '-',
          quantity: qty,
          totalAmount,
          amountPaid: appliedCredit,
          remainingPayable: Number(purchaseTx.dueAmount || 0),
          paymentStatus: Number(purchaseTx.dueAmount || 0) <= 0 ? 'Paid (Credit)' : 'Due',
          addedBy: role,
        }, role);

        await insertCompanyTransaction({
          ...purchaseTx,
          company_id: companyId,
          totalOutstandingDue: newCompanyState.dueAmount,
        });
      }
    } catch (error) {
      console.error('Failed to sync inventory purchase to company panel:', error);
      notify(error?.message || 'Failed to update company due amount.', 'error');
    }
  };

  const handleRecordCompanyPayment = async (companyId, amount, paymentDate, paymentMeta = {}) => {
    try {
      const requestedPayment = Math.max(0, Number(amount || 0));
      const paymentDateValue = paymentDate || formatDateOnly();
      const paymentMethod = String(paymentMeta?.paymentMethod || 'Cash').trim();
      const note = String(paymentMeta?.note || '').trim();
      let paymentTx = null;
      let appliedPayment = 0;

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);
        const previousDue = Number(normalizedCompany.dueAmount || 0);
        appliedPayment = previousDue > 0 ? Number(Math.min(requestedPayment, previousDue).toFixed(2)) : 0;
        if (appliedPayment <= 0) {
          throw new Error('Company has no payable due or payment amount is invalid.');
        }
        const nextDue = Number(Math.max(0, previousDue - appliedPayment).toFixed(2));

        paymentTx = {
          id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'payment',
          createdAt: withTime(paymentDateValue),
          date: paymentDateValue,
          amount: appliedPayment,
          paymentMethod,
          note,
          previousDue,
          remainingDue: nextDue,
          totalOutstandingDue: nextDue,
        };

        const rebuilt = summarizeCompanyBalances([...baseHistory, paymentTx]);
        return {
          shopBalanceDelta: appliedPayment > 0 ? -appliedPayment : 0,
          company: {
            ...normalizedCompany,
            totalPurchaseAmount: rebuilt.totalPurchaseAmount,
            amountPaid: rebuilt.amountPaid,
            dueAmount: rebuilt.dueAmount,
            transactionHistory: rebuilt.transactionHistory,
          },
        };
      });

      const role = currentRoleRef.current || 'Staff';
      addCompanyHistoryRecord({
        companyName: newCompanyState.name,
        medicineNames: '-',
        quantity: 0,
        totalAmount: 0,
        amountPaid: appliedPayment,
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
      let editedTx = null;
      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        let paidDelta = 0;
        const nextHistory = (normalizedCompany.transactionHistory || []).map((tx) => {
          if (tx.id !== txId || tx.type !== 'purchase') return tx;

          const totalAmount = Math.max(0, Number(updated.totalAmount || 0));
          const amountPaid = Math.max(0, Number(updated.amountPaid || 0));
          const oldPaid = Number(tx.amountPaid || 0);
          paidDelta = Number((amountPaid - oldPaid).toFixed(2));
          const purchaseDate = updated.purchaseDate || tx.date;
          const prevDateOnly = String(tx.date || tx.createdAt || '').slice(0, 10);
          const nextDateOnly = String(purchaseDate || '').slice(0, 10);
          const createdAt = nextDateOnly && nextDateOnly !== prevDateOnly
            ? withTime(purchaseDate)
            : (tx.createdAt || withTime(purchaseDate));

          editedTx = {
            ...tx,
            products: Array.isArray(updated.products) ? updated.products : tx.products,
            totalAmount,
            amountPaid,
            dueAmount: Number(Math.max(0, totalAmount - amountPaid).toFixed(2)),
            createdAt,
            date: purchaseDate,
            paymentDate: amountPaid >= totalAmount ? purchaseDate : (tx.paymentDate || null),
          };
          return editedTx;
        });
        const rebuilt = summarizeCompanyBalances(nextHistory);
        return {
          shopBalanceDelta: paidDelta !== 0 ? -paidDelta : 0,
          company: {
            ...normalizedCompany,
            totalPurchaseAmount: rebuilt.totalPurchaseAmount,
            amountPaid: rebuilt.amountPaid,
            dueAmount: rebuilt.dueAmount,
            transactionHistory: rebuilt.transactionHistory,
          },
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
        remainingPayable: Number(Math.max(0, totalAmount - amountPaid).toFixed(2)),
        paymentStatus: amountPaid >= totalAmount ? 'Paid' : 'Due',
        addedBy: role,
      }, role);

      if (editedTx) {
        await insertCompanyTransaction({
          ...editedTx,
          company_id: companyId,
          totalOutstandingDue: newCompanyState.dueAmount,
        });
      }
    } catch (error) {
      console.error('Failed to edit company transaction:', error);
      notify(error?.message || 'Failed to edit company transaction. Please try again.', 'error');
    }
  };

  const handleCompanyExpiryReturn = async ({ companyId, items }) => {
    try {
      const targetCompany = companies.find((c) => c.id === companyId);
      if (!targetCompany) {
        throw new Error('Company not found.');
      }
      const cleanItems = (Array.isArray(items) ? items : []).filter((item) => Number(item?.quantity || 0) > 0);
      if (cleanItems.length === 0) {
        throw new Error('Select at least one expired item and quantity to return.');
      }

      const medWorkMap = new Map(medicines.map((m) => [m.id, normalizeMedicineRecord(m)]));
      const deductedLines = [];
      const touchedMedIds = new Set();

      for (const item of cleanItems) {
        const med = medWorkMap.get(item.medicineId);
        if (!med) {
          throw new Error('Medicine not found in inventory.');
        }
        const { medicine: nextMed, deductedLine } = deductExpiredBatchStock(med, item.batchNumber, item.quantity);
        medWorkMap.set(med.id, nextMed);
        touchedMedIds.add(med.id);
        deductedLines.push(deductedLine);
      }

      const updatedMedicines = [...touchedMedIds].map((id) => medWorkMap.get(id)).filter(Boolean);
      const totalReturnCost = Number(
        deductedLines.reduce((sum, line) => sum + Number(line.totalCost || 0), 0).toFixed(2)
      );
      if (totalReturnCost < 0) {
        throw new Error('Invalid return total.');
      }

      await upsertMedicines(updatedMedicines);

      const nowIso = new Date().toISOString();
      const today = formatDateOnly();
      let returnTx = null;

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);

        returnTx = {
          id: `ctx-ret-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'expiry_return',
          createdAt: nowIso,
          date: today,
          products: deductedLines.map((line) => ({
            medicineId: line.medicineId,
            name: line.medicineName,
            batchNumber: line.batchNumber,
            batchLabel: line.batchLabel,
            expiryDate: line.expiryDate,
            quantity: line.quantity,
            unitCost: line.unitCost,
            totalCost: line.totalCost,
          })),
          totalAmount: totalReturnCost,
          creditAmount: totalReturnCost,
          note: `Expired stock returned to ${normalizedCompany.name}`,
        };

        const rebuilt = summarizeCompanyBalances([...baseHistory, returnTx]);
        return {
          ...normalizedCompany,
          totalPurchaseAmount: rebuilt.totalPurchaseAmount,
          amountPaid: rebuilt.amountPaid,
          dueAmount: rebuilt.dueAmount,
          returnCredit: rebuilt.returnCredit,
          transactionHistory: rebuilt.transactionHistory,
        };
      });

      const role = currentRoleRef.current || 'Staff';
      for (const line of deductedLines) {
        const updatedMed = medWorkMap.get(line.medicineId);
        addInventoryHistoryRecord({
          medicineName: line.medicineName,
          companyName: newCompanyState.name,
          category: updatedMed?.category || '-',
          animalType: updatedMed?.animalType || 'Other',
          batchNo: line.batchLabel,
          batchLabel: line.batchLabel,
          previousStock: line.previousBatchStock,
          addedQuantity: -line.quantity,
          newTotalStock: updatedMed?.stock ?? line.newBatchStock,
          purchaseCost: line.unitCost,
          sellingPrice: Number(updatedMed?.price || 0),
          totalAmount: line.totalCost,
          shelfLocation: updatedMed?.location || '-',
          addedBy: role,
          action: 'Returned to Company',
          notes: `Expired (${line.expiryDate}) returned to ${newCompanyState.name}`,
        }, role);

        addMedicineHistoryRecord({
          medicineId: line.medicineId,
          medicineName: line.medicineName,
          genericName: updatedMed?.genericName || '',
          category: updatedMed?.category || '-',
          animalType: updatedMed?.animalType || 'Other',
          action: 'Returned to Company',
          previousStock: line.previousBatchStock,
          addedQuantity: -line.quantity,
          currentStock: updatedMed?.stock ?? line.newBatchStock,
          purchaseCost: line.unitCost,
          sellingPrice: Number(updatedMed?.price || 0),
          shelfLocation: updatedMed?.location || '-',
          batchNo: line.batchLabel,
          supplier: newCompanyState.name,
          notes: `Expired batch (${line.expiryDate}) returned to company — credit ৳${line.totalCost.toFixed(2)}`,
        }, role);
      }

      if (returnTx) {
        addCompanyHistoryRecord({
          companyName: newCompanyState.name,
          medicineNames: deductedLines.map((l) => `${l.medicineName} (${l.batchLabel})`).join(', '),
          quantity: deductedLines.reduce((sum, l) => sum + Number(l.quantity || 0), 0),
          totalAmount: totalReturnCost,
          amountPaid: 0,
          remainingPayable: newCompanyState.dueAmount,
          paymentStatus: 'Expiry Return Credit',
          addedBy: role,
        }, role);

        await insertCompanyTransaction({
          ...returnTx,
          company_id: companyId,
          totalOutstandingDue: newCompanyState.dueAmount,
        });
      }

      notify(
        `Returned ${deductedLines.reduce((s, l) => s + l.quantity, 0)} expired unit(s) to ${newCompanyState.name}. Return credit: ৳${totalReturnCost.toFixed(2)}`,
        'success'
      );
      return { totalReturnCost, returnCredit: newCompanyState.returnCredit, deductedLines, company: newCompanyState };
    } catch (error) {
      console.error('Failed to return expired medicine to company:', error);
      notify(error?.message || 'Failed to return expired medicine.', 'error');
      throw error;
    }
  };

  const handleAddMedicineWithCompanyCredit = async ({ companyId, medicineInput, requestId = null }) => {
    try {
      const targetCompany = companies.find((c) => c.id === companyId);
      if (!targetCompany) {
        throw new Error('Company not found.');
      }

      const medName = String(medicineInput?.name || '').trim();
      const qty = Math.max(0, parseInt(medicineInput?.stock, 10) || 0);
      const price = Number(medicineInput?.price || 0);
      const cost = Number(medicineInput?.cost || 0);
      const expiryDate = normalizeExpiryDateString(medicineInput?.expiryDate);
      const cashPaidInput = Math.max(0, Number(medicineInput?.cashPaid || 0));

      if (!medName || qty <= 0 || cost < 0 || price < 0) {
        throw new Error('Please provide medicine name, valid quantity (> 0), cost, and selling price.');
      }

      const nowIso = new Date().toISOString();
      const today = formatDateOnly();
      const role = currentRoleRef.current || 'Staff';
      const existingMed = findDuplicateMedicine(medicines, medName, targetCompany.name);

      let savedMed = null;
      let addedBatchLabel = 'Batch 1';
      let previousTotalStock = 0;

      if (existingMed) {
        const normalizedExisting = normalizeMedicineRecord(existingMed);
        previousTotalStock = Number(normalizedExisting.stock || 0);
        const { medicine: mergedMed, batch: targetBatch } = addOrMergeBatchByExpiry(normalizedExisting, {
          quantity: qty,
          purchaseCost: cost,
          sellingPrice: price,
          location: normalizedExisting.location || '',
          expiryDate,
          stockInDate: nowIso,
          purchaseDate: nowIso,
          notes: medicineInput?.description?.trim() || 'Added via Company Return Credit',
        });
        savedMed = mergedMed;
        addedBatchLabel = targetBatch?.batchLabel || formatBatchLabel(targetBatch?.batchNumber);
      } else {
        savedMed = normalizeMedicineRecord({
          id: `MED-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`,
          name: medName,
          companyName: targetCompany.name,
          genericName: String(medicineInput?.genericName || '').trim(),
          category: medicineInput?.category || 'Tablet',
          animalType: medicineInput?.animalType || 'Other',
          price,
          cost,
          stock: qty,
          location: '',
          description: String(medicineInput?.description || '').trim(),
          batches: [{
            batchNumber: 1,
            batchLabel: 'Batch 1',
            quantity: qty,
            purchaseCost: cost,
            sellingPrice: price,
            location: '',
            expiryDate,
            stockInDate: nowIso,
            purchaseDate: nowIso,
            notes: 'Added via Company Return Credit',
          }],
        });
      }

      const totalAmount = Number((qty * cost).toFixed(2));
      let creditUsed = 0;
      let amountPaid = 0;
      let dueAmount = 0;
      let purchaseTx = null;

      await upsertMedicine(savedMed);

      const newCompanyState = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);
        const availableCredit = Number(normalizedCompany.returnCredit || 0);
        creditUsed = Number(Math.min(availableCredit, totalAmount).toFixed(2));
        const remainderAfterCredit = Number(Math.max(0, totalAmount - creditUsed).toFixed(2));
        amountPaid = Number(Math.min(remainderAfterCredit, cashPaidInput).toFixed(2));
        dueAmount = Number(Math.max(0, remainderAfterCredit - amountPaid).toFixed(2));

        purchaseTx = {
          id: `ctx-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'purchase',
          createdAt: nowIso,
          date: today,
          products: [{
            name: savedMed.name,
            quantity: qty,
            cost,
            expiryDate,
          }],
          totalAmount,
          creditUsed,
          amountPaid,
          dueAmount,
          dueDate: null,
          paymentDate: dueAmount <= 0 ? today : null,
          note: creditUsed > 0 ? `Used ৳${creditUsed.toFixed(2)} expired return credit` : '',
        };

        const rebuilt = summarizeCompanyBalances([...baseHistory, purchaseTx]);
        const nextRequests = Array.isArray(normalizedCompany.replacementRequests)
          ? normalizedCompany.replacementRequests.map((req) => (
              requestId && req.id === requestId
                ? {
                    ...req,
                    status: 'Fulfilled',
                    fulfilledAt: nowIso,
                    fulfilledProductName: savedMed.name,
                    fulfilledQuantity: qty,
                    creditApplied: creditUsed,
                  }
                : req
            ))
          : [];
        return {
          shopBalanceDelta: amountPaid > 0 ? -amountPaid : 0,
          company: {
            ...normalizedCompany,
            totalPurchaseAmount: rebuilt.totalPurchaseAmount,
            amountPaid: rebuilt.amountPaid,
            dueAmount: rebuilt.dueAmount,
            returnCredit: rebuilt.returnCredit,
            replacementRequests: nextRequests,
            transactionHistory: rebuilt.transactionHistory,
          },
        };
      });

      addInventoryHistoryRecord({
        medicineName: savedMed.name,
        companyName: targetCompany.name,
        category: savedMed.category,
        animalType: savedMed.animalType,
        batchNo: addedBatchLabel,
        batchLabel: addedBatchLabel,
        previousStock: previousTotalStock,
        addedQuantity: qty,
        newTotalStock: savedMed.stock,
        purchaseCost: cost,
        sellingPrice: price,
        totalAmount,
        shelfLocation: savedMed.location || '',
        addedBy: role,
        action: existingMed ? 'Stock In' : 'Created',
        notes: creditUsed > 0 ? `Added using ৳${creditUsed.toFixed(2)} company return credit` : '',
      }, role);

      addMedicineHistoryRecord({
        medicineId: savedMed.id,
        medicineName: savedMed.name,
        genericName: savedMed.genericName,
        category: savedMed.category,
        animalType: savedMed.animalType,
        action: existingMed ? 'Stock In' : 'Created',
        previousStock: previousTotalStock,
        addedQuantity: qty,
        currentStock: savedMed.stock,
        purchaseCost: cost,
        sellingPrice: price,
        shelfLocation: savedMed.location || '',
        batchNo: addedBatchLabel,
        supplier: targetCompany.name,
        notes: creditUsed > 0
          ? `Added with ৳${creditUsed.toFixed(2)} expired return credit (Exp: ${expiryDate || 'None'})`
          : `Added via Company Panel (Exp: ${expiryDate || 'None'})`,
      }, role);

      if (purchaseTx) {
        addCompanyHistoryRecord({
          companyName: newCompanyState.name,
          medicineNames: savedMed.name,
          quantity: qty,
          totalAmount,
          amountPaid: Number((amountPaid + creditUsed).toFixed(2)),
          remainingPayable: dueAmount,
          paymentStatus: dueAmount <= 0 ? 'Paid' : 'Due',
          addedBy: role,
        }, role);

        await insertCompanyTransaction({
          ...purchaseTx,
          company_id: companyId,
          totalOutstandingDue: newCompanyState.dueAmount,
        });
      }

      notify(
        `Added ${savedMed.name} (${qty} units) to inventory. Return credit applied: ৳${creditUsed.toFixed(2)}.`,
        'success'
      );
      return { medicine: savedMed, company: newCompanyState, creditUsed, dueAmount };
    } catch (error) {
      console.error('Failed to add medicine with company credit:', error);
      notify(error?.message || 'Failed to add product using return credit.', 'error');
      throw error;
    }
  };

  const handleApplyCompanyCreditToDue = async ({ companyId, amount = null }) => {
    try {
      const nowIso = new Date().toISOString();
      const today = formatDateOnly();
      let adjustTx = null;
      let appliedAmount = 0;

      const updatedCompany = await commitCompanyUpdateAtomic(companyId, (company) => {
        const normalizedCompany = normalizeCompany(company);
        const baseHistory = seedCompanyOpeningDueIfNeeded(normalizedCompany);
        const availCredit = Number(normalizedCompany.returnCredit || 0);
        const currDue = Number(normalizedCompany.dueAmount || 0);
        const requested = amount === null ? availCredit : Math.max(0, Number(amount || 0));
        appliedAmount = Number(Math.min(availCredit, currDue, requested).toFixed(2));
        if (appliedAmount <= 0) {
          throw new Error('No payable due or return credit available to apply.');
        }

        adjustTx = {
          id: `ctx-cred-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          type: 'credit_adjustment',
          createdAt: nowIso,
          date: today,
          amount: appliedAmount,
          note: 'Applied expired return credit to company payable due',
        };

        const rebuilt = summarizeCompanyBalances([...baseHistory, adjustTx]);
        return {
          ...normalizedCompany,
          totalPurchaseAmount: rebuilt.totalPurchaseAmount,
          amountPaid: rebuilt.amountPaid,
          dueAmount: rebuilt.dueAmount,
          returnCredit: rebuilt.returnCredit,
          transactionHistory: rebuilt.transactionHistory,
        };
      });

      if (adjustTx) {
        const role = currentRoleRef.current || 'Staff';
        addCompanyHistoryRecord({
          companyName: updatedCompany.name,
          medicineNames: 'Return Credit Adjustment',
          quantity: 0,
          totalAmount: 0,
          amountPaid: appliedAmount,
          remainingPayable: updatedCompany.dueAmount,
          paymentStatus: 'Credit Applied',
          addedBy: role,
        }, role);

        await insertCompanyTransaction({
          ...adjustTx,
          company_id: companyId,
          totalOutstandingDue: updatedCompany.dueAmount,
        });
      }

      notify(`Applied ৳${appliedAmount.toFixed(2)} return credit toward ${updatedCompany.name}'s due.`, 'success');
      return { appliedAmount, company: updatedCompany };
    } catch (error) {
      console.error('Failed to apply company credit to due:', error);
      notify(error?.message || 'Failed to apply return credit to due.', 'error');
      throw error;
    }
  };

  const t = translations[language];

  const addressSuggestions = useMemo(
    () =>
      collectUniqueSuggestions(
        customers.map((c) => c?.address),
        companies.map((c) => c?.address),
        getStoredAddresses()
      ),
    [customers, companies]
  );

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
            addressSuggestions={addressSuggestions}
            currentRole={currentRole}
            onBack={goToDashboard}
            language={language}
            t={t}
          />
        );
      case 'sales-history':
        return (
          <SellingHistory
            transactions={transactions}
            returns={returns}
            onBack={goToDashboard}
            t={t}
          />
        );
      case 'inventory':
        return (
          <Inventory
            medicines={medicines}
            companies={companies}
            onAddMedicine={handleAddMedicine}
            onUpdateMedicine={handleUpdateMedicine}
            onDeleteMedicine={handleDeleteMedicine}
            onAddCompany={handleAddCompany}
            onInventoryCompanyPurchase={handleInventoryCompanyPurchase}
            currentRole={currentRole}
            alertFilter={inventoryFilter}
            setAlertFilter={setInventoryFilter}
            onBack={goToDashboard}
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
            onBack={goToDashboard}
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
            addressSuggestions={addressSuggestions}
            onAddCustomer={handleAddCustomer}
            onUpdateCustomer={handleUpdateCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onReceivePayment={handleReceivePayment}
            onBack={goToDashboard}
            language={language}
            t={t}
          />
        );
      case 'companies':
        return (
          <CompanyPanel
            companies={companies}
            medicines={medicines}
            addressSuggestions={addressSuggestions}
            onAddCompany={handleAddCompany}
            onUpdateCompany={handleUpdateCompany}
            onDeleteCompany={handleDeleteCompany}
            onAddCompanyPurchase={handleAddCompanyPurchase}
            onRecordCompanyPayment={handleRecordCompanyPayment}
            onEditCompanyTransaction={handleEditCompanyTransaction}
            onReturnExpiredToCompany={handleCompanyExpiryReturn}
            onAddMedicineWithCompanyCredit={handleAddMedicineWithCompanyCredit}
            onApplyCreditToDue={handleApplyCompanyCreditToDue}
            onBack={goToDashboard}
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
            onBack={goToDashboard}
            language={language}
            t={t}
          />
        );
      case 'users':
        return currentRole === 'Admin'
          ? <UsersPanel currentUser={currentUser} notify={notify} onBack={goToDashboard} t={t} />
          : (
            <div className="page-container fade-in">
              <div className="glass-card access-denied-card">
                <span className="denied-icon">🔒</span>
                <h2>{t.reports.accessDeniedTitle}</h2>
                <p>{t.reports.accessDeniedDesc}</p>
                <button type="button" className="btn btn-secondary" style={{ marginTop: '12px' }} onClick={goToDashboard}>
                  {t.common?.back || '← Back'}
                </button>
              </div>
            </div>
          );
      case 'settings':
        return currentRole === 'Admin'
          ? (
            <Settings
              currentUser={currentUser}
              onCredentialsUpdated={(updated) => {
                if (updated) {
                  setCurrentUser((prev) => ({ ...(prev || {}), ...updated }));
                }
              }}
              notify={notify}
              onBack={goToDashboard}
              t={t}
            />
          )
          : (
            <div className="page-container fade-in">
              <div className="glass-card access-denied-card">
                <span className="denied-icon">🔒</span>
                <h2>{t.reports.accessDeniedTitle}</h2>
                <p>{t.reports.accessDeniedDesc}</p>
                <button type="button" className="btn btn-secondary" style={{ marginTop: '12px' }} onClick={goToDashboard}>
                  {t.common?.back || '← Back'}
                </button>
              </div>
            </div>
          );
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
        setActiveTab={navigateTab}
        currentRole={currentRole}
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        language={language}
        t={t}
      />

      <div className="main-content">
        <Header
          currentRole={currentRole}
          currentUser={currentUser}
          onLogout={handleLogout}
          onToggleMenu={() => setMobileMenuOpen((prev) => !prev)}
          isMenuOpen={mobileMenuOpen}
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
