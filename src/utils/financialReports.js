import { upsertFinancialReport, getFinancialReportByDate, getAllFinancialReports } from '../lib/repositories/financialReportsRepo.js';
import { formatDateOnly, parseDateSafe } from './dateUtils.js';

const todayStr = () => formatDateOnly();
const nowTimestamp = () => new Date().toISOString();
const startOfDay = (dateStr) => `${dateStr}T00:00:00`;
const endOfDay = (dateStr) => `${dateStr}T23:59:59.999`;

const buildReportFromTransactions = (report, transactions, medicines, customers, companies, returns = []) => {
  const reportDate = report.reportDate;
  const dayStart = new Date(startOfDay(reportDate));
  const dayEnd = new Date(endOfDay(reportDate));

  const txMap = new Map((transactions || []).map(tx => [tx.id, tx]));
  const salesInDay = (transactions || []).filter(tx => {
    const txDate = parseDateSafe(tx.timestamp);
    return !Number.isNaN(txDate.getTime()) && txDate >= dayStart && txDate <= dayEnd;
  });

  const medicineMap = new Map((medicines || []).map(m => [m.id, m]));

  let totalSalesAmount = 0;
  let totalPurchaseCost = 0;
  let totalCashReceived = 0;
  const totalTransactions = salesInDay.length;
  const salesTransactions = [];

  salesInDay.forEach(tx => {
    const subtotal = Number(tx.subtotal || 0);
    const cashReceived = Number(tx.cashReceived || 0);
    const discount = Number(tx.discount || 0);
    const total = Number(tx.total || 0);

    totalSalesAmount += total;
    totalCashReceived += cashReceived;

    let itemCost = 0;
    (tx.items || []).forEach(item => {
      const med = medicineMap.get(item.medicineId || item.id);
      const cost = (item.cost !== undefined && item.cost !== null && item.cost !== '')
        ? Number(item.cost || 0)
        : Number(med?.cost || 0);
      itemCost += cost * Number(item.quantity || 0);
    });
    totalPurchaseCost += itemCost;

    salesTransactions.push({
      id: tx.id,
      timestamp: tx.timestamp,
      salesperson: tx.salesperson,
      items: tx.items,
      subtotal,
      discount,
      total,
      cashReceived,
      changeGiven: tx.changeGiven || 0
    });
  });

  const returnsInDay = (returns || []).filter(r => {
    const rDate = parseDateSafe(r.returnDate);
    return !Number.isNaN(rDate.getTime()) && rDate >= dayStart && rDate <= dayEnd;
  });

  let totalReturnRefunds = 0;
  let totalDueAdjusted = 0;
  let totalReturnedSales = 0;
  let totalReturnedCost = 0;
  const returnTransactions = [];

  returnsInDay.forEach(r => {
    const cashRefund = Number(r.cashRefund || 0);
    const dueAdjustment = Number(r.dueAdjustment || 0);
    const refundAmount = Number(r.refundAmount || 0);
    totalReturnRefunds = Number((totalReturnRefunds + cashRefund).toFixed(2));
    totalDueAdjusted = Number((totalDueAdjusted + dueAdjustment).toFixed(2));
    totalReturnedSales = Number((totalReturnedSales + refundAmount).toFixed(2));

    const origTx = txMap.get(r.originalInvoiceId);
    const origItem = (origTx?.items || []).find(
      (i) => (i.medicineId || i.id) === r.medicineId && Number(i.batchNumber || 0) === Number(r.batchNumber || 0)
    );
    const med = medicineMap.get(r.medicineId);
    const unitCost = (origItem?.cost !== undefined && origItem?.cost !== null && origItem?.cost !== '')
      ? Number(origItem.cost || 0)
      : Number(med?.cost || 0);
    totalReturnedCost = Number((totalReturnedCost + unitCost * Number(r.returnQuantity || 0)).toFixed(2));

    returnTransactions.push({
      id: r.id,
      returnDate: r.returnDate,
      originalInvoiceId: r.originalInvoiceId,
      customerName: r.customerName,
      medicineName: r.medicineName,
      returnQuantity: r.returnQuantity,
      refundAmount,
      dueAdjustment,
      cashRefund,
      processedBy: r.processedBy,
      reason: r.reason
    });
  });

  const netSalesAmount = Number(Math.max(0, totalSalesAmount - totalReturnedSales).toFixed(2));
  const netPurchaseCost = Number(Math.max(0, totalPurchaseCost - totalReturnedCost).toFixed(2));
  const grossProfit = Number((netSalesAmount - netPurchaseCost).toFixed(2));
  const netProfit = grossProfit;

  return {
    ...report,
    lastUpdatedAt: nowTimestamp(),
    totalSalesAmount: netSalesAmount,
    totalPurchaseCost: netPurchaseCost,
    totalPurchaseAmount: Number(Number(report.totalPurchaseAmount || 0).toFixed(2)),
    grossProfit,
    netProfit,
    totalCashReceived: Number(totalCashReceived.toFixed(2)),
    totalDueCollected: report.totalDueCollected || 0,
    totalCustomerDueCreated: report.totalCustomerDueCreated || 0,
    totalAmountPaidToCompanies: report.totalAmountPaidToCompanies || 0,
    totalCompanyPayable: report.totalCompanyPayable || 0,
    totalTransactions,
    totalReturnRefunds,
    totalDueAdjusted,
    returnTransactions,
    salesTransactions,
    companyPurchases: report.companyPurchases || [],
    customerPayments: report.customerPayments || [],
    companyPayments: report.companyPayments || []
  };
};

