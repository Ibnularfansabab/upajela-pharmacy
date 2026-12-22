import React, { useState, useEffect, useMemo, useCallback } from 'react';
import './Reports.css';
import FinanceAuth from './FinanceAuth';
import {
  loadReports,
  generateDailyReport,
  generateDateRangeReport,
  syncReportsForActivityDates,
  filterReports,
  getDateRangeBounds,
  buildCompanySalesAndPurchases,
  getAggregatedMetrics,
  groupCompanyPayments,
  groupCompanyPurchases,
  getReportPurchaseAmount,
  todayStr
} from '../utils/financialReports';

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const escapeCsvCell = (value) => {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
};

const fmtMoney = (value) => Number(value || 0).toFixed(2);

const getCompanyPaymentSummary = (report) => (
  Array.isArray(report?.companyPaymentSummary) && report.companyPaymentSummary.length > 0
    ? report.companyPaymentSummary
    : groupCompanyPayments(report?.companyPayments || [])
);

const getCompanyPurchaseSummary = (report) => (
  Array.isArray(report?.companyPurchaseSummary) && report.companyPurchaseSummary.length > 0
    ? report.companyPurchaseSummary
    : groupCompanyPurchases(report?.companyPurchases || [])
);

const formatPurchaseItems = (products = [], fallbackTotal = 0) => {
  if (!Array.isArray(products) || products.length === 0) return '';
  return products.map((item) => {
    const qty = Number(item?.quantity || 0);
    const explicitCost = Number(item?.cost ?? item?.unitCost ?? item?.purchasePrice ?? 0);
    const unitCost = explicitCost > 0
      ? explicitCost
      : (products.length === 1 && qty > 0 && Number(fallbackTotal || 0) > 0
        ? Number(fallbackTotal) / qty
        : 0);
    return unitCost > 0
      ? `${item.name} (${qty} × ৳${unitCost.toFixed(2)})`
      : `${item.name} (${qty})`;
  }).join('; ');
};

const formatCompanyProductsText = (products = []) => {
  if (!Array.isArray(products) || products.length === 0) return '';
  return products
    .map((p) => {
      const qty = Number(p.quantity || 0);
      const amt = Number(p.amount || 0);
      return amt > 0
        ? `${p.name} (${qty} • ৳${amt.toFixed(2)})`
        : `${p.name} (${qty})`;
    })
    .join('; ');
};

