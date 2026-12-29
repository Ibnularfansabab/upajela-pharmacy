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

export default function SellingHistory({ transactions = [], onBack, t }) {
  const todayStr = toLocalDateStr(new Date());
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

  const summary = useMemo(() => {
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

  return (
    <div className="page-container fade-in">
      <div className="history-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2>{t?.sellingHistory?.title || 'Daily Selling History'}</h2>
          <p className="subtitle">
            {t?.sellingHistory?.subtitle || 'View daily sales invoices, items sold, and payment breakdown by date.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t?.common?.back || '← Back'}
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
              placeholder={t?.sellingHistory?.searchPlaceholder || 'Search by invoice ID, customer, medicine, or cashier...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Daily Summary */}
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
            {summary.count}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
            {t?.sellingHistory?.totalSales || 'Total Sales'}
          </div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--accent)' }}>
            {formatMoney(summary.totalAmount)}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
            {t?.sellingHistory?.cashReceived || 'Cash Received'}
          </div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--success)' }}>
            {formatMoney(summary.totalPaid)}
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px' }}>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>
            {t?.sellingHistory?.dueCreated || 'Due Created'}
          </div>
          <div style={{ fontSize: '20px', fontWeight: 700, color: summary.totalDue > 0 ? 'var(--danger)' : 'var(--text-primary)' }}>
            {formatMoney(summary.totalDue)}
          </div>
        </div>
      </div>

      {/* Transactions Table */}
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