export const groupCompanyPayments = (companyPayments = []) => {
  const byCompany = new Map();
  for (const payment of Array.isArray(companyPayments) ? companyPayments : []) {
    const companyName = String(payment?.companyName || 'Unknown Company').trim();
    const key = payment?.companyId || companyName.toLowerCase();
    const amount = Number(payment?.amount || 0);
    if (amount <= 0) continue;

    const existing = byCompany.get(key) || {
      companyId: payment?.companyId || key,
      companyName,
      totalPaid: 0,
      paymentCount: 0,
      payments: [],
    };
    existing.totalPaid = Number((existing.totalPaid + amount).toFixed(2));
    existing.paymentCount += 1;
    existing.payments.push(payment);
    byCompany.set(key, existing);
  }
  return [...byCompany.values()].sort((a, b) => b.totalPaid - a.totalPaid);
};

export const groupCompanyPurchases = (companyPurchases = []) => {
  const byCompany = new Map();
  for (const purchase of Array.isArray(companyPurchases) ? companyPurchases : []) {
    const companyName = String(purchase?.companyName || 'Unknown Company').trim();
    const key = purchase?.companyId || companyName.toLowerCase();
    const totalAmount = Number(purchase?.totalAmount || 0);
    const amountPaid = Number(purchase?.amountPaid || 0);
    const dueAmount = Number(purchase?.dueAmount || 0);
    if (totalAmount <= 0 && dueAmount <= 0 && amountPaid <= 0) continue;

    const existing = byCompany.get(key) || {
      companyId: purchase?.companyId || key,
      companyName,
      totalAmount: 0,
      amountPaid: 0,
      dueAmount: 0,
      purchaseCount: 0,
      purchases: [],
    };
    existing.totalAmount = Number((existing.totalAmount + totalAmount).toFixed(2));
    existing.amountPaid = Number((existing.amountPaid + amountPaid).toFixed(2));
    existing.dueAmount = Number((existing.dueAmount + dueAmount).toFixed(2));
    existing.purchaseCount += 1;
    existing.purchases.push(purchase);
    byCompany.set(key, existing);
  }
  return [...byCompany.values()].sort((a, b) => b.totalAmount - a.totalAmount);
};

export const getReportPurchaseAmount = (report) => {
  if (report?.totalPurchaseAmount !== undefined && report?.totalPurchaseAmount !== null) {
    return Number(report.totalPurchaseAmount || 0);
  }
  return (Array.isArray(report?.companyPurchases) ? report.companyPurchases : []).reduce(
    (sum, p) => sum + Number(p?.totalAmount || 0),
    0
  );
};