export default function Reports({ transactions, medicines, customers, companies, returns, currentRole, onBack, t, onNavigateAway }) {
  const [reports, setReports] = useState([]);
  const [filterType, setFilterType] = useState('last7');
  const [specificDay, setSpecificDay] = useState(() => todayStr());
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [rangeError, setRangeError] = useState('');
  const [companyViewMode, setCompanyViewMode] = useState('today'); // 'today' | 'particularDay' | 'selectedRange'
  const [companyReportDate, setCompanyReportDate] = useState(() => todayStr());
  const [selectedReport, setSelectedReport] = useState(null);
  const [isFinanceUnlocked, setIsFinanceUnlocked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const lockFinance = useCallback(() => {
    setIsFinanceUnlocked(false);
    setSelectedReport(null);
  }, []);

  const unlockFinance = useCallback(() => {
    setIsFinanceUnlocked(true);
  }, []);

  React.useEffect(() => {
    if (onNavigateAway) {
      onNavigateAway(lockFinance);
    }
  }, [onNavigateAway, lockFinance]);

  React.useEffect(() => {
    if (!isFinanceUnlocked) return;

    const handleBeforeUnload = () => {
      lockFinance();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        lockFinance();
      }
    };

    const handlePopState = () => {
      lockFinance();
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isFinanceUnlocked, lockFinance]);

  useEffect(() => {
    if (!isFinanceUnlocked || currentRole !== 'Admin') {
      setReports([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);

    const refresh = async () => {
      try {
        const allReports = await syncReportsForActivityDates(transactions, medicines, customers, companies, returns);
        if (!cancelled) {
          setReports(allReports);
        }
      } catch (error) {
        console.error('Failed to refresh reports', error);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    refresh();

    return () => {
      cancelled = true;
    };
  }, [isFinanceUnlocked, currentRole, transactions, medicines, customers, companies, returns]);

  useEffect(() => {
    if (!isFinanceUnlocked || currentRole !== 'Admin') return;

    const interval = setInterval(async () => {
      try {
        const allReports = await loadReports();
        setReports(allReports);
      } catch (error) {
        console.error('Failed to refresh reports', error);
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [isFinanceUnlocked, currentRole]);

  const selectedRangeBounds = useMemo(() => {
    return getDateRangeBounds(filterType, customFrom, customTo, specificDay);
  }, [filterType, customFrom, customTo, specificDay]);

  const filteredReports = useMemo(() => {
    return filterReports(reports, filterType, customFrom, customTo, specificDay);
  }, [reports, filterType, customFrom, customTo, specificDay]);

  const aggregated = useMemo(() => {
    return getAggregatedMetrics(filteredReports);
  }, [filteredReports]);

  const companyLedgerPeriod = useMemo(() => {
    if (companyViewMode === 'today') {
      const d = todayStr();
      return { fromStr: d, toStr: d, label: d };
    }
    if (companyViewMode === 'particularDay') {
      const d = companyReportDate || todayStr();
      return { fromStr: d, toStr: d, label: d };
    }
    const fromStr = selectedRangeBounds.fromStr || todayStr();
    const toStr = selectedRangeBounds.toStr || fromStr;
    return {
      fromStr,
      toStr,
      label: fromStr === toStr ? fromStr : `${fromStr} to ${toStr}`
    };
  }, [companyViewMode, companyReportDate, selectedRangeBounds]);

  const activeCompanyLedger = useMemo(() => {
    return buildCompanySalesAndPurchases({
      fromStr: companyLedgerPeriod.fromStr,
      toStr: companyLedgerPeriod.toStr,
      transactions,
      medicines,
      companies,
      returns
    });
  }, [companyLedgerPeriod.fromStr, companyLedgerPeriod.toStr, transactions, medicines, companies, returns]);

  const getCompanyLedgerForReport = useCallback((report) => {
    if (Array.isArray(report?.companyLedger) && report.companyLedger.length > 0) {
      return report.companyLedger;
    }
    const fromStr = report?.fromDate || report?.reportDate || todayStr();
    const toStr = report?.toDate || report?.reportDate || fromStr;
    return buildCompanySalesAndPurchases({
      fromStr,
      toStr,
      transactions,
      medicines,
      companies,
      returns
    }).companies;
  }, [transactions, medicines, companies, returns]);

  const handleGenerateRangeReport = async () => {
    const { fromStr, toStr } = selectedRangeBounds;
    if (!fromStr || !toStr) {
      setRangeError('Please select both From and To dates to generate a range report.');
      return;
    }
    setRangeError('');
    setIsLoading(true);
    try {
      const { rangeReport, allReports } = await generateDateRangeReport({
        fromStr,
        toStr,
        transactions,
        medicines,
        customers,
        companies,
        returns
      });
      setReports(allReports);
      setSelectedReport(rangeReport);
    } catch (error) {
      console.error('Failed to generate range report', error);
      setRangeError('Failed to generate report for the selected range.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportCompanyLedgerCSV = () => {
    const rows = [
      ['Company-wise Sales & Purchases (Pay by Sale)', companyLedgerPeriod.label],
      ['Period', `${companyLedgerPeriod.fromStr} to ${companyLedgerPeriod.toStr}`],
      [],
      ['Company', 'Products Sold', 'Sold Qty', 'Sold Amount (BDT)', 'Sold Cost (BDT)', 'Products Purchased', 'Purchased Qty', 'Purchased Amount (BDT)', 'Due Added (BDT)', 'Paid in Period (BDT)', 'Current Total Due (BDT)']
    ];

    activeCompanyLedger.companies.forEach((c) => {
      rows.push([
        c.companyName,
        formatCompanyProductsText(c.soldProducts) || '-',
        c.soldQty,
        c.soldAmount,
        c.soldCost,
        formatCompanyProductsText(c.purchasedProducts) || '-',
        c.purchasedQty,
        c.purchasedAmount,
        c.purchaseDueAdded,
        c.paidToCompany,
        c.currentTotalDue
      ]);
    });

    rows.push([
      'TOTAL',
      '',
      activeCompanyLedger.totals.soldQty,
      activeCompanyLedger.totals.soldAmount,
      activeCompanyLedger.totals.soldCost,
      '',
      activeCompanyLedger.totals.purchasedQty,
      activeCompanyLedger.totals.purchasedAmount,
      '',
      activeCompanyLedger.totals.paidToCompany,
      activeCompanyLedger.totals.currentTotalDue
    ]);

    const csv = rows.map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `company-sales-purchases-${companyLedgerPeriod.label.replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintCompanyLedger = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const { companies: rows, totals } = activeCompanyLedger;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Company Sales & Purchases - ${escapeHtml(companyLedgerPeriod.label)}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 32px; color: #000; }
          h1 { font-size: 22px; margin-bottom: 6px; }
          .meta { color: #555; margin-bottom: 20px; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th, td { border: 1px solid #ddd; padding: 8px 10px; text-align: left; font-size: 13px; vertical-align: top; }
          th { background: #f5f5f5; font-weight: 600; }
          .amount { text-align: right; font-family: monospace; white-space: nowrap; }
          tfoot td { font-weight: bold; background: #fafafa; }
        </style>
      </head>
      <body>
        <h1>Company-wise Sales & Purchases (Pay According to Sale)</h1>
        <div class="meta">Period: ${escapeHtml(companyLedgerPeriod.label)} | Generated: ${escapeHtml(new Date().toLocaleString())}</div>
        <table>
          <thead>
            <tr>
              <th>Company</th>
              <th>Products Sold</th>
              <th class="amount">Sold Qty</th>
              <th class="amount">Sold (৳)</th>
              <th>Products Purchased</th>
              <th class="amount">Purchased Qty</th>
              <th class="amount">Purchased (৳)</th>
              <th class="amount">Paid in Period (৳)</th>
              <th class="amount">Current Due (৳)</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length > 0 ? rows.map((c) => `
              <tr>
                <td>${escapeHtml(c.companyName)}</td>
                <td>${escapeHtml(formatCompanyProductsText(c.soldProducts) || '-')}</td>
                <td class="amount">${Number(c.soldQty || 0)}</td>
                <td class="amount">৳${fmtMoney(c.soldAmount)}</td>
                <td>${escapeHtml(formatCompanyProductsText(c.purchasedProducts) || '-')}</td>
                <td class="amount">${Number(c.purchasedQty || 0)}</td>
                <td class="amount">৳${fmtMoney(c.purchasedAmount)}</td>
                <td class="amount">৳${fmtMoney(c.paidToCompany)}</td>
                <td class="amount">৳${fmtMoney(c.currentTotalDue)}</td>
              </tr>
            `).join('') : `<tr><td colspan="9" style="text-align:center;">No company sales or purchases in this period.</td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td>-</td>
              <td class="amount">${Number(totals.soldQty || 0)}</td>
              <td class="amount">৳${fmtMoney(totals.soldAmount)}</td>
              <td>-</td>
              <td class="amount">${Number(totals.purchasedQty || 0)}</td>
              <td class="amount">৳${fmtMoney(totals.purchasedAmount)}</td>
              <td class="amount">৳${fmtMoney(totals.paidToCompany)}</td>
              <td class="amount">৳${fmtMoney(totals.currentTotalDue)}</td>
            </tr>
          </tfoot>
        </table>
        <script>window.onload = function() { window.print(); }</script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const activeSelectedReport = useMemo(() => {
    if (!selectedReport) return null;
    return reports.find((r) => (
      (r.id && selectedReport.id && r.id === selectedReport.id) ||
      r.reportDate === selectedReport.reportDate
    )) || selectedReport;
  }, [reports, selectedReport]);

  if (currentRole !== 'Admin') {
    return (
      <div className="page-container fade-in">
        <div className="glass-card access-denied-card">
          <span className="denied-icon">🔒</span>
          <h2>{t.reports.accessDeniedTitle}</h2>
          <p>{t.reports.accessDeniedDesc}</p>
          <button type="button" className="btn btn-secondary" style={{ marginTop: '12px' }} onClick={onBack}>
            {t.common?.back || '← Back'}
          </button>
        </div>
      </div>
    );
  }

  if (!isFinanceUnlocked) {
    return (
      <div className="page-container fade-in">
        <FinanceAuth onVerified={unlockFinance} onLocked={lockFinance} onBack={onBack} t={t} />
      </div>
    );
  }

  const handleGenerateToday = async () => {
    try {
      const report = await generateDailyReport(todayStr(), transactions, medicines, customers, companies, returns);
      const allReports = await loadReports();
      setReports(allReports);
      setSelectedReport(report);
    } catch (error) {
      console.error('Failed to generate today report', error);
    }
  };

  const handleExportCSV = (report) => {
    const purchaseAmount = getReportPurchaseAmount(report);
    const rows = [
      ['Metric', 'Value'],
      ['Report Date', report.reportDate],
      ['Total Sales Amount', report.totalSalesAmount],
      ['Total Purchase Amount (Inventory)', purchaseAmount],
      ['Total Purchase Cost (Sold)', report.totalPurchaseCost],
      ['Gross Profit', report.grossProfit],
      ['Net Profit', report.netProfit],
      ['Total Cash Received', report.totalCashReceived],
      ['Total Due Collected', report.totalDueCollected],
      ['Total Customer Due Created', report.totalCustomerDueCreated],
      ['Total Paid to Companies', report.totalAmountPaidToCompanies],
      ['Total Company Payable', report.totalCompanyPayable],
      ['Total Transactions', report.totalTransactions],
      ['Total Return Refunds', report.totalReturnRefunds],
      ['Total Due Adjusted', report.totalDueAdjusted],
      ['Created At', report.createdAt],
      ['Last Updated', report.lastUpdatedAt]
    ];

    const companySummary = getCompanyPaymentSummary(report);
    const purchaseSummary = getCompanyPurchaseSummary(report);

    if (purchaseSummary.length > 0) {
      rows.push([]);
      rows.push(['Purchases by Company (Inventory)']);
      rows.push(['Company Name', 'Purchases Count', 'Total Purchase Amount', 'Paid Now', 'Due Added']);
      purchaseSummary.forEach(c => {
        rows.push([c.companyName, c.purchaseCount, c.totalAmount, c.amountPaid, c.dueAmount]);
      });
    }

    if (report.companyPurchases && report.companyPurchases.length > 0) {
      rows.push([]);
      rows.push(['Inventory / Company Purchase Entries']);
      rows.push(['Company', 'Items', 'Total Amount', 'Paid Now', 'Due Added', 'Date']);
      report.companyPurchases.forEach(p => {
        rows.push([p.companyName, formatPurchaseItems(p.products, p.totalAmount), p.totalAmount, p.amountPaid || 0, p.dueAmount || 0, p.date]);
      });
    }

    if (companySummary.length > 0) {
      rows.push([]);
      rows.push(['Paid to Companies (Individual)']);
      rows.push(['Company Name', 'Payments Count', 'Total Paid']);
      companySummary.forEach(c => {
        rows.push([c.companyName, c.paymentCount, c.totalPaid]);
      });
    }

    if (report.companyPayments && report.companyPayments.length > 0) {
      rows.push([]);
      rows.push(['Company Payment Transactions']);
      rows.push(['Company', 'Amount', 'Method', 'Remaining Due', 'Date', 'Note']);
      report.companyPayments.forEach(p => {
        rows.push([p.companyName, p.amount, p.paymentMethod || 'Cash', p.remainingDue || 0, p.date, p.note || '']);
      });
    }

    const reportLedger = getCompanyLedgerForReport(report);
    if (reportLedger.length > 0) {
      rows.push([]);
      rows.push(['Company-wise Sales & Purchases (Pay According to Sale)']);
      rows.push(['Company', 'Products Sold', 'Sold Qty', 'Sold Amount (BDT)', 'Sold Cost (BDT)', 'Products Purchased', 'Purchased Qty', 'Purchased Amount (BDT)', 'Paid in Period (BDT)', 'Current Due (BDT)']);
      reportLedger.forEach(c => {
        rows.push([
          c.companyName,
          formatCompanyProductsText(c.soldProducts) || '-',
          c.soldQty,
          c.soldAmount,
          c.soldCost,
          formatCompanyProductsText(c.purchasedProducts) || '-',
          c.purchasedQty,
          c.purchasedAmount,
          c.paidToCompany,
          c.currentTotalDue
        ]);
      });
    }

    if (report.returnTransactions && report.returnTransactions.length > 0) {
      rows.push([]);
      rows.push(['Return Transactions']);
      rows.push(['Return ID', 'Invoice', 'Customer', 'Medicine', 'Qty', 'Refund', 'Due Adjustment', 'Cash Refund', 'Processed By', 'Reason', 'Date']);
      report.returnTransactions.forEach(r => {
        rows.push([r.id, r.originalInvoiceId, r.customerName, r.medicineName, r.returnQuantity, r.refundAmount, r.dueAdjustment, r.cashRefund, r.processedBy, r.reason, r.returnDate]);
      });
    }

    const csv = rows.map(r => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `financial-report-${report.reportDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = (report) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const companySummary = getCompanyPaymentSummary(report);
    const purchaseSummary = getCompanyPurchaseSummary(report);
    const companyLedger = getCompanyLedgerForReport(report);
    const purchaseAmount = getReportPurchaseAmount(report);

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Financial Report - ${escapeHtml(report.reportDate)}</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 40px; color: #000; }
          h1 { font-size: 24px; margin-bottom: 8px; }
          .meta { color: #666; margin-bottom: 24px; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
          th, td { border: 1px solid #ddd; padding: 10px; text-align: left; font-size: 14px; }
          th { background: #f5f5f5; font-weight: 600; }
          .amount { text-align: right; font-family: monospace; }
          .section-title { font-size: 18px; font-weight: bold; margin: 24px 0 12px; border-bottom: 2px solid #000; padding-bottom: 6px; }
        </style>
      </head>
      <body>
        <h1>${report.isRangeReport ? 'Date Range Financial Report' : 'Daily Financial Report'}</h1>
        <div class="meta">
          Report Period: ${escapeHtml(report.reportDate)} | Created: ${escapeHtml(new Date(report.createdAt).toLocaleString())} | Last Updated: ${escapeHtml(new Date(report.lastUpdatedAt).toLocaleString())}
        </div>

        <div class="section-title">Summary</div>
        <table>
          <tr><th>Metric</th><th class="amount">Amount (৳)</th></tr>
          <tr><td>Total Sales Amount</td><td class="amount">${fmtMoney(report.totalSalesAmount)}</td></tr>
          <tr><td>Total Purchase Amount (Inventory)</td><td class="amount">${fmtMoney(purchaseAmount)}</td></tr>
          <tr><td>Total Purchase Cost (Sold)</td><td class="amount">${fmtMoney(report.totalPurchaseCost)}</td></tr>
          <tr><td>Gross Profit</td><td class="amount">${fmtMoney(report.grossProfit)}</td></tr>
          <tr><td>Net Profit</td><td class="amount">${fmtMoney(report.netProfit)}</td></tr>
          <tr><td>Total Cash Received</td><td class="amount">${fmtMoney(report.totalCashReceived)}</td></tr>
          <tr><td>Total Due Collected</td><td class="amount">${fmtMoney(report.totalDueCollected)}</td></tr>
          <tr><td>Total Customer Due Created</td><td class="amount">${fmtMoney(report.totalCustomerDueCreated)}</td></tr>
          <tr><td>Total Paid to Companies</td><td class="amount">${fmtMoney(report.totalAmountPaidToCompanies)}</td></tr>
          <tr><td>Total Company Payable</td><td class="amount">${fmtMoney(report.totalCompanyPayable)}</td></tr>
          <tr><td>Total Transactions</td><td class="amount">${Number(report.totalTransactions || 0)}</td></tr>
          <tr><td>Total Return Refunds</td><td class="amount">৳${fmtMoney(report.totalReturnRefunds)}</td></tr>
          <tr><td>Total Due Adjusted</td><td class="amount">৳${fmtMoney(report.totalDueAdjusted)}</td></tr>
        </table>

        ${companyLedger.length > 0 ? `
        <div class="section-title">Company-wise Sales & Purchases (Pay According to Sale)</div>
        <table>
          <tr><th>Company</th><th>Products Sold</th><th class="amount">Sold Qty</th><th class="amount">Sold (৳)</th><th>Products Purchased</th><th class="amount">Purchased Qty</th><th class="amount">Purchased (৳)</th><th class="amount">Paid (৳)</th><th class="amount">Current Due (৳)</th></tr>
          ${companyLedger.map(c => `
            <tr>
              <td>${escapeHtml(c.companyName)}</td>
              <td>${escapeHtml(formatCompanyProductsText(c.soldProducts) || '-')}</td>
              <td class="amount">${Number(c.soldQty || 0)}</td>
              <td class="amount">৳${fmtMoney(c.soldAmount)}</td>
              <td>${escapeHtml(formatCompanyProductsText(c.purchasedProducts) || '-')}</td>
              <td class="amount">${Number(c.purchasedQty || 0)}</td>
              <td class="amount">৳${fmtMoney(c.purchasedAmount)}</td>
              <td class="amount">৳${fmtMoney(c.paidToCompany)}</td>
              <td class="amount">৳${fmtMoney(c.currentTotalDue)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${purchaseSummary.length > 0 ? `
        <div class="section-title">Purchases Added (Inventory / Company)</div>
        <table>
          <tr><th>Company</th><th>Purchases</th><th class="amount">Total Amount (৳)</th><th class="amount">Due Added (৳)</th></tr>
          ${purchaseSummary.map(c => `
            <tr>
              <td>${escapeHtml(c.companyName)}</td>
              <td>${Number(c.purchaseCount || 0)}</td>
              <td class="amount">৳${fmtMoney(c.totalAmount)}</td>
              <td class="amount">৳${fmtMoney(c.dueAmount)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${report.companyPurchases && report.companyPurchases.length > 0 ? `
        <div class="section-title">Inventory Purchase Entries</div>
        <table>
          <tr><th>Company</th><th>Items</th><th>Date</th><th class="amount">Total (৳)</th><th class="amount">Due Added (৳)</th></tr>
          ${report.companyPurchases.map(p => `
            <tr>
              <td>${escapeHtml(p.companyName)}</td>
              <td>${escapeHtml(formatPurchaseItems(p.products, p.totalAmount) || '-')}</td>
              <td>${escapeHtml(new Date(p.date).toLocaleString())}</td>
              <td class="amount">৳${fmtMoney(p.totalAmount)}</td>
              <td class="amount">৳${fmtMoney(p.dueAmount)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${companySummary.length > 0 ? `
        <div class="section-title">Paid to Companies (Individual)</div>
        <table>
          <tr><th>Company</th><th>Payments</th><th class="amount">Total Paid (৳)</th></tr>
          ${companySummary.map(c => `
            <tr>
              <td>${escapeHtml(c.companyName)}</td>
              <td>${Number(c.paymentCount || 0)}</td>
              <td class="amount">৳${fmtMoney(c.totalPaid)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${report.companyPayments && report.companyPayments.length > 0 ? `
        <div class="section-title">Company Payment Transactions</div>
        <table>
          <tr><th>Company</th><th>Method</th><th>Date</th><th>Note</th><th class="amount">Amount (৳)</th><th class="amount">Remaining Due (৳)</th></tr>
          ${report.companyPayments.map(p => `
            <tr>
              <td>${escapeHtml(p.companyName)}</td>
              <td>${escapeHtml(p.paymentMethod || 'Cash')}</td>
              <td>${escapeHtml(new Date(p.date).toLocaleString())}</td>
              <td>${escapeHtml(p.note || '-')}</td>
              <td class="amount">৳${fmtMoney(p.amount)}</td>
              <td class="amount">৳${fmtMoney(p.remainingDue)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${report.salesTransactions && report.salesTransactions.length > 0 ? `
        <div class="section-title">Sales Transactions</div>
        <table>
          <tr><th>Invoice</th><th>Date</th><th>Cashier</th><th>Total</th><th>Cash Received</th></tr>
          ${report.salesTransactions.map(tx => `
            <tr>
              <td>${escapeHtml(tx.id)}</td>
              <td>${escapeHtml(new Date(tx.timestamp).toLocaleString())}</td>
              <td>${escapeHtml(tx.salesperson)}</td>
              <td class="amount">৳${fmtMoney(tx.total)}</td>
              <td class="amount">৳${fmtMoney(tx.cashReceived)}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        ${report.returnTransactions && report.returnTransactions.length > 0 ? `
        <div class="section-title">Return Transactions</div>
        <table>
          <tr><th>Return ID</th><th>Invoice</th><th>Customer</th><th>Medicine</th><th>Qty</th><th>Refund</th><th>Due Adj</th><th>Cash Refund</th><th>Processed By</th><th>Reason</th><th>Date</th></tr>
          ${report.returnTransactions.map(r => `
            <tr>
              <td>${escapeHtml(r.id)}</td>
              <td>${escapeHtml(r.originalInvoiceId)}</td>
              <td>${escapeHtml(r.customerName)}</td>
              <td>${escapeHtml(r.medicineName)}</td>
              <td>${Number(r.returnQuantity || 0)}</td>
              <td class="amount">৳${fmtMoney(r.refundAmount)}</td>
              <td class="amount">৳${fmtMoney(r.dueAdjustment)}</td>
              <td class="amount">৳${fmtMoney(r.cashRefund)}</td>
              <td>${escapeHtml(r.processedBy || '-')}</td>
              <td>${escapeHtml(r.reason)}</td>
              <td>${escapeHtml(new Date(r.returnDate).toLocaleString())}</td>
            </tr>
          `).join('')}
        </table>
        ` : ''}

        <script>window.onload = function() { window.print(); }</script>
      </body>
    `);
    printWindow.document.close();
  };

  const isTodayRange = filterType === 'today';

  return (
    <div className="page-container fade-in">
      {/* Page Header */}
      <div className="reports-header">
        <div>
          <h2>{t.financialReports.title}</h2>
          <p className="subtitle">{t.financialReports.subtitle}</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t.common?.back || '← Back'}
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="reports-stats-grid">
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.todaySales : t.financialReports.sales}</span>
          <h3>৳ {fmtMoney(aggregated.totalSalesAmount)}</h3>
          <span className="report-kpi-sub">{t.financialReports.todaySalesSub}</span>
        </div>
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.companyPayments : t.financialReports.companyPaid}</span>
          <h3>৳ {fmtMoney(aggregated.totalAmountPaidToCompanies)}</h3>
          <span className="report-kpi-sub">{t.financialReports.companyPaymentsSub}</span>
        </div>
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.customerCollections : t.financialReports.dueCollected}</span>
          <h3>৳ {fmtMoney(aggregated.totalDueCollected)}</h3>
          <span className="report-kpi-sub">{t.financialReports.customerCollectionsSub}</span>
        </div>
        <div className="glass-card report-kpi profit-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.profit : t.financialReports.grossProfit}</span>
          <h3>৳ {fmtMoney(aggregated.grossProfit)}</h3>
          <span className="report-kpi-sub">{t.financialReports.profitSub.replace('{value}', (aggregated.totalSalesAmount > 0 ? ((aggregated.grossProfit / aggregated.totalSalesAmount) * 100).toFixed(1) : '0.0'))}</span>
        </div>
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{t.financialReports.purchaseAmount}</span>
          <h3>৳ {fmtMoney(aggregated.totalPurchaseAmount)}</h3>
          <span className="report-kpi-sub">{t.financialReports.purchaseAmountSub}</span>
        </div>
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.expenses : t.financialReports.purchaseCost}</span>
          <h3>৳ {fmtMoney(aggregated.totalPurchaseCost)}</h3>
          <span className="report-kpi-sub">{t.financialReports.expensesSub}</span>
        </div>
        <div className="glass-card report-kpi">
          <span className="report-kpi-lbl">{isTodayRange ? t.financialReports.netProfit : t.financialReports.netProfitCol}</span>
          <h3>৳ {fmtMoney(aggregated.netProfit)}</h3>
          <span className="report-kpi-sub">{t.financialReports.netProfitSub}</span>
        </div>
      </div>

      {/* Individual Company Payments Breakdown */}
      <div className="glass-card company-payments-breakdown-card">
        <div className="company-payments-breakdown-header">
          <h3>Paid to Companies (Individual)</h3>
          <span className="report-kpi-sub">
            Total Paid: <strong>৳ {aggregated.totalAmountPaidToCompanies.toFixed(2)}</strong>
          </span>
        </div>
        {aggregated.companyPaymentTotals.length > 0 ? (
          <div className="company-payments-breakdown-grid">
            {aggregated.companyPaymentTotals.map((c) => (
              <div key={c.companyId || c.companyName} className="company-payment-pill">
                <div>
                  <div className="company-payment-pill-name">{c.companyName}</div>
                  <div className="company-payment-pill-meta">
                    {c.paymentCount} payment{c.paymentCount === 1 ? '' : 's'}
                  </div>
                </div>
                <div className="company-payment-pill-amount">
                  ৳ {Number(c.totalPaid || 0).toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="report-kpi-sub" style={{ margin: 0 }}>
            No company payments recorded in the selected date range.
          </p>
        )}
      </div>

      {/* Inventory / Company Purchases Breakdown */}
      <div className="glass-card company-payments-breakdown-card">
        <div className="company-payments-breakdown-header">
          <h3>Purchases Added (Inventory / Company)</h3>
          <span className="report-kpi-sub">
            Total Purchase Amount: <strong>৳ {aggregated.totalPurchaseAmount.toFixed(2)}</strong>
          </span>
        </div>
        {aggregated.companyPurchaseTotals.length > 0 ? (
          <div className="company-payments-breakdown-grid">
            {aggregated.companyPurchaseTotals.map((c) => (
              <div key={c.companyId || c.companyName} className="company-payment-pill">
                <div>
                  <div className="company-payment-pill-name">{c.companyName}</div>
                  <div className="company-payment-pill-meta">
                    {c.purchaseCount} purchase{c.purchaseCount === 1 ? '' : 's'} &bull; Due: ৳{Number(c.dueAmount || 0).toFixed(2)}
                  </div>
                </div>
                <div className="company-payment-pill-amount">
                  ৳ {Number(c.totalAmount || 0).toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="report-kpi-sub" style={{ margin: 0 }}>
            No inventory purchases recorded in the selected date range.
          </p>
        )}
      </div>

      {/* Company-wise Sales & Purchases (Pay According to Sale) */}
      <div className="glass-card company-ledger-card">
        <div className="company-ledger-header">
          <div>
            <h3>Company-wise Sales &amp; Purchases (Pay by Sale)</h3>
            <p className="report-kpi-sub" style={{ margin: 0 }}>
              See how many products &amp; how many taka sold vs purchased per company for Today, any Particular Day, or Selected Range.
            </p>
          </div>
          <div className="company-ledger-controls">
            <button
              type="button"
              className={`btn btn-sm ${companyViewMode === 'today' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCompanyViewMode('today')}
            >
              Today
            </button>
            <button
              type="button"
              className={`btn btn-sm ${companyViewMode === 'particularDay' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCompanyViewMode('particularDay')}
            >
              Particular Day
            </button>
            {companyViewMode === 'particularDay' && (
              <input
                type="date"
                className="form-control"
                style={{ width: 'auto', minHeight: '34px', padding: '4px 10px' }}
                value={companyReportDate}
                onChange={(e) => setCompanyReportDate(e.target.value)}
                aria-label="Company report particular day"
              />
            )}
            <button
              type="button"
              className={`btn btn-sm ${companyViewMode === 'selectedRange' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setCompanyViewMode('selectedRange')}
            >
              Use Selected Range
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleExportCompanyLedgerCSV}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handlePrintCompanyLedger}
            >
              Print
            </button>
          </div>
        </div>

        <div className="company-ledger-summary-pills">
          <div className="company-ledger-pill">
            <span>Period</span>
            <strong>{companyLedgerPeriod.label}</strong>
          </div>
          <div className="company-ledger-pill">
            <span>Total Sold</span>
            <strong className="text-success">
              ৳ {fmtMoney(activeCompanyLedger.totals.soldAmount)} ({activeCompanyLedger.totals.soldQty} qty)
            </strong>
          </div>
          <div className="company-ledger-pill">
            <span>Total Purchased</span>
            <strong>
              ৳ {fmtMoney(activeCompanyLedger.totals.purchasedAmount)} ({activeCompanyLedger.totals.purchasedQty} qty)
            </strong>
          </div>
          <div className="company-ledger-pill">
            <span>Paid to Companies (Period)</span>
            <strong>৳ {fmtMoney(activeCompanyLedger.totals.paidToCompany)}</strong>
          </div>
        </div>

        <div className="table-wrapper" style={{ marginBottom: 0 }}>
          <table className="company-ledger-table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Products Sold</th>
                <th>Sold Qty</th>
                <th>Sold Amount (৳)</th>
                <th>Products Purchased</th>
                <th>Purchased Qty</th>
                <th>Purchased Amount (৳)</th>
                <th>Paid in Period (৳)</th>
              </tr>
            </thead>
            <tbody>
              {activeCompanyLedger.companies.length === 0 ? (
                <tr>
                  <td colSpan="8" className="empty-table-cell">
                    No company sales or inventory purchases recorded for {companyLedgerPeriod.label}.
                  </td>
                </tr>
              ) : (
                activeCompanyLedger.companies.map((c) => (
                  <tr key={c.companyId || c.companyName}>
                    <td>
                      <strong>{c.companyName}</strong>
                      <div className="company-ledger-sub">
                        Total Payable Due: <span className={c.currentTotalDue > 0 ? 'text-danger' : ''}>৳ {fmtMoney(c.currentTotalDue)}</span>
                      </div>
                    </td>
                    <td>
                      {c.soldProducts.length > 0 ? (
                        <div className="company-ledger-products">
                          {c.soldProducts.map((p) => (
                            <span key={`${c.companyName}-sold-${p.name}`}>
                              {p.name} ({p.quantity} &bull; ৳{fmtMoney(p.amount)})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="company-ledger-sub">No sales</span>
                      )}
                    </td>
                    <td>{c.soldQty}</td>
                    <td>
                      <strong className="text-success">৳ {fmtMoney(c.soldAmount)}</strong>
                      <div className="company-ledger-sub">Cost: ৳ {fmtMoney(c.soldCost)}</div>
                    </td>
                    <td>
                      {c.purchasedProducts.length > 0 ? (
                        <div className="company-ledger-products">
                          {c.purchasedProducts.map((p) => (
                            <span key={`${c.companyName}-pur-${p.name}`}>
                              {p.name} ({p.quantity}{p.amount > 0 ? ` • ৳${fmtMoney(p.amount)}` : ''})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="company-ledger-sub">No purchases</span>
                      )}
                    </td>
                    <td>{c.purchasedQty}</td>
                    <td>
                      <strong>৳ {fmtMoney(c.purchasedAmount)}</strong>
                      {c.purchaseDueAdded > 0 && (
                        <div className="company-ledger-sub">Due added: ৳ {fmtMoney(c.purchaseDueAdded)}</div>
                      )}
                    </td>
                    <td>৳ {fmtMoney(c.paidToCompany)}</td>
                  </tr>
                ))
              )}
            </tbody>
            {activeCompanyLedger.companies.length > 0 && (
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td>-</td>
                  <td>{activeCompanyLedger.totals.soldQty}</td>
                  <td className="text-success">৳ {fmtMoney(activeCompanyLedger.totals.soldAmount)}</td>
                  <td>-</td>
                  <td>{activeCompanyLedger.totals.purchasedQty}</td>
                  <td>৳ {fmtMoney(activeCompanyLedger.totals.purchasedAmount)}</td>
                  <td>৳ {fmtMoney(activeCompanyLedger.totals.paidToCompany)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Toolbar */}
      <div className="glass-card reports-toolbar">
        <div className="reports-toolbar-grid">
          <div className="form-group no-margin">
            <label className="form-label">{t.financialReports.dateRangeLabel}</label>
            <select
              className="form-control"
              value={filterType}
              onChange={(e) => {
                setFilterType(e.target.value);
                setRangeError('');
              }}
            >
              <option value="today">{t.financialReports.today}</option>
              <option value="yesterday">{t.financialReports.yesterday}</option>
              <option value="singleDay">Particular Day</option>
              <option value="last7">{t.financialReports.last7Days}</option>
              <option value="last30">{t.financialReports.last30Days}</option>
              <option value="thisMonth">{t.financialReports.thisMonth}</option>
              <option value="lastMonth">{t.financialReports.lastMonth}</option>
              <option value="thisYear">{t.financialReports.thisYear}</option>
              <option value="lastYear">{t.financialReports.lastYear}</option>
              <option value="custom">{t.financialReports.customRange}</option>
            </select>
          </div>
          {filterType === 'singleDay' && (
            <div className="form-group no-margin">
              <label className="form-label">Select Day</label>
              <input
                type="date"
                className="form-control"
                value={specificDay}
                onChange={(e) => {
                  setSpecificDay(e.target.value);
                  setRangeError('');
                }}
              />
            </div>
          )}

          {filterType === 'custom' && (
            <>
              <div className="form-group no-margin">
                <label className="form-label">{t.financialReports.fromDate}</label>
                <input
                  type="date"
                  className="form-control"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                />
              </div>
              <div className="form-group no-margin">
                <label className="form-label">{t.financialReports.toDate}</label>
                <input
                  type="date"
                  className="form-control"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="form-group no-margin reports-toolbar-actions">
            <button type="button" className="btn btn-primary" onClick={handleGenerateToday}>
              {t.financialReports.generateTodayReport}
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleGenerateRangeReport}>
              Generate Range Report
            </button>
          </div>
        </div>
        <div className="reports-range-banner">
          <span>
            Selected Range:{' '}
            <strong>
              {selectedRangeBounds.fromStr && selectedRangeBounds.toStr
                ? (selectedRangeBounds.fromStr === selectedRangeBounds.toStr
                  ? selectedRangeBounds.fromStr
                  : `${selectedRangeBounds.fromStr} to ${selectedRangeBounds.toStr}`)
                : 'Select From & To dates'}
            </strong>
          </span>
        </div>
        {rangeError && <div className="reports-range-error">{rangeError}</div>}
      </div>

      {/* Reports List */}
      <div className="table-wrapper">
        <div className="table-container">
          <table className="custom-table reports-table">
            <thead>
              <tr>
                <th>{t.financialReports.reportDate}</th>
                <th>{t.financialReports.createdAt}</th>
                <th>{t.financialReports.lastUpdated}</th>
                <th>{t.financialReports.sales}</th>
                <th>{t.financialReports.purchaseAmountCol}</th>
                <th>{t.financialReports.purchaseCost}</th>
                <th>{t.financialReports.grossProfit}</th>
                <th>{t.financialReports.netProfitCol}</th>
                <th>{t.financialReports.cashReceived}</th>
                <th>{t.financialReports.dueCollected}</th>
                <th>{t.financialReports.companyPaid}</th>
                <th>{t.financialReports.companyPayable}</th>
                <th>{t.financialReports.transactions}</th>
                <th>Return Refunds</th>
                <th>Due Adjusted</th>
                <th>{t.financialReports.actions}</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr>
                  <td colSpan="16" className="empty-table-cell">
                    Loading reports...
                  </td>
                </tr>
              )}
              {!isLoading && filteredReports.length === 0 && (
                <tr>
                  <td colSpan="16" className="empty-table-cell">
                    {t.financialReports.noReports}
                  </td>
                </tr>
              )}
              {filteredReports.map(r => {
                const rowCompanySummary = getCompanyPaymentSummary(r);
                const rowPurchaseSummary = getCompanyPurchaseSummary(r);
                const rowPurchaseAmount = getReportPurchaseAmount(r);
                return (
                <tr key={r.id || r.reportDate}>
                  <td><strong>{r.reportDate}</strong></td>
                  <td>{new Date(r.createdAt).toLocaleString()}</td>
                  <td>{new Date(r.lastUpdatedAt).toLocaleString()}</td>
                  <td>৳ {Number(r.totalSalesAmount || 0).toFixed(2)}</td>
                  <td className="company-paid-cell">
                    <strong>৳ {rowPurchaseAmount.toFixed(2)}</strong>
                    {rowPurchaseSummary.length > 0 && (
                      <div className="company-paid-breakdown-list">
                        {rowPurchaseSummary.map((c) => (
                          <div key={c.companyId || c.companyName} className="company-paid-breakdown-item">
                            <span>{c.companyName}</span>
                            <span>৳{Number(c.totalAmount || 0).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>৳ {Number(r.totalPurchaseCost || 0).toFixed(2)}</td>
                  <td className="text-success">৳ {Number(r.grossProfit || 0).toFixed(2)}</td>
                  <td className="text-success">৳ {Number(r.netProfit || 0).toFixed(2)}</td>
                  <td>৳ {Number(r.totalCashReceived || 0).toFixed(2)}</td>
                  <td>৳ {Number(r.totalDueCollected || 0).toFixed(2)}</td>
                  <td className="company-paid-cell">
                    <strong>৳ {Number(r.totalAmountPaidToCompanies || 0).toFixed(2)}</strong>
                    {rowCompanySummary.length > 0 && (
                      <div className="company-paid-breakdown-list">
                        {rowCompanySummary.map((c) => (
                          <div key={c.companyId || c.companyName} className="company-paid-breakdown-item">
                            <span>{c.companyName}</span>
                            <span>৳{Number(c.totalPaid || 0).toFixed(2)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>৳ {Number(r.totalCompanyPayable || 0).toFixed(2)}</td>
                  <td>{r.totalTransactions || 0}</td>
                  <td>৳ {Number(r.totalReturnRefunds || 0).toFixed(2)}</td>
                  <td>৳ {Number(r.totalDueAdjusted || 0).toFixed(2)}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => setSelectedReport(r)} title="View">
                        👁️
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => handleExportCSV(r)} title="Export CSV">
                        📥
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => handlePrint(r)} title="Print">
                        🖨️
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Report Detail Modal */}
      {activeSelectedReport && (
        <div className="modal-overlay" onClick={() => setSelectedReport(null)}>
          <div className="modal-container" style={{ maxWidth: '800px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{t.financialReports.reportDetails} - {activeSelectedReport.reportDate}</h3>
              <button className="modal-close-btn" onClick={() => setSelectedReport(null)}>×</button>
            </div>

            <div className="report-detail-grid">
              <div className="glass-card">
                <h4>{t.financialReports.summary}</h4>
                <div className="report-detail-rows">
                  <div className="report-detail-row"><span>{t.financialReports.totalSalesAmount}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalSalesAmount)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalPurchaseAmount}:</span><strong>৳ {fmtMoney(getReportPurchaseAmount(activeSelectedReport))}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalPurchaseCost}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalPurchaseCost)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.grossProfit}:</span><strong style={{ color: 'var(--success)' }}>৳ {fmtMoney(activeSelectedReport.grossProfit)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.netProfitCol}:</span><strong style={{ color: 'var(--success)' }}>৳ {fmtMoney(activeSelectedReport.netProfit)}</strong></div>
                </div>
              </div>

              <div className="glass-card">
                <h4>{t.financialReports.flows}</h4>
                <div className="report-detail-rows">
                  <div className="report-detail-row"><span>{t.financialReports.totalCashReceived}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalCashReceived)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalDueCollected}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalDueCollected)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalCustomerDueCreated}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalCustomerDueCreated)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalAmountPaidToCompanies}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalAmountPaidToCompanies)}</strong></div>
                  <div className="report-detail-row"><span>{t.financialReports.totalCompanyPayable}:</span><strong>৳ {fmtMoney(activeSelectedReport.totalCompanyPayable)}</strong></div>
                </div>
              </div>

              {(Number(activeSelectedReport.totalReturnRefunds || 0) > 0 || Number(activeSelectedReport.totalDueAdjusted || 0) > 0) && (
                <div className="glass-card">
                  <h4>Returns / Refunds</h4>
                  <div className="report-detail-rows">
                    <div className="report-detail-row"><span>Total Return Refunds (Cash):</span><strong style={{ color: 'var(--danger)' }}>৳ {fmtMoney(activeSelectedReport.totalReturnRefunds)}</strong></div>
                    <div className="report-detail-row"><span>Total Due Adjusted:</span><strong style={{ color: 'var(--success)' }}>৳ {fmtMoney(activeSelectedReport.totalDueAdjusted)}</strong></div>
                  </div>
                </div>
              )}

              {(() => {
                const detailLedger = getCompanyLedgerForReport(activeSelectedReport);
                if (detailLedger.length === 0) return null;
                return (
                  <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
                    <h4>Company-wise Sales &amp; Purchases (Pay by Sale)</h4>
                    <div className="table-wrapper" style={{ marginBottom: 0 }}>
                      <table className="company-ledger-table" style={{ minWidth: '720px' }}>
                        <thead>
                          <tr>
                            <th>Company</th>
                            <th>Sold</th>
                            <th>Purchased</th>
                            <th>Paid in Period</th>
                            <th>Current Due</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailLedger.map((c) => (
                            <tr key={`modal-ledger-${c.companyId || c.companyName}`}>
                              <td><strong>{c.companyName}</strong></td>
                              <td>
                                <strong className="text-success">৳ {fmtMoney(c.soldAmount)}</strong> ({c.soldQty} qty)
                                {c.soldProducts.length > 0 && (
                                  <div className="company-ledger-sub">{formatCompanyProductsText(c.soldProducts)}</div>
                                )}
                              </td>
                              <td>
                                <strong>৳ {fmtMoney(c.purchasedAmount)}</strong> ({c.purchasedQty} qty)
                                {c.purchasedProducts.length > 0 && (
                                  <div className="company-ledger-sub">{formatCompanyProductsText(c.purchasedProducts)}</div>
                                )}
                              </td>
                              <td>৳ {fmtMoney(c.paidToCompany)}</td>
                              <td className={c.currentTotalDue > 0 ? 'text-danger' : ''}>৳ {fmtMoney(c.currentTotalDue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const detailPurchaseSummary = getCompanyPurchaseSummary(activeSelectedReport);
                if (detailPurchaseSummary.length === 0) return null;
                return (
                  <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
                    <h4>Purchases Added (Inventory / Company)</h4>
                    <div className="report-detail-rows">
                      {detailPurchaseSummary.map((c) => (
                        <div key={c.companyId || c.companyName} className="report-detail-row">
                          <span>
                            <strong>{c.companyName}</strong> ({c.purchaseCount} purchase{c.purchaseCount === 1 ? '' : 's'})
                          </span>
                          <strong>৳ {fmtMoney(c.totalAmount)}</strong>
                        </div>
                      ))}
                      {Array.isArray(activeSelectedReport.companyPurchases) && activeSelectedReport.companyPurchases.length > 0 && (
                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border)', fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {activeSelectedReport.companyPurchases.map((p, idx) => (
                            <div key={`${p.companyId || p.companyName}-purchase-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                              <span>
                                {p.companyName}
                                {formatPurchaseItems(p.products, p.totalAmount) ? ` • ${formatPurchaseItems(p.products, p.totalAmount)}` : ''}
                                {p.date ? ` • ${new Date(p.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                              </span>
                              <span>৳ {fmtMoney(p.totalAmount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const detailCompanySummary = getCompanyPaymentSummary(activeSelectedReport);
                if (detailCompanySummary.length === 0) return null;
                return (
                  <div className="glass-card" style={{ gridColumn: '1 / -1' }}>
                    <h4>Paid to Companies (Individual)</h4>
                    <div className="report-detail-rows">
                      {detailCompanySummary.map((c) => (
                        <div key={c.companyId || c.companyName} className="report-detail-row">
                          <span>
                            <strong>{c.companyName}</strong> ({c.paymentCount} payment{c.paymentCount === 1 ? '' : 's'})
                          </span>
                          <strong>৳ {fmtMoney(c.totalPaid)}</strong>
                        </div>
                      ))}
                      {Array.isArray(activeSelectedReport.companyPayments) && activeSelectedReport.companyPayments.length > 0 && (
                        <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid var(--border)', fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          {activeSelectedReport.companyPayments.map((p, idx) => (
                            <div key={`${p.companyId || p.companyName}-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                              <span>
                                {p.companyName} &bull; {p.paymentMethod || 'Cash'}
                                {p.note ? ` (${p.note})` : ''} &bull; {new Date(p.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                              <span>৳ {fmtMoney(p.amount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => handleExportCSV(activeSelectedReport)}>{t.financialReports.exportCSV}</button>
              <button className="btn btn-secondary" onClick={() => handlePrint(activeSelectedReport)}>{t.financialReports.print}</button>
              <button className="btn btn-primary" onClick={() => setSelectedReport(null)}>{t.common.close}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
