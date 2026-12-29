import React, { useState } from 'react';

const formatReturnReason = (reason, t) => {
  switch (reason) {
    case 'wrong': return t?.returns?.reasonWrong || 'Wrong medicine given';
    case 'damaged': return t?.returns?.reasonDamaged || 'Damaged packaging';
    case 'changed_mind': return t?.returns?.reasonChangedMind || 'Customer changed mind';
    case 'other': return t?.returns?.reasonOther || 'Other';
    default: return reason || '-';
  }
};

export default function Returns({ transactions, medicines, customers, returns, onProcessReturn, currentRole, onBack, t }) {
  const [customerSearch, setCustomerSearch] = useState('');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [showRandomSales, setShowRandomSales] = useState(false);
  const [randomSearch, setRandomSearch] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [selectedTransaction, setSelectedTransaction] = useState(null);
  const [returnItems, setReturnItems] = useState({});
  const [returnReason, setReturnReason] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const randomTransactions = React.useMemo(() => {
    const query = randomSearch.trim().toLowerCase();
    return (transactions || [])
      .filter((tx) => Boolean(tx && (tx.customer?.isWalkIn || !tx.customer?.id)))
      .filter((tx) => {
        if (!query) return true;
        const itemNames = Array.isArray(tx.items) ? tx.items.map((i) => i?.name).filter(Boolean).join(' ') : '';
        const haystack = [tx.id, tx.customer?.name, tx.customer?.phone, itemNames]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
  }, [transactions, randomSearch]);

  const liveCustomer = selectedCustomer
    ? (customers.find((c) => c.id === selectedCustomer.id) || selectedCustomer)
    : (selectedTransaction?.customer?.id
      ? (customers.find((c) => c.id === selectedTransaction.customer.id) || selectedTransaction.customer)
      : null);

  const searchByInvoice = () => {
    setError('');
    setSuccess('');
    const trimmed = invoiceSearch.trim().toLowerCase();
    if (!trimmed) return;
    const match = (transactions || []).find((tx) => String(tx?.id || '').toLowerCase() === trimmed)
      || (transactions || []).find((tx) => String(tx?.id || '').toLowerCase().includes(trimmed));
    if (!match) {
      setError(t.returns?.invoiceNotFound || 'Invoice not found.');
      return;
    }
    const txCustomer = match.customer?.id
      ? (customers.find((c) => c.id === match.customer.id) || match.customer)
      : null;
    setSelectedCustomer(txCustomer);
    setCustomerResults([]);
    selectInvoice(match);
  };

  const searchCustomer = () => {
    setError('');
    setSuccess('');
    const trimmed = customerSearch.trim().toLowerCase();
    if (!trimmed) {
      setCustomerResults([]);
      return;
    }
    const filtered = customers.filter(c => 
      c.name.toLowerCase().includes(trimmed) || 
      c.phone.includes(trimmed)
    );
    setCustomerResults(filtered);
  };

  const handleCustomerSearchChange = (value) => {
    setCustomerSearch(value);
    setSelectedCustomer(null);
    setSelectedTransaction(null);
    setReturnItems({});
    setError('');
    setSuccess('');
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) {
      setCustomerResults([]);
      return;
    }
    const filtered = customers.filter(c => 
      c.name.toLowerCase().includes(trimmed) || 
      c.phone.includes(trimmed)
    );
    setCustomerResults(filtered);
  };

  const selectCustomer = (customer) => {
    setSelectedCustomer(customer);
    setCustomerResults([]);
    setCustomerSearch('');
    setSelectedTransaction(null);
    setReturnItems({});
    setError('');
    setSuccess('');
  };

  const selectInvoice = (tx) => {
    setSelectedTransaction(tx);
    setShowRandomSales(false);
    const initial = {};
    tx.items.forEach(item => {
      initial[item.id] = 0;
    });
    setReturnItems(initial);
    setError('');
    setSuccess('');
  };

  const getMedicine = (medicineId) => {
    return medicines.find(m => m.id === medicineId);
  };

  const getAlreadyReturnedQty = (item) => {
    if (!selectedTransaction || !returns.length) return 0;
    const medId = item.medicineId || item.id;
    return returns
      .filter((r) => (
        r.originalInvoiceId === selectedTransaction.id &&
        r.medicineId === medId &&
        Number(r.batchNumber || 0) === Number(item.batchNumber || 0)
      ))
      .reduce((sum, r) => sum + (r.returnQuantity || 0), 0);
  };

  const getAvailableReturnQty = (item) => {
    const alreadyReturned = getAlreadyReturnedQty(item);
    return Math.max(0, (item.quantity || 0) - alreadyReturned);
  };

  const getEffectiveUnitPrice = (item) => {
    if (!selectedTransaction) return Number(item?.price || 0);
    const subtotal = Number(selectedTransaction.subtotal || 0);
    const total = Number(selectedTransaction.total ?? subtotal);
    const ratio = subtotal > 0 ? Math.max(0, Math.min(1, total / subtotal)) : 1;
    return Number(item?.price || 0) * ratio;
  };

  const getTotalRefund = () => {
    if (!selectedTransaction) return 0;
    const rawTotal = selectedTransaction.items.reduce((sum, item) => {
      const returnQty = returnItems[item.id] || 0;
      return sum + (returnQty * getEffectiveUnitPrice(item));
    }, 0);
    const alreadyRefunded = returns
      .filter((r) => r.originalInvoiceId === selectedTransaction.id)
      .reduce((sum, r) => sum + Number(r.refundAmount || 0), 0);
    const maxRemainingRefund = Math.max(0, Number(selectedTransaction.total || 0) - alreadyRefunded);
    return Number(Math.min(rawTotal, maxRemainingRefund).toFixed(2));
  };

  const getRefundBreakdown = () => {
    if (!selectedTransaction || !liveCustomer) return null;
    const returnAmount = getTotalRefund();
    if (returnAmount === 0) return null;

    const isDueSale = selectedTransaction.paymentType === 'due' || selectedTransaction.paymentType === 'partial';
    const previousDue = isDueSale ? Number(liveCustomer.dueAmount || 0) : 0;
    const dueAdjustment = Math.min(previousDue, returnAmount);
    const newDue = Math.max(0, previousDue - dueAdjustment);
    const cashRefund = Number((returnAmount - dueAdjustment).toFixed(2));

    return {
      returnAmount,
      previousDue,
      dueAdjustment,
      newDue,
      cashRefund,
      isDueSale
    };
  };

  const handleReturnQtyChange = (itemId, rawValue) => {
    const item = selectedTransaction?.items.find(i => i.id === itemId);
    if (!item) return;

    const availableQty = getAvailableReturnQty(item);
    if (availableQty <= 0) return;

    const cleaned = String(rawValue).replace(/[^0-9]/g, '');
    const num = cleaned === '' ? 0 : parseInt(cleaned, 10);

    if (num < 0) {
      setReturnItems(prev => ({ ...prev, [itemId]: 0 }));
      setError('');
      return;
    }

    if (num > availableQty) {
      setError(t.returns?.exceededSoldQuantity || 'Return quantity cannot exceed sold quantity.');
      setReturnItems(prev => ({ ...prev, [itemId]: availableQty }));
      return;
    }

    setError('');
    setReturnItems(prev => ({ ...prev, [itemId]: num }));
  };

  const processReturn = async () => {
    setError('');
    setSuccess('');
    if (!selectedTransaction) return;

    const hasReturn = Object.values(returnItems).some(qty => qty > 0);
    if (!hasReturn) {
      setError(t.returns?.selectItem || 'Please select at least one item to return.');
      return;
    }

    const returnAmount = getTotalRefund();
    const isDueSale = selectedTransaction.paymentType === 'due' || selectedTransaction.paymentType === 'partial';
    const previousDue = isDueSale && liveCustomer ? Number(liveCustomer.dueAmount || 0) : 0;
    const totalDueAdjustment = Math.min(previousDue, returnAmount);

    const selectedLines = selectedTransaction.items
      .map((item) => ({ item, returnQty: returnItems[item.id] || 0 }))
      .filter(({ returnQty }) => returnQty > 0);

    const missingMed = selectedLines.find(({ item }) => !getMedicine(item.medicineId || item.id));
    if (missingMed) {
      setError(`"${missingMed.item.name}" is no longer in inventory and cannot be restored.`);
      return;
    }

    const rawLineSum = selectedLines.reduce(
      (sum, { item, returnQty }) => sum + (returnQty * getEffectiveUnitPrice(item)),
      0
    );

    const returnRecords = [];
    for (const { item, returnQty } of selectedLines) {
      const medId = item.medicineId || item.id;
      const share = rawLineSum > 0 ? (returnQty * getEffectiveUnitPrice(item)) / rawLineSum : 0;
      const refundAmount = Number((returnAmount * share).toFixed(2));
      const itemDueAdjustment = Number((totalDueAdjustment * share).toFixed(2));
      const itemCashRefund = Number((refundAmount - itemDueAdjustment).toFixed(2));

      returnRecords.push({
        id: `RET-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        returnDate: new Date().toISOString(),
        originalInvoiceId: selectedTransaction.id,
        customerId: selectedTransaction.customer?.id || null,
        customerName: selectedTransaction.customer?.name || 'Walk-in Customer',
        medicineId: medId,
        medicineName: item.name,
        batchNumber: item.batchNumber,
        batchLabel: item.batchNo || (item.batchNumber ? `Batch ${item.batchNumber}` : '-'),
        returnQuantity: returnQty,
        reason: returnReason.trim() || '-',
        refundAmount,
        dueAdjustment: itemDueAdjustment,
        cashRefund: itemCashRefund,
        refundType: selectedTransaction.paymentType === 'due' ? 'adjust_due' : selectedTransaction.paymentType === 'partial' ? 'partial' : 'cash',
        processedBy: currentRole,
        status: 'completed'
      });
    }

    if (returnRecords.length === 0) return;

    try {
      await onProcessReturn({
        returns: returnRecords,
        originalTransaction: selectedTransaction,
        returnItems: returnRecords.map(r => ({
          medicineId: r.medicineId,
          batchNumber: r.batchNumber,
          quantity: r.returnQuantity
        }))
      });

      const totalRefund = returnRecords.reduce((sum, r) => sum + r.refundAmount, 0);
      const totalDueAdj = returnRecords.reduce((sum, r) => sum + (r.dueAdjustment || 0), 0);
      const totalCashRef = returnRecords.reduce((sum, r) => sum + (r.cashRefund || 0), 0);
      setSuccess(t.returns?.processSuccess || `Return processed successfully. Total refund: ৳${totalRefund.toFixed(2)} (Due: ৳${totalDueAdj.toFixed(2)}, Cash: ৳${totalCashRef.toFixed(2)})`);
      setSelectedTransaction(null);
      setReturnItems({});
      setReturnReason('');
      setSelectedCustomer(null);
      setInvoiceSearch('');
    } catch (err) {
      setError(err?.message || 'Failed to process return.');
    }
  };
  const getCustomerInvoices = () => {
    if (!liveCustomer) return [];

    const historyEntries = (liveCustomer.paymentHistory || [])
      .filter(entry => entry.type === 'sale' && entry.invoiceNumber)
      .sort((a, b) => new Date(b.purchaseDate || b.createdAt) - new Date(a.purchaseDate || a.createdAt));

    const transactionMap = new Map();
    for (const tx of transactions) {
      if (!tx || typeof tx !== 'object' || !tx.id) continue;
      transactionMap.set(tx.id, tx);
    }

    return historyEntries.map(entry => {
      const tx = transactionMap.get(entry.invoiceNumber);
      if (tx) {
        return tx;
      }
      return {
        id: entry.invoiceNumber,
        timestamp: entry.purchaseDate || entry.createdAt,
        items: Array.isArray(entry.products) ? entry.products.map((p, idx) => ({
          id: p.medicineId || p.id || 'history-' + idx,
          medicineId: p.medicineId || p.id,
          name: p.name || 'Unknown',
          batchNumber: p.batchNumber || '-',
          batchNo: p.batchNumber || '-',
          quantity: p.quantity || 0,
          price: p.price || 0,
        })) : [],
        total: entry.totalAmount || entry.totalBill || 0,
        cashReceived: entry.cashPaid || 0,
        paymentType: entry.paymentType || 'cash',
        customer: {
          id: selectedCustomer.id,
          name: selectedCustomer.name,
          phone: selectedCustomer.phone,
        },
      };
    });
  };

  const resetAll = () => {
    setSelectedCustomer(null);
    setSelectedTransaction(null);
    setReturnItems({});
    setReturnReason('');
    setCustomerSearch('');
    setCustomerResults([]);
    setError('');
    setSuccess('');
  };

  return (
    <div className="page-container fade-in">
      <div className="glass-card" style={{ maxWidth: '900px', margin: '0 auto' }}>
        <div className="modal-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <h3>{t.returns?.title || 'Returns / Refunds'}</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
            {t.common?.back || '← Back'}
          </button>
        </div>

        {!selectedCustomer && !selectedTransaction && (
          <div style={{ display: 'grid', gap: '14px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t.returns?.searchCustomer || 'Search Customer by Name or Mobile'}</label>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="form-control"
                  style={{ flex: '1 1 200px', minWidth: 0 }}
                  placeholder={t.returns?.customerPlaceholder || 'Enter customer name or mobile number...'}
                  value={customerSearch}
                  onChange={(e) => {
                    setShowRandomSales(false);
                    handleCustomerSearchChange(e.target.value);
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchCustomer(); } }}
                />
                <button type="button" className="btn btn-primary" onClick={searchCustomer}>
                  {t.returns?.search || 'Search'}
                </button>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">{t.returns?.searchInvoice || 'Search by Invoice Number (Walk-in / Any Sale)'}</label>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="form-control"
                  style={{ flex: '1 1 200px', minWidth: 0 }}
                  placeholder={t.returns?.invoicePlaceholder || 'Enter invoice number (e.g. TX-1234)'}
                  value={invoiceSearch}
                  onChange={(e) => {
                    setInvoiceSearch(e.target.value);
                    setError('');
                    setSuccess('');
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); searchByInvoice(); } }}
                />
                <button type="button" className="btn btn-secondary" onClick={searchByInvoice}>
                  {t.returns?.search || 'Search'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' }}>
              <button
                type="button"
                className={`btn ${showRandomSales ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setShowRandomSales((prev) => !prev);
                  setCustomerSearch('');
                  setCustomerResults([]);
                  setError('');
                  setSuccess('');
                }}
              >
                🚶 {t.returns?.randomOption || 'Random / Walk-in Sales'} ({(transactions || []).filter((tx) => tx && (tx.customer?.isWalkIn || !tx.customer?.id)).length})
              </button>
            </div>

            {showRandomSales && (
              <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '14px', background: 'var(--bg-card)' }}>
                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <input
                    type="text"
                    className="form-control"
                    placeholder={t.returns?.randomSearchPlaceholder || 'Filter random / walk-in sales by invoice, name, phone, or medicine...'}
                    value={randomSearch}
                    onChange={(e) => setRandomSearch(e.target.value)}
                  />
                </div>
                {randomTransactions.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '18px', color: 'var(--text-muted)', fontSize: '13px' }}>
                    {t.returns?.noRandomSales || 'No random / walk-in sales found.'}
                  </div>
                ) : (
                  <div style={{ maxHeight: '320px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {randomTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        onClick={() => selectInvoice(tx)}
                        style={{
                          padding: '12px 14px',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-md)',
                          cursor: 'pointer',
                          background: 'var(--bg-secondary)',
                          transition: 'all 0.2s ease',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <div>
                            <strong style={{ color: 'var(--text-primary)' }}>{tx.id}</strong>
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '8px' }}>
                              {new Date(tx.timestamp || tx.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <strong>৳{Number(tx.total || 0).toFixed(2)}</strong>
                        </div>
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                          {tx.customer?.name || 'Walk-in Customer'}
                          {tx.customer?.phone ? ` • ${tx.customer.phone}` : ''}
                          {' • '}
                          {Array.isArray(tx.items) ? tx.items.map((i) => `${i.name} ×${i.quantity}`).join(', ') : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!selectedCustomer && customerSearch.trim() && (
          <div style={{ marginTop: '16px' }}>
            {customerResults.length > 0 ? (
              <>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                  {t.returns?.searchResults || 'Search Results'} ({customerResults.length})
                </div>
            {customerResults.map(customer => (
              <div 
                key={customer.id} 
                onClick={() => selectCustomer(customer)}
                style={{ 
                  padding: '12px 16px', 
                  border: '1px solid var(--border)', 
                  borderRadius: 'var(--radius-md)', 
                  marginBottom: '8px', 
                  cursor: 'pointer',
                  background: 'var(--bg-secondary)',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-tertiary)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'var(--bg-secondary)'}
              >
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{customer.name}</div>
                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>📱 {customer.phone}</div>
              </div>
              ))}
            </>
          ) : (
            <div style={{ padding: '12px 16px', color: 'var(--danger)', fontSize: '13px', fontWeight: 600 }}>
              {t.returns?.noCustomerFound || 'This customer is not existing.'}
            </div>
          )}
          </div>
        )}

        {selectedCustomer && !selectedTransaction && (
          <div style={{ marginTop: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <strong>{t.returns?.customer || 'Customer'}:</strong> {selectedCustomer.name}
                <br />
                <strong>{t.returns?.phone || 'Mobile'}:</strong> {selectedCustomer.phone}
              </div>
              <button type="button" className="btn btn-secondary" onClick={resetAll} style={{ padding: '6px 12px', fontSize: '12px' }}>
                {t.returns?.changeCustomer || 'Change Customer'}
              </button>
            </div>

            <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>
              {t.returns?.invoices || 'Invoices'} ({getCustomerInvoices().length})
            </div>

            {(() => {
              const invoices = getCustomerInvoices();

              if (invoices.length === 0) {
                return (
                  <div style={{ textAlign: 'center', padding: '30px', color: 'var(--text-muted)' }}>
                    {t.returns?.noPurchaseHistory || 'No purchase history found.'}
                  </div>
                );
              }

              return (
                <div style={{ maxHeight: '400px', overflowY: 'auto' }}>
                  {invoices.map(tx => (
                    <div
                      key={tx.id}
                      onClick={() => selectInvoice(tx)}
                      style={{
                        padding: '12px 16px',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md)',
                        marginBottom: '8px',
                        cursor: 'pointer',
                        background: 'var(--bg-secondary)',
                        transition: 'all 0.2s ease'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-tertiary)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'var(--bg-secondary)'}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{tx.id}</span>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '8px' }}>
                            {new Date(tx.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 600 }}>৳{Number(tx.total || 0).toFixed(2)}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                            {tx.paymentType === 'cash' ? 'Cash' : tx.paymentType === 'due' ? 'Due' : 'Partial'}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                        {tx.items?.length || 0} items
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}

        {error && <div style={{ color: 'var(--danger)', fontSize: '13px', marginBottom: '12px', fontWeight: 600, marginTop: '12px' }}>{error}</div>}
        {success && <div style={{ color: 'var(--success)', fontSize: '13px', marginBottom: '12px', fontWeight: 600, marginTop: '12px' }}>{success}</div>}

        {selectedTransaction && (
          <div style={{ marginTop: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div>
                <strong>{t.returns?.invoice || 'Invoice'}:</strong> {selectedTransaction.id}
                <br />
                <strong>{t.returns?.date || 'Date'}:</strong> {new Date(selectedTransaction.timestamp).toLocaleString()}
                <br />
                <strong>{t.returns?.customer || 'Customer'}:</strong> {selectedTransaction.customer?.name || 'Walk-in Customer'}
                {selectedTransaction.customer?.phone ? (
                  <>
                    <br />
                    <strong>{t.returns?.phone || 'Mobile'}:</strong> {selectedTransaction.customer.phone}
                  </>
                ) : null}
              </div>
              <div style={{ textAlign: 'right' }}>
                <strong>{t.returns?.total || 'Total'}:</strong> ৳{Number(selectedTransaction.total || 0).toFixed(2)}
                <br />
                <strong>{t.returns?.paid || 'Paid'}:</strong> ৳{Number(selectedTransaction.cashReceived || 0).toFixed(2)}
                <div style={{ marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setSelectedTransaction(null);
                      setReturnItems({});
                      setReturnReason('');
                      setError('');
                    }}
                  >
                    {t.returns?.changeInvoice || 'Change Invoice'}
                  </button>
                </div>
              </div>
            </div>

            {(() => {
              const breakdown = getRefundBreakdown();
              if (breakdown) {
                return (
                  <div style={{ display: 'flex', gap: '16px', marginBottom: '16px', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 200px', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>{t.returns?.previousDue || 'Previous Due'}</div>
                      <div style={{ fontWeight: 600 }}>৳{breakdown.previousDue.toFixed(2)}</div>
                    </div>
                    <div style={{ flex: '1 1 200px', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>{t.returns?.returnAmount || 'Return Amount'}</div>
                      <div style={{ fontWeight: 600, color: 'var(--accent)' }}>৳{breakdown.returnAmount.toFixed(2)}</div>
                    </div>
                    <div style={{ flex: '1 1 200px', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>{t.returns?.dueAdjustment || 'Due Adjustment'}</div>
                      <div style={{ fontWeight: 600, color: 'var(--success)' }}>-৳{breakdown.dueAdjustment.toFixed(2)}</div>
                    </div>
                    <div style={{ flex: '1 1 200px', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>{t.returns?.newDue || 'New Due'}</div>
                      <div style={{ fontWeight: 600 }}>৳{breakdown.newDue.toFixed(2)}</div>
                    </div>
                    {breakdown.cashRefund > 0 && (
                      <div style={{ flex: '1 1 200px', background: 'var(--bg-secondary)', padding: '12px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' }}>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>{t.returns?.cashRefund || 'Cash Refund'}</div>
                        <div style={{ fontWeight: 600, color: 'var(--danger)' }}>৳{breakdown.cashRefund.toFixed(2)}</div>
                      </div>
                    )}
                  </div>
                );
              }
              return null;
            })()}
            <div className="table-container" style={{ marginBottom: '16px', overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: '620px', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.medicine || 'Medicine'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.batch || 'Batch'}</th>
                    <th style={{ textAlign: 'center', padding: '8px' }}>{t.returns?.sold || 'Sold'}</th>
                    <th style={{ textAlign: 'center', padding: '8px' }}>{t.returns?.returnQty || 'Return Qty'}</th>
                    <th style={{ textAlign: 'center', padding: '8px' }}>Available</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>{t.returns?.price || 'Price'}</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>{t.returns?.refund || 'Refund'}</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTransaction.items.map(item => {
                    const returnQty = returnItems[item.id] || 0;
                    const availableQty = getAvailableReturnQty(item);
                    const effectiveUnitPrice = getEffectiveUnitPrice(item);
                    const refund = Number((returnQty * effectiveUnitPrice).toFixed(2));

                    return (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '10px 8px' }}>
                          {item.name}
                        </td>
                        <td style={{ padding: '10px 8px' }}>{item.batchNo || item.batchNumber}</td>
                        <td style={{ textAlign: 'center', padding: '10px 8px' }}>{item.quantity}</td>
                        <td style={{ textAlign: 'center', padding: '10px 8px' }}>
                          <input
                            type="number"
                            min="0"
                            max={availableQty}
                            step="1"
                            inputMode="numeric"
                            className="form-control"
                            style={{ width: '80px', textAlign: 'center' }}
                            value={returnQty}
                            onChange={(e) => handleReturnQtyChange(item.id, e.target.value)}
                            disabled={availableQty === 0}
                          />
                        </td>
                        <td style={{ textAlign: 'center', padding: '10px 8px' }}>{availableQty}</td>
                        <td style={{ textAlign: 'right', padding: '10px 8px' }}>৳{Number(item.price || 0).toFixed(2)}</td>
                        <td style={{ textAlign: 'right', padding: '10px 8px' }}>৳{refund.toFixed(2)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="form-group">
              <label className="form-label">{t.returns?.reason || 'Return Reason'}</label>
              <select
                className="form-control"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
              >
                <option value="">{t.returns?.selectReason || 'Select reason'}</option>
                <option value="wrong">{t.returns?.reasonWrong || 'Wrong medicine given'}</option>
                <option value="damaged">{t.returns?.reasonDamaged || 'Damaged packaging'}</option>
                <option value="changed_mind">{t.returns?.reasonChangedMind || 'Customer changed mind'}</option>
                <option value="other">{t.returns?.reasonOther || 'Other'}</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ fontSize: '16px', fontWeight: 600, color: 'var(--text-primary)' }}>
                {t.returns?.totalRefund || 'Total Refund'}: ৳{getTotalRefund().toFixed(2)}
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => { setSelectedTransaction(null); setReturnItems({}); setError(''); setSuccess(''); }}>
                  {t.returns?.cancel || 'Cancel'}
                </button>
                <button type="button" className="btn btn-primary" onClick={processReturn} disabled={Object.values(returnItems).every(qty => qty === 0)}>
                  {t.returns?.processReturn || 'Process Return'}
                </button>
              </div>
            </div>
          </div>
        )}

        {(!selectedCustomer && !customerResults.length && !selectedTransaction && returns.length === 0) && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
            <span style={{ fontSize: '48px', display: 'block', marginBottom: '12px' }}>🔍</span>
            <p>{t.returns?.searchHint || 'Search for a customer to view their invoices and process returns.'}</p>
          </div>
        )}

        {!selectedCustomer && !customerResults.length && !selectedTransaction && returns.length > 0 && (
          <div style={{ marginTop: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
              <h4 style={{ margin: 0, color: 'var(--text-primary)' }}>{t.returns?.historyTitle || 'Return History'}</h4>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{returns.length} records</span>
            </div>
            <div className="table-container" style={{ maxHeight: '400px', overflowY: 'auto', overflowX: 'auto' }}>
              <table style={{ width: '100%', minWidth: '820px', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid var(--border)' }}>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.customer || 'Customer'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.invoice || 'Invoice'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.medicine || 'Medicine'}</th>
                    <th style={{ textAlign: 'center', padding: '8px' }}>{t.returns?.returnQty || 'Qty'}</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>{t.returns?.refund || 'Refund'}</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>{t.returns?.dueAdjustment || 'Due Adjustment'}</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>{t.returns?.cashRefund || 'Cash Refund'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.processedBy || 'Processed By'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.reason || 'Reason'}</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>{t.returns?.date || 'Date'}</th>
                  </tr>
                </thead>
                <tbody>
                  {returns.slice(0, 20).map(record => (
                    <tr key={record.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '8px' }}>{record.customerName}</td>
                      <td style={{ padding: '8px' }}>{record.originalInvoiceId}</td>
                      <td style={{ padding: '8px' }}>{record.medicineName}</td>
                      <td style={{ textAlign: 'center', padding: '8px' }}>{record.returnQuantity}</td>
                      <td style={{ textAlign: 'right', padding: '8px' }}>৳{Number(record.refundAmount || 0).toFixed(2)}</td>
                      <td style={{ textAlign: 'right', padding: '8px' }}>৳{Number(record.dueAdjustment || 0).toFixed(2)}</td>
                      <td style={{ textAlign: 'right', padding: '8px' }}>৳{Number(record.cashRefund || 0).toFixed(2)}</td>
                      <td style={{ padding: '8px' }}>{record.processedBy || '-'}</td>
                      <td style={{ padding: '8px' }}>{formatReturnReason(record.reason, t)}</td>
                      <td style={{ padding: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                        {new Date(record.returnDate).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