const updateCompanyMetrics = (report, companies) => {
  const reportDate = report.reportDate;
  const dayStart = new Date(startOfDay(reportDate));
  const dayEnd = new Date(endOfDay(reportDate));

  let totalPurchaseAmount = 0;
  let totalPaidToCompanies = 0;
  let totalCompanyPayable = 0;
  const companyPayments = [];
  const companyPurchases = [];

  (companies || []).forEach(company => {
    const history = Array.isArray(company.transactionHistory) ? company.transactionHistory : [];
    history.forEach(tx => {
      const txDate = parseDateSafe(tx.createdAt || tx.date || '');
      if (Number.isNaN(txDate.getTime())) return;

      if (txDate >= dayStart && txDate <= dayEnd) {
        if (tx.type === 'payment') {
          const amount = Number(tx.amount || 0);
          totalPaidToCompanies += amount;
          companyPayments.push({
            companyId: company.id,
            companyName: company.name,
            amount,
            paymentMethod: tx.paymentMethod || 'Cash',
            note: tx.note || '',
            date: tx.createdAt || tx.date,
            remainingDue: tx.remainingDue || 0
          });
        } else if (tx.type === 'purchase') {
          const totalAmount = Number(tx.totalAmount || 0);
          const upfrontPaid = Number(tx.amountPaid || 0);
          totalPurchaseAmount += totalAmount;
          totalCompanyPayable += Number(tx.dueAmount || 0);
          if (upfrontPaid > 0) {
            totalPaidToCompanies += upfrontPaid;
            companyPayments.push({
              companyId: company.id,
              companyName: company.name,
              amount: upfrontPaid,
              paymentMethod: 'Purchase Paid Now',
              note: tx.note || '',
              date: tx.createdAt || tx.date,
              remainingDue: tx.dueAmount || 0
            });
          }
          companyPurchases.push({
            companyId: company.id,
            companyName: company.name,
            totalAmount,
            amountPaid: upfrontPaid,
            dueAmount: Number(tx.dueAmount || 0),
            date: tx.createdAt || tx.date,
            products: tx.products || []
          });
        }
      }
    });
  });

  return {
    ...report,
    lastUpdatedAt: nowTimestamp(),
    totalPurchaseAmount: Number(totalPurchaseAmount.toFixed(2)),
    totalAmountPaidToCompanies: Number(totalPaidToCompanies.toFixed(2)),
    totalCompanyPayable: Number(totalCompanyPayable.toFixed(2)),
    companyPayments,
    companyPaymentSummary: groupCompanyPayments(companyPayments),
    companyPurchases,
    companyPurchaseSummary: groupCompanyPurchases(companyPurchases),
  };
};

const updateCustomerMetrics = (report, customers) => {
  const reportDate = report.reportDate;
  const dayStart = new Date(startOfDay(reportDate));
  const dayEnd = new Date(endOfDay(reportDate));

  let dueCollected = 0;
  let dueCreated = 0;
  const customerPayments = [];

  (customers || []).forEach(customer => {
    const history = Array.isArray(customer.paymentHistory) ? customer.paymentHistory : [];
    history.forEach(entry => {
      const entryDate = parseDateSafe(entry.createdAt || entry.purchaseDate || entry.paymentDate || '');
      if (Number.isNaN(entryDate.getTime())) return;

      if (entryDate >= dayStart && entryDate <= dayEnd) {
        if (entry.type === 'payment') {
          const amount = Number(entry.amountReceived || entry.paymentAmount || 0);
          dueCollected += amount;
          customerPayments.push({
            customerId: customer.id,
            customerName: customer.name,
            amount,
            date: entry.createdAt || entry.paymentDate,
            remainingDue: entry.remainingDue || 0,
            invoiceNumber: entry.invoiceNumber || null
          });
        } else if (entry.type === 'sale') {
          const due = Number(entry.dueAmount || entry.dueCreated || 0);
          dueCreated += due;
        }
      }
    });
  });

  return {
    ...report,
    lastUpdatedAt: nowTimestamp(),
    totalDueCollected: Number(dueCollected.toFixed(2)),
    totalCustomerDueCreated: Number(dueCreated.toFixed(2)),
    customerPayments
  };
};

export async function generateDailyReport(dateStr, transactions, medicines, customers, companies, returns = []) {
  let report = await getFinancialReportByDate(dateStr);
  if (!report) {
    report = {
      id: `RPT-${dateStr}-${Date.now()}`,
      reportDate: dateStr,
      createdAt: nowTimestamp(),
      lastUpdatedAt: nowTimestamp(),
      totalSalesAmount: 0,
      totalPurchaseCost: 0,
      totalPurchaseAmount: 0,
      grossProfit: 0,
      netProfit: 0,
      totalCashReceived: 0,
      totalDueCollected: 0,
      totalCustomerDueCreated: 0,
      totalAmountPaidToCompanies: 0,
      totalCompanyPayable: 0,
      totalTransactions: 0,
      totalReturnRefunds: 0,
      totalDueAdjusted: 0,
      returnTransactions: [],
      salesTransactions: [],
      companyPurchases: [],
      customerPayments: [],
      companyPayments: [],
      isClosed: false
    };
  }

  report = buildReportFromTransactions(report, transactions, medicines, customers, companies, returns);
  report = updateCompanyMetrics(report, companies);
  report = updateCustomerMetrics(report, customers);
  report.companyLedger = buildCompanySalesAndPurchases({
    fromStr: dateStr,
    toStr: dateStr,
    transactions,
    medicines,
    companies,
    returns,
  }).companies;

  await upsertFinancialReport(report);
  return report;
}

