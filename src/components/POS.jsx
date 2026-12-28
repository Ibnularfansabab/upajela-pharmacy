import React, { useState, useEffect } from 'react';
import ReceiptModal from './ReceiptModal';
import './POS.css';
import ConfirmDialog from './ConfirmDialog';
import {
  getCurrentSellingBatch,
  getExpiryStatus,
  getMedicineExpirySummary,
  getMedicineSellableStock,
  planMedicineSale,
} from '../utils/inventoryBatchUtils';
import { isValidOptionalBdPhone, sanitizeBdPhoneInput } from '../utils/phoneUtils';
import AutocompleteField from './AutocompleteField';
import { collectUniqueSuggestions } from '../utils/suggestionUtils';

const toLocalDateTimeInput = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export default function POS({ medicines, onCompleteSale, onAddCustomer, customers, addressSuggestions = [], currentRole, onBack, t }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState(0);
  const [cashReceived, setCashReceived] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const [currentTransaction, setCurrentTransaction] = useState(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [existingCustomerSearch, setExistingCustomerSearch] = useState('');
  const [isCustomerListOpen, setIsCustomerListOpen] = useState(false);
  const [purchaseDateMode, setPurchaseDateMode] = useState('auto');
  const [manualPurchaseDate, setManualPurchaseDate] = useState(() => toLocalDateTimeInput());
  const [customerForm, setCustomerForm] = useState({
    name: '',
    phone: '',
    address: ''
  });
  const [walkinForm, setWalkinForm] = useState({
    name: '',
    phone: ''
  });
  const [customerMode, setCustomerMode] = useState('existing'); // 'walkin' | 'existing' | 'new'
  const [isProcessing, setIsProcessing] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [showBackConfirm, setShowBackConfirm] = useState(false);

  // Search filter (show full catalog when search is empty so cashier can add directly or filter)
  useEffect(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) {
      setSearchResults(medicines);
      return;
    }

    const filtered = medicines.filter(m => 
      m.name.toLowerCase().includes(query) ||
      (m.genericName || '').toLowerCase().includes(query) ||
      (m.companyName || '').toLowerCase().includes(query) ||
      (m.category || '').toLowerCase().includes(query)
    );
    setSearchResults(filtered);
  }, [searchQuery, medicines]);

  // Cart operations
  const getCartItemQty = (item) => {
    if (item.tabletsPerStrip > 1) return Number(item.totalTablets || 0);
    return Number(item.quantity || 0);
  };

  const setCartItemQty = (item, newQty) => {
    const liveMed = medicines.find((m) => m.id === item.id) || item;
    const maxStock = Math.max(1, getMedicineSellableStock(liveMed));
    const safeQty = Math.max(1, Math.min(Number(newQty) || 1, maxStock));
    if (item.tabletsPerStrip > 1) {
      const newStrips = Math.floor(safeQty / item.tabletsPerStrip);
      const newLoose = safeQty % item.tabletsPerStrip;
      return { ...item, strips: newStrips, looseTablets: newLoose, totalTablets: safeQty };
    }
    return { ...item, quantity: safeQty };
  };

  const addToCart = (med) => {
    const sellableStock = getMedicineSellableStock(med);
    if (sellableStock <= 0) return;
    setCheckoutError('');
    setCart(prev => {
      const existing = prev.find(item => item.id === med.id);
      if (existing) {
        const currentQty = getCartItemQty(existing);
        const newQty = currentQty + 1;
        if (newQty > sellableStock) return prev;
        return prev.map(item => item.id === med.id ? setCartItemQty(item, newQty) : item);
      }
      if (med.tabletsPerStrip > 1) {
        const initialQty = Math.min(med.tabletsPerStrip, sellableStock);
        const strips = Math.floor(initialQty / med.tabletsPerStrip);
        const looseTablets = initialQty % med.tabletsPerStrip;
        return [...prev, { ...med, strips, looseTablets, totalTablets: initialQty }];
      }
      return [...prev, { ...med, quantity: 1 }];
    });
  };

  const updateCartQty = (id, amount, stock) => {
    setCheckoutError('');
    setCart(prev => {
      return prev.reduce((acc, item) => {
        if (item.id !== id) return acc.concat(item);
        const currentQty = getCartItemQty(item);
        const newQty = currentQty + amount;
        if (newQty <= 0) return acc;
        if (newQty > stock) return acc.concat(item);
        return acc.concat(setCartItemQty(item, newQty));
      }, []);
    });
  };

  const updateCartStrips = (id, delta, stock) => {
    setCheckoutError('');
    setCart(prev => {
      return prev.reduce((acc, item) => {
        if (item.id !== id || item.tabletsPerStrip <= 1) return acc.concat(item);
        const currentStrips = Number(item.strips || 0);
        const currentLoose = Number(item.looseTablets || 0);
        const newStrips = Math.max(0, currentStrips + delta);
        const newTotal = newStrips * item.tabletsPerStrip + currentLoose;
        if (newTotal > stock) return acc.concat(item);
        if (newTotal <= 0) return acc.concat({ ...item, strips: 0, looseTablets: 0, totalTablets: 0 });
        return acc.concat({ ...item, strips: newStrips, totalTablets: newTotal });
      }, []);
    });
  };

  const updateCartLoose = (id, delta, stock) => {
    setCheckoutError('');
    setCart(prev => {
      return prev.reduce((acc, item) => {
        if (item.id !== id || item.tabletsPerStrip <= 1) return acc.concat(item);
        const currentStrips = Number(item.strips || 0);
        const currentLoose = Number(item.looseTablets || 0);
        const newLoose = Math.max(0, currentLoose + delta);
        const newTotal = currentStrips * item.tabletsPerStrip + newLoose;
        if (newTotal > stock) return acc.concat(item);
        if (newTotal <= 0) return acc.concat({ ...item, strips: 0, looseTablets: 0, totalTablets: 0 });
        return acc.concat({ ...item, looseTablets: newLoose, totalTablets: newTotal });
      }, []);
    });
  };

  const removeFromCart = (id) => {
    setCheckoutError('');
    setCart(prev => prev.filter(item => item.id !== id));
  };

  // Delete confirmation for cart items
  const [cartDeleteId, setCartDeleteId] = useState(null);
  const [isCartDeleteDialogOpen, setIsCartDeleteDialogOpen] = useState(false);

  const handleCartDeleteClick = (id) => {
    setCartDeleteId(id);
    setIsCartDeleteDialogOpen(true);
  };

  const confirmCartDelete = () => {
    if (cartDeleteId != null) {
      removeFromCart(cartDeleteId);
    }
    setCartDeleteId(null);
    setIsCartDeleteDialogOpen(false);
  };

  const cancelCartDelete = () => {
    setCartDeleteId(null);
    setIsCartDeleteDialogOpen(false);
  };

  const salePlans = cart.map((item) => {
    const currentMedicine = medicines.find((medicine) => medicine.id === item.id) || item;
    const qty = item.tabletsPerStrip > 1 ? (item.totalTablets || 0) : (item.quantity || 0);
    return { item, plan: planMedicineSale(currentMedicine, qty) };
  });

  const hasStockShortfall = salePlans.some(({ plan }) => Number(plan.shortfall || 0) > 0);
  const salePlan = salePlans.flatMap(({ item, plan }) =>
    plan.saleLines.map((line) => ({
      ...line,
      cartItemId: item.id,
    }))
  );

  const salePlanByCartItem = salePlan.reduce((acc, line) => {
    if (!acc[line.cartItemId]) acc[line.cartItemId] = [];
    acc[line.cartItemId].push(line);
    return acc;
  }, {});

  // Calculations
  const subtotal = salePlan.reduce((sum, line) => sum + Number(line.lineTotal || 0), 0);

  useEffect(() => {
    if (discount > subtotal) {
      setDiscount(Number(subtotal.toFixed(2)));
    }
  }, [subtotal, discount]);

  const effectiveDiscount = Math.min(Math.max(0, Number(discount || 0)), subtotal);
  const total = Number(Math.max(0, subtotal - effectiveDiscount).toFixed(2));
  const rawPaymentEntered = cashReceived === '' ? 0 : Math.max(0, Number(cashReceived) || 0);
  const cashAmount = Number(Math.min(rawPaymentEntered, total).toFixed(2));
  const remainingDue = Number(Math.max(0, total - cashAmount).toFixed(2));
  const changeGiven = Number(Math.max(0, rawPaymentEntered - total).toFixed(2));
  const cleanNewCustomerPhone = customerForm.phone.trim();
  const isNewCustomerPhoneValid = isValidOptionalBdPhone(cleanNewCustomerPhone);
  const cleanWalkinName = walkinForm.name.trim();
  const cleanWalkinPhone = walkinForm.phone.trim();
  const isWalkinPhoneValid = isValidOptionalBdPhone(cleanWalkinPhone);
  const selectedExistingCustomer = customers.find((c) => c.id === selectedCustomerId) || null;
  const existingCustomerQuery = existingCustomerSearch.trim().toLowerCase();
  const filteredExistingCustomers = customers.filter((customer) => {
    if (!existingCustomerQuery) return true;
    return (
      String(customer.name || '').toLowerCase().includes(existingCustomerQuery) ||
      String(customer.phone || '').toLowerCase().includes(existingCustomerQuery) ||
      String(customer.address || '').toLowerCase().includes(existingCustomerQuery) ||
      String(customer.id || '').toLowerCase().includes(existingCustomerQuery)
    );
  });
  const customerReady = customerMode === 'walkin'
    ? (isWalkinPhoneValid && remainingDue === 0)
    : customerMode === 'new'
      ? Boolean(customerForm.name.trim() && isNewCustomerPhoneValid && customerForm.address.trim())
      : Boolean(selectedCustomerId);

  // Checkout submission
  const handleCheckout = async (e) => {
    e.preventDefault();
    setCheckoutError('');
    if (isProcessing) return;
    if (cart.length === 0) {
      setCheckoutError(t.pos?.emptyCartTitle || 'Cart is empty.');
      return;
    }
    if (cart.some((item) => getCartItemQty(item) <= 0)) {
      setCheckoutError('Please set a quantity greater than 0 for all items in the cart.');
      return;
    }
    if (hasStockShortfall) {
      setCheckoutError('One or more items exceed available live stock. Please adjust cart quantities.');
      return;
    }
    if (customerMode === 'walkin') {
      if (!isWalkinPhoneValid) {
        setCheckoutError('Optional mobile number must be 11 digits starting with 01 (e.g. 01712345678).');
        return;
      }
      if (remainingDue > 0) {
        setCheckoutError('Walk-in / Random customer sales must be paid in full. Click "Full Cash" or choose Existing / New Customer for due sales.');
        return;
      }
    } else if (customerMode === 'new') {
      if (!customerForm.name.trim() || !customerForm.address.trim()) {
        setCheckoutError(t.pos?.newCustomerRequired || 'Please fill in Customer Name and Address.');
        return;
      }
      if (!isNewCustomerPhoneValid) {
        setCheckoutError('Optional mobile number must be 11 digits long and start with 01 (e.g. 01712345678).');
        return;
      }
      if (cleanNewCustomerPhone && customers.some((c) => String(c.phone || '').trim() === cleanNewCustomerPhone)) {
        setCheckoutError('A customer with this phone number already exists. Please select them from Existing Customer.');
        return;
      }
    } else if (!selectedCustomerId) {
      setCheckoutError('Please select a customer, choose Walk-in / Random, or add a new customer before generating a receipt.');
      return;
    }

    if (!Array.isArray(salePlan) || salePlan.length === 0) {
      setCheckoutError(t.pos?.noSellableBatches || 'No sellable batches available for the selected items.');
      return;
    }

    setIsProcessing(true);

    try {
      let customerInfo = null;
      let customerId = customerMode === 'walkin' ? null : selectedCustomerId;
      let newlyCreatedCustomer = null;

      if (customerMode === 'walkin') {
        customerInfo = {
          id: null,
          name: cleanWalkinName || 'Walk-in Customer',
          phone: cleanWalkinPhone,
          isWalkIn: true,
        };
        customerId = null;
      } else if (customerMode === 'new' && customerForm.name.trim() && isNewCustomerPhoneValid && customerForm.address.trim()) {
        const newCustomer = {
          id: `CUST-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`,
          name: customerForm.name.trim(),
          phone: cleanNewCustomerPhone,
          address: customerForm.address.trim(),
          totalPurchaseAmount: 0,
          cashPaid: 0,
          dueAmount: 0,
          totalDue: 0,
          dueEntries: []
        };
        customerInfo = newCustomer;
        customerId = newCustomer.id;
        newlyCreatedCustomer = newCustomer;
      } else if (customerMode === 'existing' && selectedCustomerId) {
        customerInfo = customers.find(customer => customer.id === selectedCustomerId) || null;
      }

      const transactionItems = salePlan.map((line) => {
        const cartItem = cart.find(ci => ci.id === line.medicineId);
        const tps = cartItem?.tabletsPerStrip > 1 ? Number(cartItem.tabletsPerStrip) : 1;
        return {
          id: `${line.medicineId}-${line.batchNumber}`,
          medicineId: line.medicineId,
          name: line.medicineName,
          companyName: line.companyName || cartItem?.companyName || '',
          genericName: line.genericName,
          category: line.category,
          batchNumber: line.batchNumber,
          batchNo: line.batchLabel,
          quantity: line.quantity,
          price: line.price,
          cost: line.cost,
          shelfLocation: line.shelfLocation,
          strips: tps > 1 ? Math.floor(line.quantity / tps) : undefined,
          looseTablets: tps > 1 ? (line.quantity % tps) : undefined,
          totalTablets: tps > 1 ? line.quantity : undefined,
          tabletsPerStrip: tps > 1 ? tps : undefined,
        };
      });

      const calculatedSubtotal = salePlan.reduce((sum, line) => sum + Number(line.lineTotal || 0), 0);
      const appliedDiscount = Math.min(Math.max(0, Number(discount || 0)), calculatedSubtotal);
      const calculatedTotal = Number(Math.max(0, calculatedSubtotal - appliedDiscount).toFixed(2));
      const paymentAmount = Number(Math.min(Math.max(0, rawPaymentEntered), calculatedTotal).toFixed(2));
      const computedChangeGiven = Number(Math.max(0, rawPaymentEntered - calculatedTotal).toFixed(2));
      const remainingDueForReceipt = Number(Math.max(0, calculatedTotal - paymentAmount).toFixed(2));
      const paymentType = remainingDueForReceipt === 0 ? 'cash' : paymentAmount === 0 ? 'due' : 'partial';
      const parsedManualDate = purchaseDateMode === 'manual' && manualPurchaseDate
        ? new Date(manualPurchaseDate)
        : null;
      const selectedPurchaseDate = parsedManualDate && !Number.isNaN(parsedManualDate.getTime())
        ? parsedManualDate.toISOString()
        : new Date().toISOString();

      const transaction = {
        id: `TX-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
        timestamp: selectedPurchaseDate,
        salesperson: currentRole === 'Admin' ? 'Upazila (Admin)' : 'Assistant',
        items: transactionItems,
        subtotal: calculatedSubtotal,
        discount: appliedDiscount,
        total: calculatedTotal,
        cashReceived: paymentAmount,
        tenderedCash: rawPaymentEntered,
        changeGiven: computedChangeGiven,
        customer: customerInfo,
        paymentType,
        salePlan: transactionItems,
      };

      const saleSummary = customerId && calculatedTotal > 0
        ? {
            products: transactionItems,
            totalAmount: calculatedTotal,
            cashAmount: paymentAmount,
            dueAmount: remainingDueForReceipt,
            paymentType,
            purchaseDate: selectedPurchaseDate,
            invoiceNumber: transaction.id,
          }
        : null;

      if (!saleSummary && newlyCreatedCustomer) {
        await onAddCustomer?.(newlyCreatedCustomer);
      }

      await onCompleteSale({
        transaction,
        customerId: saleSummary ? customerId : null,
        newCustomer: saleSummary ? newlyCreatedCustomer : null,
        saleSummary,
      });

      setCurrentTransaction(transaction);
      setShowReceipt(true);
    } catch (err) {
      console.error('Checkout failed:', err);
      setCheckoutError(err?.message || 'Something went wrong while completing the sale. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCloseReceipt = () => {
    // Reset local checkout states
    setCart([]);
    setDiscount(0);
    setCashReceived('');
    setSearchQuery('');
    setSelectedCustomerId('');
    setExistingCustomerSearch('');
    setIsCustomerListOpen(false);
    setCustomerMode('existing');
    setCustomerForm({ name: '', phone: '', address: '' });
    setWalkinForm({ name: '', phone: '' });
    setPurchaseDateMode('auto');
    setManualPurchaseDate(toLocalDateTimeInput());
    setCheckoutError('');
    setShowReceipt(false);
    setCurrentTransaction(null);
  };

  const handleBackClick = () => {
    if (cart.length > 0) {
      setShowBackConfirm(true);
    } else {
      clearCartAndReset();
      onBack?.();
    }
  };

  const clearCartAndReset = () => {
    setCart([]);
    setDiscount(0);
    setCashReceived('');
    setSearchQuery('');
    setSelectedCustomerId('');
    setExistingCustomerSearch('');
    setIsCustomerListOpen(false);
    setCustomerMode('existing');
    setCustomerForm({ name: '', phone: '', address: '' });
    setWalkinForm({ name: '', phone: '' });
    setPurchaseDateMode('auto');
    setManualPurchaseDate(toLocalDateTimeInput());
    setCheckoutError('');
    setShowBackConfirm(false);
  };

  const confirmBackAndLeave = () => {
    clearCartAndReset();
    onBack?.();
  };

  const cancelBack = () => {
    setShowBackConfirm(false);
  };

  return (
    <div>
      <div className="page-container pos-page-layout fade-in">
      
      {/* Left panel: Medicine search and grid */}
      <div className="pos-search-panel">
        <div className="glass-card catalog-card">
          <div className="catalog-header">
            <h3>{t.pos.catalogTitle}</h3>
            <p className="catalog-subtitle">{t.pos.catalogSubtitle}</p>
          </div>
          <div className="search-bar-wrapper">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              placeholder={t.pos.searchPlaceholder}
              className="form-control pos-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (searchResults.length > 0) {
                    addToCart(searchResults[0]);
                    if (searchQuery.trim()) {
                      setSearchQuery('');
                    }
                  }
                }
              }}
            />
          </div>

          <div className="search-results-list">
            {searchResults.map(m => {
              const inCartQty = cart.find(c => c.id === m.id) ? (cart.find(c => c.id === m.id).tabletsPerStrip > 1 ? (cart.find(c => c.id === m.id).totalTablets || 0) : (cart.find(c => c.id === m.id).quantity || 0)) : 0;
              const sellableStock = getMedicineSellableStock(m);
              const remainingStock = sellableStock - inCartQty;
              const isLowStock = remainingStock < 15;
              const currentSellingBatch = getCurrentSellingBatch(m);
              const expSummary = getMedicineExpirySummary(m);
              const batchExpStatus = currentSellingBatch ? getExpiryStatus(currentSellingBatch.expiryDate) : null;

              return (
                <div key={m.id} className="search-med-item">
                  <div className="med-primary-info">
                    <div className="med-name-category">
                      <h4>{m.name}</h4>
                      <span className="badge badge-info">{m.category}</span>
                      {batchExpStatus?.isHighRisk && (
                        <span className="badge badge-warning" style={{ fontSize: '10px' }}>
                          High Risk Expiry
                        </span>
                      )}
                      {sellableStock <= 0 && expSummary.hasExpiredStock && (
                        <span className="badge badge-danger" style={{ fontSize: '10px' }}>
                          Expired
                        </span>
                      )}
                    </div>
                    <span className="med-generic">
                      {[m.genericName, m.companyName].filter(Boolean).join(' • ') || '-'}
                    </span>
                    <span className="med-location">📍 Shelf: {m.location || '-'}</span>
                    {currentSellingBatch && (
                      <span className="current-selling-batch-indicator">
                        FEFO Batch: <strong>{currentSellingBatch.batchLabel}</strong> — Stock: {currentSellingBatch.quantity}
                        {currentSellingBatch.expiryDate ? ` · Exp: ${currentSellingBatch.expiryDate}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="med-status-action">
                    <div className="med-price-stock">
                      <span className="med-price">৳ {Number(currentSellingBatch?.sellingPrice ?? m.price ?? 0).toFixed(2)}</span>
                      <span className={`med-stock ${remainingStock <= 0 ? 'out-of-stock' : isLowStock ? 'text-warning' : 'in-stock'}`}>
                        {remainingStock <= 0
                          ? (expSummary.hasExpiredStock && sellableStock <= 0 ? 'Expired (Not Sellable)' : t.pos.outOfStock)
                          : t.pos.available.replace('{count}', remainingStock)}
                      </span>
                    </div>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => addToCart(m)}
                      disabled={remainingStock <= 0}
                    >
                      {t.pos.add}
                    </button>
                  </div>
                </div>
              );
            })}

            {searchQuery.trim() && searchResults.length === 0 && (
              <div className="empty-results-msg">
                <span>{t.pos.noResults}</span>
              </div>
            )}

            {!searchQuery.trim() && medicines.length === 0 && (
              <div className="search-prompt-box">
                <span className="prompt-icon">💊</span>
                <h4>{t.pos.readyTitle}</h4>
                <p>{t.pos.readyDesc}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Right panel: Checkout and Cart details */}
      <div className="pos-checkout-panel">
        <form className="glass-card cart-card" onSubmit={handleCheckout}>
          <div className="cart-header">
            <div className="cart-header-left">
              <button type="button" className="btn btn-secondary cart-back-btn" onClick={handleBackClick} title="Back to Dashboard">
                {t.common?.back || t.pos.backButton || '← Back'}
              </button>
              <h3>{t.pos.cartTitle}</h3>
            </div>
            <span className="cart-count-badge">
              {cart.reduce((sum, item) => sum + (item.totalTablets || item.quantity || 0), 0)} {t.pos.itemsLabel}
            </span>
          </div>

          <div className="cart-items-container">
            {cart.map(item => (
              (() => {
                const currentMedicine = medicines.find((medicine) => medicine.id === item.id) || item;
                const currentSellingBatch = getCurrentSellingBatch(currentMedicine);
                const liveStock = getMedicineSellableStock(currentMedicine);

                return (
              <div key={item.id} className="cart-item-row">
                <div className="cart-item-info">
                  <h4>{item.name}</h4>
                  {item.tabletsPerStrip > 1 && (
                    <span className="cart-item-unit" style={{ color: 'var(--info)', fontWeight: 600 }}>
                      1 {t.pos?.stripUnit || 'Strip'} = {item.tabletsPerStrip} {t.pos?.tabletUnit || 'Tablets'}
                    </span>
                  )}
                  <span className="cart-item-unit">
                    {salePlanByCartItem[item.id]?.length > 1
                      ? t.pos.batchWiseBilling || 'Batch-wise pricing'
                      : `৳ ${Number(currentSellingBatch?.sellingPrice ?? item.price ?? 0).toFixed(2)} ${item.tabletsPerStrip > 1 ? t.pos?.perTablet || 'per tablet' : t.pos?.each || 'each'}`}
                  </span>
                  {salePlanByCartItem[item.id]?.length > 0 && (
                    <span className="cart-item-unit" style={{ display: 'block', fontSize: '11px' }}>
                      {salePlanByCartItem[item.id].map((line) => (
                        line.expiryDate ? `${line.batchLabel} (Exp: ${line.expiryDate})` : line.batchLabel
                      )).join(', ')}
                    </span>
                  )}
                  <span className="cart-item-unit" style={{ display: 'block', fontSize: '11px' }}>
                    FEFO Selling Batch: {currentSellingBatch?.batchLabel || '-'} · Available Stock: {currentSellingBatch?.quantity ?? liveStock}
                  </span>
                </div>
                <div className="cart-item-controls">
                  {item.tabletsPerStrip > 1 ? (
                    <div className="strip-qty-controls">
                      <div className="strip-qty-row">
                        <span className="strip-label">{t.pos?.stripsLabel || 'Strips'}:</span>
                      <div className="qty-selectors">
                        <button type="button" className="qty-btn" onClick={() => updateCartStrips(item.id, -1, liveStock)} disabled={Number(item.strips || 0) <= 0}>-</button>
                        <span className="qty-value">{Number(item.strips || 0)}</span>
                        <button type="button" className="qty-btn" onClick={() => updateCartStrips(item.id, 1, liveStock)} disabled={((Number(item.strips || 0) + 1) * item.tabletsPerStrip + Number(item.looseTablets || 0)) > liveStock}>+</button>
                      </div>
                    </div>
                    <div className="strip-qty-row">
                      <span className="strip-label">{t.pos?.looseTabletsLabel || 'Loose Tablets'}:</span>
                      <div className="qty-selectors">
                        <button type="button" className="qty-btn" onClick={() => updateCartLoose(item.id, -1, liveStock)} disabled={Number(item.looseTablets || 0) <= 0}>-</button>
                        <span className="qty-value">{Number(item.looseTablets || 0)}</span>
                        <button type="button" className="qty-btn" onClick={() => updateCartLoose(item.id, 1, liveStock)} disabled={(Number(item.strips || 0) * item.tabletsPerStrip + Number(item.looseTablets || 0)) >= liveStock}>+</button>
                      </div>
                    </div>
                    <div className="strip-qty-row total-tablets-row">
                      <span className="strip-label">{t.pos?.totalTabletsLabel || 'Total Tablets'}:</span>
                      <span className="qty-value total-tablets-value">{Number(item.totalTablets || 0)}</span>
                    </div>
                    </div>
                  ) : (
                    <div className="qty-selectors">
                      <button type="button" className="qty-btn" onClick={() => updateCartQty(item.id, -1, liveStock)} disabled={getCartItemQty(item) <= 1}>-</button>
                      <span className="qty-value">{getCartItemQty(item)}</span>
                      <button type="button" className="qty-btn" onClick={() => updateCartQty(item.id, 1, liveStock)} disabled={getCartItemQty(item) >= liveStock}>+</button>
                    </div>
                  )}
                  <span className="cart-item-total">৳ {(salePlanByCartItem[item.id]?.reduce((sum, line) => sum + Number(line.lineTotal || 0), 0) || (Number(item.price || 0) * getCartItemQty(item))).toFixed(2)}</span>
                  <button type="button" className="delete-item-btn" onClick={() => handleCartDeleteClick(item.id)} title="Remove item">🗑️</button>
                </div>
              </div>
                );
              })()
            ))}

            {cart.length === 0 && (
              <div className="empty-cart-msg">
                <span className="basket-icon">🧺</span>
                <h4>{t.pos.emptyCartTitle}</h4>
                <p>{t.pos.emptyCartDesc}</p>
              </div>
            )}
          </div>

          <div className="cart-calculation-divider" />

          {/* Pricing Calculations */}
          <div className="billing-summary">
            <div className="summary-row">
              <span>{t.pos.subtotal}</span>
              <span>৳ {subtotal.toFixed(2)}</span>
            </div>

            <div className="summary-row form-row discount-row">
              <span>{t.pos.discount}</span>
              <div className="discount-input-wrapper">
                <span className="discount-currency">৳</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="form-control discount-input"
                  value={discount === 0 ? '' : discount}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === '') return setDiscount(0);
                    const n = parseFloat(v);
                    if (Number.isNaN(n)) return;
                    setDiscount(Math.max(0, Math.min(subtotal, n)));
                  }}
                />
              </div>
            </div>

            <div className="summary-row grand-total-row">
              <span>{t.pos.total}</span>
              <span className="grand-total-val">৳ {total.toFixed(2)}</span>
            </div>

            <div className="summary-row form-row cash-received-row">
              <span>{remainingDue > 0 ? t.pos.amountPaid : t.pos.cashReceived}</span>
              <div className="cash-input-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm exact-cash-btn"
                  onClick={() => {
                    setCheckoutError('');
                    setCashReceived(total.toFixed(2));
                  }}
                  disabled={cart.length === 0}
                  title="Fill exact grand total"
                >
                  Full Cash
                </button>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0.00"
                  className="form-control cash-received-input"
                  value={cashReceived}
                  onChange={(e) => {
                    setCheckoutError('');
                    const v = e.target.value;
                    if (v === '') return setCashReceived('');
                    const n = parseFloat(v);
                    if (Number.isNaN(n)) return;
                    setCashReceived(String(Math.max(0, n)));
                  }}
                />
              </div>
            </div>

            {cart.length > 0 && remainingDue > 0 && (
              <div className="summary-row due-summary-row">
                <span>Remaining Due</span>
                <strong>৳ {remainingDue.toFixed(2)}</strong>
              </div>
            )}

            {remainingDue > 0 && (
              <div className="summary-row" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                <span>{t.pos.dueHint}</span>
              </div>
            )}

            <div className="summary-row form-row">
              <span>{t.pos.billingDateLabel}</span>
              <div className="billing-date-controls">
                <label className="radio-row">
                  <input
                    type="radio"
                    name="purchaseDateMode"
                    value="auto"
                    checked={purchaseDateMode === 'auto'}
                    onChange={() => setPurchaseDateMode('auto')}
                  />
                  <span>{t.pos.autoDateLabel}</span>
                </label>
                <label className="radio-row">
                  <input
                    type="radio"
                    name="purchaseDateMode"
                    value="manual"
                    checked={purchaseDateMode === 'manual'}
                    onChange={() => setPurchaseDateMode('manual')}
                  />
                  <span>{t.pos.manualDateLabel}</span>
                </label>
              </div>
            </div>

            {purchaseDateMode === 'manual' ? (
              <div className="summary-row form-row">
                <span>{t.pos.purchaseDate}</span>
                <input
                  type="datetime-local"
                  className="form-control billing-date-input"
                  value={manualPurchaseDate}
                  onChange={(e) => setManualPurchaseDate(e.target.value)}
                  max={toLocalDateTimeInput()}
                />
              </div>
            ) : (
              <div className="summary-row form-row">
                <span>{t.pos.purchaseDate}</span>
                <span className="billing-date-note">{t.pos.dateNow}</span>
              </div>
            )}

            <div>
              <span style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                {t.pos.customer} *
              </span>
              <div className="customer-mode-pills" role="group" aria-label="Customer billing mode">
                <button
                  type="button"
                  className={`customer-mode-pill ${customerMode === 'walkin' ? 'active' : ''}`}
                  onClick={() => {
                    setCheckoutError('');
                    setCustomerMode('walkin');
                  }}
                >
                  🚶 Walk-in / Quick
                </button>
                <button
                  type="button"
                  className={`customer-mode-pill ${customerMode === 'existing' ? 'active' : ''}`}
                  onClick={() => {
                    setCheckoutError('');
                    setCustomerMode('existing');
                  }}
                >
                  👤 {t.pos.existingCustomer}
                </button>
                <button
                  type="button"
                  className={`customer-mode-pill ${customerMode === 'new' ? 'active' : ''}`}
                  onClick={() => {
                    setCheckoutError('');
                    setCustomerMode('new');
                  }}
                >
                  ➕ {t.pos.newCustomer}
                </button>
              </div>
            </div>

            {customerMode === 'walkin' && (
              <div className="customer-pos-form">
                <span className="walkin-hint">
                  No name or phone required. Optionally enter name and/or 11-digit mobile for the receipt (Full Cash required).
                </span>
                <input
                  className="form-control"
                  placeholder="Customer name (Optional)"
                  value={walkinForm.name}
                  onChange={(e) => {
                    setCheckoutError('');
                    setWalkinForm({ ...walkinForm, name: e.target.value });
                  }}
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  className="form-control"
                  placeholder="Mobile number (Optional, 11 digits 01...)"
                  value={walkinForm.phone}
                  onChange={(e) => {
                    const digits = sanitizeBdPhoneInput(e.target.value);
                    setCheckoutError('');
                    setWalkinForm({ ...walkinForm, phone: digits });
                  }}
                />
                {walkinForm.phone.length > 0 && !isWalkinPhoneValid && (
                  <span style={{ fontSize: '11px', color: 'var(--danger)', fontWeight: 600 }}>
                    Optional mobile number must be 11 digits starting with 01 (e.g. 01712345678).
                  </span>
                )}
              </div>
            )}

            {customerMode === 'existing' && (
              <div className="pos-customer-picker">
                {selectedExistingCustomer ? (
                  <div className="pos-selected-customer-card">
                    <div className="pos-selected-customer-info">
                      <strong>{selectedExistingCustomer.name}</strong>
                      <span>
                        {selectedExistingCustomer.phone ? `📞 ${selectedExistingCustomer.phone}` : 'No phone'}
                        {selectedExistingCustomer.address ? ` • 📍 ${selectedExistingCustomer.address}` : ''}
                      </span>
                      {Number(selectedExistingCustomer.dueAmount ?? selectedExistingCustomer.totalDue ?? 0) > 0 && (
                        <span style={{ color: 'var(--danger)', fontWeight: 600 }}>
                          Previous Due: ৳{Number(selectedExistingCustomer.dueAmount ?? selectedExistingCustomer.totalDue ?? 0).toFixed(2)}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setSelectedCustomerId('');
                        setExistingCustomerSearch('');
                        setIsCustomerListOpen(true);
                        setCheckoutError('');
                      }}
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      type="text"
                      className="form-control"
                      placeholder="Search existing customer by name, phone, or address..."
                      value={existingCustomerSearch}
                      onFocus={() => setIsCustomerListOpen(true)}
                      onChange={(e) => {
                        setCheckoutError('');
                        setExistingCustomerSearch(e.target.value);
                        setIsCustomerListOpen(true);
                      }}
                    />
                    {(isCustomerListOpen || existingCustomerSearch.trim().length > 0 || customers.length > 0) && (
                      <div className="pos-customer-results">
                        {filteredExistingCustomers.length > 0 ? (
                          filteredExistingCustomers.map((customer) => {
                            const dueVal = Number(customer.dueAmount ?? customer.totalDue ?? 0);
                            return (
                              <button
                                key={customer.id}
                                type="button"
                                className="pos-customer-option"
                                onClick={() => {
                                  setSelectedCustomerId(customer.id);
                                  setExistingCustomerSearch('');
                                  setIsCustomerListOpen(false);
                                  setCheckoutError('');
                                }}
                              >
                                <div className="pos-customer-option-main">
                                  <strong>{customer.name}</strong>
                                  <span>
                                    {customer.phone || 'No phone'}
                                    {customer.address ? ` • ${customer.address}` : ''}
                                  </span>
                                </div>
                                {dueVal > 0 && (
                                  <span style={{ fontSize: '11px', color: 'var(--danger)', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                    Due ৳{dueVal.toFixed(0)}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <div style={{ padding: '10px 12px', fontSize: '12px', color: 'var(--text-muted)', textAlign: 'center' }}>
                            No matching customer found.
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {customerMode === 'new' && (
              <div className="customer-pos-form">
                <input
                  className="form-control"
                  placeholder="Customer name *"
                  value={customerForm.name}
                  onChange={(e) => {
                    setCheckoutError('');
                    setCustomerForm({ ...customerForm, name: e.target.value });
                  }}
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  className="form-control"
                  placeholder="Mobile number (Optional, 11 digits 01...)"
                  value={customerForm.phone}
                  onChange={(e) => {
                    const digits = sanitizeBdPhoneInput(e.target.value);
                    setCheckoutError('');
                    setCustomerForm({ ...customerForm, phone: digits });
                  }}
                />
                {customerForm.phone.length > 0 && !isNewCustomerPhoneValid && (
                  <span style={{ fontSize: '11px', color: 'var(--danger)', fontWeight: 600 }}>
                    Optional mobile number must be 11 digits starting with 01 (e.g. 01712345678).
                  </span>
                )}
                <AutocompleteField
                  className="form-control"
                  placeholder="Address *"
                  value={customerForm.address}
                  suggestions={collectUniqueSuggestions(addressSuggestions, customers.map((c) => c?.address))}
                  suggestionHeader="Previous addresses"
                  onChange={(e) => {
                    setCheckoutError('');
                    setCustomerForm({ ...customerForm, address: e.target.value });
                  }}
                />
              </div>
            )}

            {cart.length > 0 && (cashReceived !== '' || remainingDue === 0) && (
              <div className="summary-row change-row animate-fade">
                <span>{remainingDue > 0 ? 'Amount Paid' : 'Change Given'}</span>
                <span className="change-val">৳ {remainingDue > 0 ? cashAmount.toFixed(2) : changeGiven.toFixed(2)}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-checkout"
            disabled={cart.length === 0 || !customerReady || isProcessing}
          >
            {isProcessing ? 'Processing...' : 'Complete Sale & Print Invoice 🖨️'}
          </button>
          {cart.length > 0 && !customerReady && !checkoutError && (
            <div style={{ color: 'var(--text-muted)', fontSize: '12px', marginTop: '6px' }}>
              {customerMode === 'walkin'
                ? (!isWalkinPhoneValid
                  ? 'Optional mobile number must be 11 digits starting with 01.'
                  : 'Walk-in / Quick sale requires Full Cash payment (click "Full Cash" above).')
                : 'Select an existing customer, fill in new customer details, or switch to Walk-in / Quick Sale to generate receipt.'}
            </div>
          )}
          {checkoutError && (
            <div style={{ color: 'var(--danger)', fontSize: '13px', marginTop: '8px', fontWeight: 600 }}>
              {checkoutError}
            </div>
          )}
        </form>
      </div>
    </div>

    {/* Printable receipt rendering portal */}
    {showReceipt && currentTransaction && (
      <ReceiptModal 
        transaction={currentTransaction} 
        onClose={handleCloseReceipt}
        t={t}
      />
    )}

    <ConfirmDialog
      open={isCartDeleteDialogOpen}
      title={t.common.confirmDeleteTitle}
      message={t.common.confirmDelete}
      onConfirm={confirmCartDelete}
      onCancel={cancelCartDelete}
      t={t}
    />

    <ConfirmDialog
      open={showBackConfirm}
      title={t.pos.backTitle || 'Clear Cart?'}
      message={t.pos.backMessage || 'You have unsaved items in your cart. Do you want to clear the cart and start over, or continue your current sale?'}
      onConfirm={confirmBackAndLeave}
      onCancel={cancelBack}
      t={t}
      confirmLabel={t.pos.clearCart || 'Clear Cart'}
      cancelLabel={t.pos.continueSale || 'Continue Sale'}
    />
    </div>
  );
}
