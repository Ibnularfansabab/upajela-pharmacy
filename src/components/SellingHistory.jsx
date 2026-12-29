import React, { useMemo, useState } from 'react';
import ReceiptModal from './ReceiptModal';
import './History.css';

const toLocalDateStr = (value = new Date()) => {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatTimeOnly = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const formatMoney = (value) => `৳ ${Number(value || 0).toFixed(2)}`;

const formatReturnReason = (reason, t) => {
  switch (reason) {
    case 'wrong': return t?.returns?.reasonWrong || 'Wrong medicine given';
    case 'damaged': return t?.returns?.reasonDamaged || 'Damaged packaging';
    case 'changed_mind': return t?.returns?.reasonChangedMind || 'Customer changed mind';
    case 'other': return t?.returns?.reasonOther || 'Other';
    default: return reason || '-';
  }
};

export default function SellingHistory({ transactions = [], returns = [], onBack, t }) {
  const todayStr = toLocalDateStr(new Date());
  const [activeView, setActiveView] = useState('selling'); // 'selling' | 'returns'
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [search, setSearch] = useState('');
  const [receiptTx, setReceiptTx] = useState(null);

  const dayTransactions = useMemo(() => {
    const targetDate = selectedDate || todayStr;
    const query = search.trim().toLowerCase();

    return (transactions || [])
      .filter((tx) => {
        if (!tx || typeof tx !== 'object') return false;
        const txDate = toLocalDateStr(tx.timestamp || tx.createdAt);
        if (txDate !== targetDate) return false;

        if (!query) return true;
        const itemNames = Array.isArray(tx.items)
          ? tx.items.map((item) => item?.name).filter(Boolean).join(' ')
          : '';
        const haystack = [
          tx.id,
          tx.customer?.name,
          tx.customer?.phone,
          tx.salesperson,
          tx.paymentType,
          itemNames,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => {
        const ta = new Date(a.timestamp || a.createdAt || 0).getTime();
        const tb = new Date(b.timestamp || b.createdAt || 0).getTime();
        return tb - ta;
      });
  }, [transactions, selectedDate, todayStr, search]);

  const dayReturns = useMemo(() => {
    const targetDate = selectedDate || todayStr;
    const query = search.trim().toLowerCase();

    return (returns || [])
      .filter((r) => {
        if (!r || typeof r !== 'object') return false;
        const retDate = toLocalDateStr(r.returnDate || r.createdAt);
        if (retDate !== targetDate) return false;

        if (!query) return true;
        const haystack = [
          r.id,
          r.originalInvoiceId,
          r.customerName,
          r.medicineName,
          r.batchLabel,
          r.reason,
          r.processedBy,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => {
        const ta = new Date(a.returnDate || a.createdAt || 0).getTime();
        const tb = new Date(b.returnDate || b.createdAt || 0).getTime();
        return tb - ta;
      });
  }, [returns, selectedDate, todayStr, search]);

  const sellingSummary = useMemo(() => {
    return dayTransactions.reduce(
      (acc, tx) => {
        const total = Number(tx.total || 0);
        const cashPaid = Number(tx.cashReceived || 0);
        const due = Number(tx.dueAmount ?? Math.max(0, total - cashPaid));
        return {
          count: acc.count + 1,
          totalAmount: acc.totalAmount + total,
          totalPaid: acc.totalPaid + cashPaid,
          totalDue: acc.totalDue + due,
        };
      },
      { count: 0, totalAmount: 0, totalPaid: 0, totalDue: 0 }
    );
  }, [dayTransactions]);

  const returnSummary = useMemo(() => {
    return dayReturns.reduce(
      (acc, r) => {
        const refund = Number(r.refundAmount || 0);
        const dueAdj = Number(r.dueAdjustment || 0);
        const cashRef = Number(r.cashRefund ?? Math.max(0, refund - dueAdj));
        return {
          count: acc.count + 1,
          totalRefund: acc.totalRefund + refund,
          totalDueAdj: acc.totalDueAdj + dueAdj,
          totalCashRefund: acc.totalCashRefund + cashRef,
        };
      },
      { count: 0, totalRefund: 0, totalDueAdj: 0, totalCashRefund: 0 }
    );
  }, [dayReturns]);

  return (
    <div className="page-container fade-in">
      <div className="history-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2>{t?.sellingHistory?.title || 'Daily Selling & Return History'}</h2>
          <p className="subtitle">
            {t?.sellingHistory?.subtitle || 'View daily sales invoices, returns, items, and payment breakdown by date.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t?.common?.back || '← Back'}
        </button>
      </div>

      {/* Tabs */}
      <div className="history-tabs">
        <button
          type="button"
          className={`history-tab ${activeView === 'selling' ? 'active' : ''}`}
          onClick={() => setActiveView('selling')}
        >
          🧾 {t?.sellingHistory?.sellingTab || 'Selling History'} ({dayTransactions.length})
        </button>
        <button
          type="button"
          className={`history-tab ${activeView === 'returns' ? 'active' : ''}`}
          onClick={() => setActiveView('returns')}
        >
          ↩️ {t?.sellingHistory?.returnTab || 'Return History'} ({dayReturns.length})
        </button>
      </div>

      {/* Filters */}
      <div className="glass-card history-filters">
        <div className="history-filters-grid">
          <div className="form-group no-margin">
            <label className="form-label" htmlFor="sellingHistoryDate">
              {t?.sellingHistory?.dateLabel || 'Date'}
            </label>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                id="sellingHistoryDate"
                type="date"
                className="form-control"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value || todayStr)}
              />
              {selectedDate !== todayStr && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => setSelectedDate(todayStr)}
                >
                  {t?.sellingHistory?.today || 'Today'}
                </button>
              )}
            </div>
          </div>

          <div className="form-group no-margin" style={{ flex: '1 1 260px' }}>
            <label className="form-label" htmlFor="sellingHistorySearch">
              {t?.common?.search || 'Search'}
            </label>
            <input
              id="sellingHistorySearch"
              type="text"
              className="form-control"
              placeholder={
                activeView === 'selling'
                  ? (t?.sellingHistory?.searchPlaceholder || 'Search by invoice ID, customer, medicine, or cashier...')
                  : (t?.sellingHistory?.returnSearchPlaceholder || 'Search by invoice ID, customer, medicine, reason, or staff...')
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {activeView === 'selling' ? (
        <>
          {/* Daily Selling Summary */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '14px',
              marginBottom: '20px',
            }}
          >
            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.totalInvoices || 'Total Invoices'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {sellingSummary.count}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.totalSales || 'Total Sales'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--accent)' }}>
                {formatMoney(sellingSummary.totalAmount)}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.cashReceived || 'Cash Received'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--success)' }}>
                {formatMoney(sellingSummary.totalPaid)}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.dueCreated || 'Due Created'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: sellingSummary.totalDue > 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
                {formatMoney(sellingSummary.totalDue)}
              </div>
            </div>
          </div>

          {/* Selling Table */}
          {dayTransactions.length === 0 ? (
            <div className="history-empty">
              <span>🧾</span>
              <p>{t?.sellingHistory?.empty || 'No sales recorded for the selected date.'}</p>
            </div>
          ) : (
            <div className="table-wrapper">
              <div className="table-container">
                <table className="custom-table history-table">
                  <thead>
                    <tr>
                      <th style={{ width: '50px' }}>SL</th>
                      <th>{t?.sellingHistory?.invoice || 'Invoice'}</th>
                      <th>{t?.sellingHistory?.time || 'Time'}</th>
                      <th>{t?.sellingHistory?.customer || 'Customer'}</th>
                      <th>{t?.sellingHistory?.items || 'Items'}</th>
                      <th>{t?.sellingHistory?.total || 'Total'}</th>
                      <th>{t?.sellingHistory?.paid || 'Paid'}</th>
                      <th>{t?.sellingHistory?.due || 'Due'}</th>
                      <th>{t?.sellingHistory?.cashier || 'Cashier'}</th>
                      <th>{t?.sellingHistory?.receipt || 'Receipt'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayTransactions.map((tx, idx) => {
                      const isRandom = Boolean(tx.customer?.isWalkIn || !tx.customer?.id);
                      const total = Number(tx.total || 0);
                      const paid = Number(tx.cashReceived || 0);
                      const due = Number(tx.dueAmount ?? Math.max(0, total - paid));
                      const itemsSummary = Array.isArray(tx.items) && tx.items.length > 0
                        ? tx.items.map((item) => `${item.name} ×${item.quantity}`).join(', ')
                        : '-';

                      return (
                        <tr key={tx.id || idx}>
                          <td><strong>{idx + 1}</strong></td>
                          <td><code className="item-id">{tx.id}</code></td>
                          <td>{formatTimeOnly(tx.timestamp || tx.createdAt)}</td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span style={{ fontWeight: 600 }}>
                                {tx.customer?.name || 'Walk-in Customer'}
                                {isRandom && (
                                  <span className="badge badge-info" style={{ marginLeft: '6px', fontSize: '10px' }}>
                                    Random
                                  </span>
                                )}
                              </span>
                              {tx.customer?.phone && (
                                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                  {tx.customer.phone}
                                </span>
                              )}
                            </div>
                          </td>
                          <td style={{ maxWidth: '280px', whiteSpace: 'normal', fontSize: '13px' }}>
                            {itemsSummary}
                          </td>
                          <td><strong>{formatMoney(total)}</strong></td>
                          <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatMoney(paid)}</td>
                          <td style={{ color: due > 0 ? 'var(--danger)' : 'var(--text-muted)', fontWeight: due > 0 ? 600 : 400 }}>
                            {formatMoney(due)}
                          </td>
                          <td>
                            <span className={`badge ${tx.salesperson === 'Admin' ? 'badge-success' : 'badge-info'}`}>
                              {tx.salesperson || '-'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setReceiptTx(tx)}
                            >
                              🧾 View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* Daily Return Summary */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '14px',
              marginBottom: '20px',
            }}
          >
            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.totalReturns || 'Total Returns'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)' }}>
                {returnSummary.count}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.totalRefund || 'Total Refund'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--accent)' }}>
                {formatMoney(returnSummary.totalRefund)}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.dueAdjusted || 'Due Adjusted'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--success)' }}>
                {formatMoney(returnSummary.totalDueAdj)}
              </div>
            </div>

            <div className="glass-card" style={{ padding: '16px' }}>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
                {t?.sellingHistory?.cashRefunded || 'Cash Refunded'}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--danger)' }}>
                {formatMoney(returnSummary.totalCashRefund)}
              </div>
            </div>
          </div>

          {/* Return History Table */}
          {dayReturns.length === 0 ? (
            <div className="history-empty">
              <span>↩️</span>
              <p>{t?.sellingHistory?.emptyReturns || 'No returns recorded for the selected date.'}</p>
            </div>
          ) : (
            <div className="table-wrapper">
              <div className="table-container">
                <table className="custom-table history-table">
                  <thead>
                    <tr>
                      <th style={{ width: '50px' }}>SL</th>
                      <th>{t?.sellingHistory?.invoice || 'Invoice'}</th>
                      <th>{t?.sellingHistory?.time || 'Time'}</th>
                      <th>{t?.sellingHistory?.customer || 'Customer'}</th>
                      <th>{t?.returns?.medicine || 'Medicine'}</th>
                      <th>{t?.returns?.batch || 'Batch'}</th>
                      <th>{t?.returns?.returnQty || 'Qty'}</th>
                      <th>{t?.returns?.reason || 'Reason'}</th>
                      <th>{t?.returns?.refund || 'Refund'}</th>
                      <th>{t?.returns?.dueAdjustment || 'Due Adj.'}</th>
                      <th>{t?.returns?.cashRefund || 'Cash Refund'}</th>
                      <th>{t?.sellingHistory?.processedBy || 'By'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dayReturns.map((r, idx) => {
                      const refund = Number(r.refundAmount || 0);
                      const dueAdj = Number(r.dueAdjustment || 0);
                      const cashRef = Number(r.cashRefund ?? Math.max(0, refund - dueAdj));
                      return (
                        <tr key={r.id || idx}>
                          <td><strong>{idx + 1}</strong></td>
                          <td><code className="item-id">{r.originalInvoiceId || '-'}</code></td>
                          <td>{formatTimeOnly(r.returnDate || r.createdAt)}</td>
                          <td>
                            <span style={{ fontWeight: 600 }}>{r.customerName || 'Walk-in Customer'}</span>
                            {!r.customerId && (
                              <span className="badge badge-info" style={{ marginLeft: '6px', fontSize: '10px' }}>
                                Random
                              </span>
                            )}
                          </td>
                          <td>{r.medicineName || '-'}</td>
                          <td>{r.batchLabel || (r.batchNumber ? `Batch ${r.batchNumber}` : '-')}</td>
                          <td><strong>{r.returnQuantity || 0}</strong></td>
                          <td>{formatReturnReason(r.reason, t)}</td>
                          <td><strong>{formatMoney(refund)}</strong></td>
                          <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatMoney(dueAdj)}</td>
                          <td style={{ color: cashRef > 0 ? 'var(--danger)' : 'var(--text-muted)', fontWeight: cashRef > 0 ? 600 : 400 }}>
                            {formatMoney(cashRef)}
                          </td>
                          <td>
                            <span className={`badge ${r.processedBy === 'Admin' ? 'badge-success' : 'badge-info'}`}>
                              {r.processedBy || '-'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {receiptTx && (
        <ReceiptModal
          transaction={receiptTx}
          onClose={() => setReceiptTx(null)}
          t={t}
        />
      )}
    </div>
  );
}