export async function ensureTodayReportExists(transactions, medicines, customers, companies, returns = []) {
  const today = todayStr();
  let report = await getFinancialReportByDate(today);

  if (!report) {
    report = {
      id: `RPT-${today}-${Date.now()}`,
      reportDate: today,
      createdAt: nowTimestamp(),
      lastUpdatedAt: nowTimestamp(),
      totalSalesAmount: 0,
      totalPurchaseCost: 0,
      totalPurchaseAmount: 0,
      grossProfit: 0,
      netProfit: 0,
      totalCashReceived: 0,
      totalDueCollected: 0,
      totalCustomerDueCreated: 0,
      totalAmountPaidToCompanies: 0,
      totalCompanyPayable: 0,
      totalTransactions: 0,
      totalReturnRefunds: 0,
      totalDueAdjusted: 0,
      returnTransactions: [],
      salesTransactions: [],
      companyPurchases: [],
      customerPayments: [],
      companyPayments: [],
      isClosed: false
    };
  }

  report = buildReportFromTransactions(report, transactions, medicines, customers, companies, returns);
  report.companyPayments = report.companyPayments || [];
  report.companyPurchases = report.companyPurchases || [];
  report.customerPayments = report.customerPayments || [];
  const final = updateCompanyMetrics(report, companies);
  const final2 = updateCustomerMetrics(final, customers);
  final2.companyLedger = buildCompanySalesAndPurchases({
    fromStr: today,
    toStr: today,
    transactions,
    medicines,
    companies,
    returns,
  }).companies;

  await upsertFinancialReport(final2);
  return final2;
}

export async function loadReports() {
  const allReports = await getAllFinancialReports();
  return allReports || [];
}

/**
 * Generates reports for any past activity dates that lack a persisted report,
 * and keeps today's report up to date.
 */
export async function syncReportsForActivityDates(transactions, medicines, customers, companies, returns = []) {
  const today = todayStr();
  const dateSet = new Set([today]);

  const addDate = (raw) => {
    const d = parseDateSafe(raw);
    if (!Number.isNaN(d.getTime())) {
      dateSet.add(formatDateOnly(d));
    }
  };

  (transactions || []).forEach((tx) => addDate(tx?.timestamp));
  (returns || []).forEach((r) => addDate(r?.returnDate));
  (companies || []).forEach((comp) => {
    (comp?.transactionHistory || []).forEach((tx) => addDate(tx?.createdAt || tx?.date));
  });
  (customers || []).forEach((cust) => {
    (cust?.paymentHistory || []).forEach((entry) => addDate(entry?.createdAt || entry?.purchaseDate || entry?.paymentDate));
  });

  const existing = await loadReports();
  const existingByDate = new Map(existing.map((r) => [r.reportDate, r]));

  for (const dateStr of dateSet) {
    if (dateStr === today || !existingByDate.has(dateStr)) {
      await generateDailyReport(dateStr, transactions, medicines, customers, companies, returns);
    }
  }

  return loadReports();
}

export function getDateRangeBounds(filterType, customFrom, customTo, specificDay = '') {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let fromDate = null;
  let toDate = null;

  switch (filterType) {
    case 'today':
      fromDate = new Date(today);
      toDate = new Date(today);
      break;
    case 'yesterday':
      fromDate = new Date(today.getTime() - 86400000);
      toDate = new Date(fromDate);
      break;
    case 'singleDay': {
      const parsed = specificDay ? parseDateSafe(specificDay) : new Date(today);
      fromDate = Number.isNaN(parsed.getTime()) ? new Date(today) : parsed;
      toDate = new Date(fromDate);
      break;
    }
    case 'last7':
      fromDate = new Date(today.getTime() - 6 * 86400000);
      toDate = new Date(today);
      break;
    case 'last30':
      fromDate = new Date(today.getTime() - 29 * 86400000);
      toDate = new Date(today);
      break;
    case 'thisMonth':
      fromDate = new Date(today.getFullYear(), today.getMonth(), 1);
      toDate = new Date(today.getFullYear(), today.getMonth() + 1, 0);
      break;
    case 'lastMonth':
      fromDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      toDate = new Date(today.getFullYear(), today.getMonth(), 0);
      break;
    case 'thisYear':
      fromDate = new Date(today.getFullYear(), 0, 1);
      toDate = new Date(today.getFullYear(), 11, 31);
      break;
    case 'lastYear':
      fromDate = new Date(today.getFullYear() - 1, 0, 1);
      toDate = new Date(today.getFullYear() - 1, 11, 31);
      break;
    case 'custom':
      fromDate = customFrom ? parseDateSafe(customFrom) : null;
      toDate = customTo ? parseDateSafe(customTo) : null;
      break;
    default:
      fromDate = new Date(today.getTime() - 6 * 86400000);
      toDate = new Date(today);
  }

  let fromStr = fromDate && !Number.isNaN(fromDate.getTime()) ? formatDateOnly(fromDate) : null;
  let toStr = toDate && !Number.isNaN(toDate.getTime()) ? formatDateOnly(toDate) : null;

  if (fromStr && toStr && fromStr > toStr) {
    [fromStr, toStr] = [toStr, fromStr];
  }

  return { fromStr, toStr };
}

export function buildCompanySalesAndPurchases({
  fromStr,
  toStr,
  transactions = [],
  medicines = [],
  companies = [],
  returns = []
}) {
  let startStr = fromStr || toStr || todayStr();
  let endStr = toStr || fromStr || todayStr();
  if (startStr > endStr) {
    [startStr, endStr] = [endStr, startStr];
  }

  const inPeriod = (dateVal) => {
    if (!dateVal) return false;
    const d = parseDateSafe(dateVal);
    if (Number.isNaN(d.getTime())) return false;
    const ds = formatDateOnly(d);
    return ds >= startStr && ds <= endStr;
  };

  const medicineMap = new Map((medicines || []).map((m) => [m.id, m]));
  const txMap = new Map((transactions || []).map((tx) => [tx.id, tx]));
  const companyMetaById = new Map();
  const companyMetaByName = new Map();

  (companies || []).forEach((company) => {
    if (company?.id) companyMetaById.set(company.id, company);
    const normalized = (company?.name || '').trim().toLowerCase();
    if (normalized) companyMetaByName.set(normalized, company);
  });

  const entries = new Map();

  const ensureEntry = (companyId, rawName) => {
    const cleanName = (rawName || '').trim();
    const meta = (companyId && companyMetaById.get(companyId))
      || (cleanName && companyMetaByName.get(cleanName.toLowerCase()))
      || null;
    const resolvedName = meta?.name || cleanName || 'Unknown Company';
    const resolvedId = meta?.id || companyId || resolvedName.toLowerCase();
    const key = meta?.id || resolvedName.toLowerCase();

    if (!entries.has(key)) {
      entries.set(key, {
        companyId: resolvedId,
        companyName: resolvedName,
        soldQty: 0,
        soldAmount: 0,
        soldCost: 0,
        purchasedQty: 0,
        purchasedAmount: 0,
        purchaseDueAdded: 0,
        paidToCompany: 0,
        currentTotalDue: Number(meta?.dueAmount || 0),
        soldProductsMap: new Map(),
        purchasedProductsMap: new Map()
      });
    }
    return entries.get(key);
  };

  const addProductBucket = (bucketMap, productName, qty, amount) => {
    const cleanName = (productName || 'Item').trim() || 'Item';
    const key = cleanName.toLowerCase();
    const prev = bucketMap.get(key) || { name: cleanName, quantity: 0, amount: 0 };
    prev.quantity += Number(qty || 0);
    prev.amount = Number((prev.amount + Number(amount || 0)).toFixed(2));
    bucketMap.set(key, prev);
  };

  // Sales per company
  (transactions || []).forEach((tx) => {
    if (!inPeriod(tx?.timestamp)) return;
    const subtotal = Number(tx.subtotal || 0);
    const total = Number(tx.total || 0);
    const ratio = subtotal > 0 ? Math.max(0, total / subtotal) : 1;

    (tx.items || []).forEach((item) => {
      const med = medicineMap.get(item.medicineId || item.id);
      const qty = Number(item.quantity || 0);
      const lineGross = Number(
        item.subtotal ??
        item.total ??
        (Number(item.price ?? item.sellingPrice ?? med?.sellingPrice ?? 0) * qty)
      );
      const lineSoldAmount = Number((lineGross * ratio).toFixed(2));
      const unitCost = (item.cost !== undefined && item.cost !== null && item.cost !== '')
        ? Number(item.cost || 0)
        : Number(med?.purchasePrice || 0);
      const lineCost = Number((unitCost * qty).toFixed(2));
      const compName = item.companyName || med?.companyName || 'Unknown Company';

      const entry = ensureEntry(med?.companyId || null, compName);
      entry.soldQty += qty;
      entry.soldAmount = Number((entry.soldAmount + lineSoldAmount).toFixed(2));
      entry.soldCost = Number((entry.soldCost + lineCost).toFixed(2));
      addProductBucket(
        entry.soldProductsMap,
        item.medicineName || item.name || med?.name || 'Medicine',
        qty,
        lineSoldAmount
      );
    });
  });

  // Returns reduce same-period sold quantities and taka totals
  (returns || []).forEach((r) => {
    if (!inPeriod(r?.returnDate)) return;
    const origTx = txMap.get(r.originalInvoiceId);
    const med = medicineMap.get(r.medicineId);
    const origItem = (origTx?.items || []).find(
      (i) => i.medicineId === r.medicineId || i.id === r.medicineId || i.medicineName === r.medicineName
    );
    const compName = origItem?.companyName || med?.companyName || 'Unknown Company';
    const qty = Number(r.returnQuantity || 0);
    const refundAmount = Number(r.refundAmount || 0);
    const unitCost = (origItem?.cost !== undefined && origItem?.cost !== null && origItem?.cost !== '')
      ? Number(origItem.cost || 0)
      : Number(med?.purchasePrice || 0);

    const entry = ensureEntry(med?.companyId || null, compName);
    entry.soldQty = Math.max(0, entry.soldQty - qty);
    entry.soldAmount = Number(Math.max(0, entry.soldAmount - refundAmount).toFixed(2));
    entry.soldCost = Number(Math.max(0, entry.soldCost - unitCost * qty).toFixed(2));

    const prodName = r.medicineName || origItem?.medicineName || origItem?.name || med?.name || '';
    const prodKey = prodName.trim().toLowerCase();
    if (prodKey && entry.soldProductsMap.has(prodKey)) {
      const bucket = entry.soldProductsMap.get(prodKey);
      bucket.quantity = Math.max(0, bucket.quantity - qty);
      bucket.amount = Number(Math.max(0, bucket.amount - refundAmount).toFixed(2));
      if (bucket.quantity <= 0 && bucket.amount <= 0) {
        entry.soldProductsMap.delete(prodKey);
      }
    }
  });

  // Purchases & Payments per company
  (companies || []).forEach((company) => {
    const history = Array.isArray(company?.transactionHistory) ? company.transactionHistory : [];
    history.forEach((tx) => {
      if (!inPeriod(tx?.createdAt || tx?.date)) return;
      const entry = ensureEntry(company.id, company.name);

      if (tx.type === 'purchase') {
        const totalAmount = Number(tx.totalAmount || 0);
        const upfrontPaid = Number(tx.amountPaid || 0);
        const dueAmount = Number(tx.dueAmount || 0);
        const products = Array.isArray(tx.products) ? tx.products : [];

        entry.purchasedAmount = Number((entry.purchasedAmount + totalAmount).toFixed(2));
        entry.purchaseDueAdded = Number((entry.purchaseDueAdded + dueAmount).toFixed(2));
        entry.paidToCompany = Number((entry.paidToCompany + upfrontPaid).toFixed(2));

        products.forEach((p) => {
          const qty = Number(p.quantity || 0);
          const explicitTotal = Number(p.totalCost || 0);
          const unitCost = Number(p.unitCost || p.purchasePrice || 0);
          const lineAmount = explicitTotal > 0
            ? explicitTotal
            : (unitCost > 0 ? unitCost * qty : (products.length === 1 ? totalAmount : 0));
          entry.purchasedQty += qty;
          addProductBucket(entry.purchasedProductsMap, p.name || 'Medicine', qty, lineAmount);
        });
      } else if (tx.type === 'payment') {
        entry.paidToCompany = Number((entry.paidToCompany + Number(tx.amount || 0)).toFixed(2));
      }
    });
  });

  const companyRows = Array.from(entries.values())
    .map((e) => ({
      companyId: e.companyId,
      companyName: e.companyName,
      soldQty: e.soldQty,
      soldAmount: Number(e.soldAmount.toFixed(2)),
      soldCost: Number(e.soldCost.toFixed(2)),
      purchasedQty: e.purchasedQty,
      purchasedAmount: Number(e.purchasedAmount.toFixed(2)),
      purchaseDueAdded: Number(e.purchaseDueAdded.toFixed(2)),
      paidToCompany: Number(e.paidToCompany.toFixed(2)),
      currentTotalDue: Number(e.currentTotalDue.toFixed(2)),
      soldProducts: Array.from(e.soldProductsMap.values()).sort((a, b) => b.amount - a.amount),
      purchasedProducts: Array.from(e.purchasedProductsMap.values()).sort((a, b) => b.amount - a.amount)
    }))
    .filter((row) =>
      row.soldQty > 0
      || row.soldAmount > 0
      || row.purchasedQty > 0
      || row.purchasedAmount > 0
      || row.paidToCompany > 0
    )
    .sort((a, b) =>
      (b.soldAmount - a.soldAmount)
      || (b.purchasedAmount - a.purchasedAmount)
      || a.companyName.localeCompare(b.companyName)
    );

  const totals = companyRows.reduce(
    (acc, row) => {
      acc.soldQty += row.soldQty;
      acc.soldAmount = Number((acc.soldAmount + row.soldAmount).toFixed(2));
      acc.soldCost = Number((acc.soldCost + row.soldCost).toFixed(2));
      acc.purchasedQty += row.purchasedQty;
      acc.purchasedAmount = Number((acc.purchasedAmount + row.purchasedAmount).toFixed(2));
      acc.paidToCompany = Number((acc.paidToCompany + row.paidToCompany).toFixed(2));
      acc.currentTotalDue = Number((acc.currentTotalDue + row.currentTotalDue).toFixed(2));
      return acc;
    },
    {
      soldQty: 0,
      soldAmount: 0,
      soldCost: 0,
      purchasedQty: 0,
      purchasedAmount: 0,
      paidToCompany: 0,
      currentTotalDue: 0
    }
  );

  return {
    fromStr: startStr,
    toStr: endStr,
    companies: companyRows,
    totals
  };
}

export async function generateDateRangeReport({
  fromStr,
  toStr,
  transactions = [],
  medicines = [],
  customers = [],
  companies = [],
  returns = []
}) {
  let startStr = fromStr || toStr || todayStr();
  let endStr = toStr || fromStr || todayStr();
  if (startStr > endStr) {
    [startStr, endStr] = [endStr, startStr];
  }

  const dateSet = new Set();
  const today = todayStr();
  if (today >= startStr && today <= endStr) {
    dateSet.add(today);
  }
  const addIfInRange = (value) => {
    if (!value) return;
    const d = parseDateSafe(value);
    if (Number.isNaN(d.getTime())) return;
    const ds = formatDateOnly(d);
    if (ds >= startStr && ds <= endStr) {
      dateSet.add(ds);
    }
  };

  (transactions || []).forEach((tx) => addIfInRange(tx?.timestamp));
  (returns || []).forEach((r) => addIfInRange(r?.returnDate));
  (companies || []).forEach((comp) => {
    (comp?.transactionHistory || []).forEach((tx) => addIfInRange(tx?.createdAt || tx?.date));
  });
  (customers || []).forEach((cust) => {
    (cust?.paymentHistory || []).forEach((entry) => addIfInRange(entry?.createdAt || entry?.purchaseDate || entry?.paymentDate));
  });

  if (dateSet.size === 0 && startStr === endStr) {
    dateSet.add(startStr);
  }

  for (const dateStr of Array.from(dateSet).sort()) {
    await generateDailyReport(dateStr, transactions, medicines, customers, companies, returns);
  }

  const allReports = await loadReports();
  const inRangeReports = allReports
    .filter((r) => r.reportDate >= startStr && r.reportDate <= endStr)
    .sort((a, b) => a.reportDate.localeCompare(b.reportDate));

  const aggregated = getAggregatedMetrics(inRangeReports);
  const companyLedger = buildCompanySalesAndPurchases({
    fromStr: startStr,
    toStr: endStr,
    transactions,
    medicines,
    companies,
    returns
  });

  const totalCompanyPayable = (companies || []).reduce((sum, c) => sum + Number(c?.dueAmount || 0), 0);
  const salesTransactions = inRangeReports
    .flatMap((r) => r.salesTransactions || [])
    .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0));
  const returnTransactions = inRangeReports
    .flatMap((r) => r.returnTransactions || [])
    .sort((a, b) => new Date(b.returnDate || 0) - new Date(a.returnDate || 0));
  const companyPurchases = inRangeReports
    .flatMap((r) => r.companyPurchases || [])
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const companyPayments = inRangeReports
    .flatMap((r) => r.companyPayments || [])
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));
  const customerPayments = inRangeReports
    .flatMap((r) => r.customerPayments || [])
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const now = nowTimestamp();
  const rangeReport = {
    id: `RANGE-${startStr}-${endStr}-${Date.now()}`,
    reportDate: startStr === endStr ? startStr : `${startStr} to ${endStr}`,
    fromDate: startStr,
    toDate: endStr,
    isRangeReport: true,
    dayCount: inRangeReports.length,
    createdAt: now,
    lastUpdatedAt: now,
    totalSalesAmount: Number(aggregated.totalSalesAmount.toFixed(2)),
    totalPurchaseCost: Number(aggregated.totalPurchaseCost.toFixed(2)),
    totalPurchaseAmount: Number(aggregated.totalPurchaseAmount.toFixed(2)),
    grossProfit: Number(aggregated.grossProfit.toFixed(2)),
    netProfit: Number(aggregated.netProfit.toFixed(2)),
    totalCashReceived: Number(aggregated.totalCashReceived.toFixed(2)),
    totalDueCollected: Number(aggregated.totalDueCollected.toFixed(2)),
    totalCustomerDueCreated: Number(aggregated.totalCustomerDueCreated.toFixed(2)),
    totalAmountPaidToCompanies: Number(aggregated.totalAmountPaidToCompanies.toFixed(2)),
    totalCompanyPayable: Number(totalCompanyPayable.toFixed(2)),
    totalTransactions: Number(aggregated.totalTransactions || 0),
    totalReturnRefunds: Number(aggregated.totalReturnRefunds.toFixed(2)),
    totalDueAdjusted: Number(aggregated.totalDueAdjusted.toFixed(2)),
    salesTransactions,
    returnTransactions,
    companyPurchases,
    companyPurchaseSummary: aggregated.companyPurchaseTotals,
    companyPayments,
    companyPaymentSummary: aggregated.companyPaymentTotals,
    customerPayments,
    companyLedger: companyLedger.companies,
    companyLedgerTotals: companyLedger.totals,
    isClosed: false
  };

  return { rangeReport, allReports };
}

export function filterReports(reports, filterType, customFrom, customTo, specificDay = '') {
  const { fromStr, toStr } = getDateRangeBounds(filterType, customFrom, customTo, specificDay);

  if (!fromStr || !toStr) return reports;

  return reports.filter(r => r.reportDate >= fromStr && r.reportDate <= toStr);
}

export const getAggregatedMetrics = (filteredReports) => {
  const allCompanyPayments = [];
  const allCompanyPurchases = [];
  const totals = filteredReports.reduce(
    (acc, r) => {
      acc.totalSalesAmount += Number(r.totalSalesAmount || 0);
      acc.totalPurchaseCost += Number(r.totalPurchaseCost || 0);
      acc.totalPurchaseAmount += getReportPurchaseAmount(r);
      acc.grossProfit += Number(r.grossProfit || 0);
      acc.netProfit += Number(r.netProfit || 0);
      acc.totalCashReceived += Number(r.totalCashReceived || 0);
      acc.totalDueCollected += Number(r.totalDueCollected || 0);
      acc.totalCustomerDueCreated += Number(r.totalCustomerDueCreated || 0);
      acc.totalAmountPaidToCompanies += Number(r.totalAmountPaidToCompanies || 0);
      acc.totalCompanyPayable += Number(r.totalCompanyPayable || 0);
      acc.totalTransactions += Number(r.totalTransactions || 0);
      acc.totalReturnRefunds += Number(r.totalReturnRefunds || 0);
      acc.totalDueAdjusted += Number(r.totalDueAdjusted || 0);
      if (Array.isArray(r.companyPayments)) {
        allCompanyPayments.push(...r.companyPayments);
      }
      if (Array.isArray(r.companyPurchases)) {
        allCompanyPurchases.push(...r.companyPurchases);
      }
      return acc;
    },
    {
      totalSalesAmount: 0,
      totalPurchaseCost: 0,
      totalPurchaseAmount: 0,
      grossProfit: 0,
      netProfit: 0,
      totalCashReceived: 0,
      totalDueCollected: 0,
      totalCustomerDueCreated: 0,
      totalAmountPaidToCompanies: 0,
      totalCompanyPayable: 0,
      totalTransactions: 0,
      totalReturnRefunds: 0,
      totalDueAdjusted: 0
    }
  );

  return {
    ...totals,
    companyPaymentTotals: groupCompanyPayments(allCompanyPayments),
    companyPurchaseTotals: groupCompanyPurchases(allCompanyPurchases),
  };
};

export {
  todayStr,
  nowTimestamp
};
