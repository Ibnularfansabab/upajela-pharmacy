import React, { useMemo, useState } from 'react';
import './CompanyPanel.css';
import { rebuildCompanyTransactionTimeline } from '../utils/companyHistory';
import {
  getExpiredBatchesForCompany,
  getMedicineExpirySummary,
  getMedicineTotalStock,
} from '../utils/inventoryBatchUtils';
import { ANIMAL_TYPES, VET_CATEGORIES } from '../utils/vetOptions';
import { BD_PHONE_REGEX, isValidOptionalBdPhone, sanitizeBdPhoneInput } from '../utils/phoneUtils';
import ConfirmDialog from './ConfirmDialog';
import SearchableSelect from './SearchableSelect';
import AutocompleteField from './AutocompleteField';
import { collectUniqueSuggestions } from '../utils/suggestionUtils';

const genId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const todayStr = () => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString();
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

export default function CompanyPanel({
  companies,
  medicines = [],
  addressSuggestions = [],
  onAddCompany,
  onUpdateCompany,
  onDeleteCompany,
  onAddCompanyPurchase,
  onRecordCompanyPayment,
  onEditCompanyTransaction,
  onReturnExpiredToCompany,
  onAddMedicineWithCompanyCredit,
  onApplyCreditToDue,
  onBack,
  t,
}) {
  // Search, Filter & Selected Company Detail state
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [selectedCompanyId, setSelectedCompanyId] = useState(null);

  // Add Company Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    contact: '',
    address: '',
    products: [{ name: '', quantity: '' }],
    totalPurchaseAmount: '',
    amountPaid: '0',
    purchaseDate: todayStr(),
    dueDate: '',
  });
  const [feedback, setFeedback] = useState('');

  // Edit Company inline state
  const [editingCompanyId, setEditingCompanyId] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', contact: '', address: '' });

  // Add Purchase inline state
  const [activePurchaseId, setActivePurchaseId] = useState(null);
  const [purchaseForm, setPurchaseForm] = useState({
    products: [{ name: '', quantity: '' }],
    totalPurchaseAmount: '',
    amountPaid: '0',
    purchaseDate: todayStr(),
    dueDate: '',
  });

  // Receive Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentCompanyId, setPaymentCompanyId] = useState('');
  const [paymentValue, setPaymentValue] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentError, setPaymentError] = useState('');

  // Edit transaction state
  const [editingTx, setEditingTx] = useState(null);
  const [txEditForm, setTxEditForm] = useState({
    products: [{ name: '', quantity: '' }],
    totalPurchaseAmount: '',
    amountPaid: '0',
    purchaseDate: todayStr(),
  });

  // Delete confirmation state
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  // Expiry Return & Credit / Add to Inventory state
  const [isExpiryReturnOpen, setIsExpiryReturnOpen] = useState(false);
  const [returnQuantities, setReturnQuantities] = useState({});
  const [expiryReturnError, setExpiryReturnError] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);
  const [recentExpiryReturnPrompt, setRecentExpiryReturnPrompt] = useState(null);

  const [isReplacementOpen, setIsReplacementOpen] = useState(false);
  const [replacementForm, setReplacementForm] = useState({
    name: '',
    genericName: '',
    category: 'Tablet',
    animalType: 'Other',
    price: '',
    cost: '',
    stock: '',
    expiryDate: '',
    description: '',
    cashPaid: '0',
  });
  const [replacementError, setReplacementError] = useState('');
  const [isSubmittingReplacement, setIsSubmittingReplacement] = useState(false);

  const selectedCompany = useMemo(
    () => companies.find((c) => c.id === selectedCompanyId) || null,
    [companies, selectedCompanyId]
  );

  const selectedCompanyExpiredBatches = useMemo(
    () => (selectedCompany ? getExpiredBatchesForCompany(medicines, selectedCompany.name) : []),
    [medicines, selectedCompany]
  );

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === 'contact' ? sanitizeBdPhoneInput(value) : value,
    }));
  };

  const updateProductRow = (index, field, value) => {
    setFormData((prev) => ({
      ...prev,
      products: prev.products.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
  };

  const addProductRow = () => {
    setFormData((prev) => ({ ...prev, products: [...prev.products, { name: '', quantity: '' }] }));
  };

  const removeProductRow = (index) => {
    setFormData((prev) => ({ ...prev, products: prev.products.filter((_, i) => i !== index) }));
  };

  const openAddModal = () => {
    setFormData({
      name: '',
      contact: '',
      address: '',
      products: [{ name: '', quantity: '' }],
      totalPurchaseAmount: '',
      amountPaid: '0',
      purchaseDate: todayStr(),
      dueDate: '',
    });
    setFeedback('');
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
  };

  const handleDeleteClick = (id) => {
    setDeleteTargetId(id);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (deleteTargetId != null) {
      onDeleteCompany(deleteTargetId);
      if (selectedCompanyId === deleteTargetId) {
        setSelectedCompanyId(null);
      }
    }
    setDeleteTargetId(null);
    setIsDeleteDialogOpen(false);
  };

  const cancelDelete = () => {
    setDeleteTargetId(null);
    setIsDeleteDialogOpen(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setFeedback('');

    const products = formData.products
      .filter((p) => p.name.trim() && Number(p.quantity) > 0)
      .map((p) => ({ name: p.name.trim(), quantity: Number(p.quantity) }));

    const cleanName = formData.name.trim();
    const cleanContact = formData.contact.trim();
    const cleanAddress = formData.address.trim();

    if (!cleanName || products.length === 0) {
      setFeedback(t.company.feedbackInvalid);
      return;
    }

    if (!cleanAddress) {
      setFeedback('Address is required.');
      return;
    }

    if (!isValidOptionalBdPhone(cleanContact)) {
      setFeedback('Mobile number must be 11 digits long and start with 01 (e.g. 01712345678).');
      return;
    }

    const total = Number(formData.totalPurchaseAmount || 0);
    const paid = Number(formData.amountPaid || 0);

    if (paid > total) {
      setFeedback(t.company.feedbackAmount);
      return;
    }

    const purchaseDate = formData.purchaseDate || todayStr();
    const purchaseTime = new Date().toTimeString().slice(0, 8);
    const purchaseTx = {
      id: genId('ctx'),
      type: 'purchase',
      createdAt: new Date(`${purchaseDate.slice(0, 10)}T${purchaseTime}`).toISOString(),
      date: purchaseDate,
      products,
      totalAmount: total,
      amountPaid: paid,
      dueAmount: Number((total - paid).toFixed(2)),
      dueDate: formData.dueDate || null,
      paymentDate: paid >= total ? purchaseDate : null,
    };

    const newCompany = {
      id: `COMP-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`,
      name: cleanName,
      contact: cleanContact,
      address: cleanAddress,
      totalPurchaseAmount: total,
      amountPaid: paid,
      dueAmount: Number((total - paid).toFixed(2)),
      transactionHistory: [purchaseTx],
    };

    onAddCompany(newCompany);
    setFeedback(t.company.feedbackSaved);
    closeModal();
  };

  const startEdit = (company) => {
    setActivePurchaseId(null);
    setEditingCompanyId(company.id);
    setEditForm({
      name: company.name,
      contact: company.contact || '',
      address: company.address || '',
    });
  };

  const closeEdit = () => setEditingCompanyId(null);

  const saveEdit = () => {
    const existingCompany = companies.find((c) => c.id === editingCompanyId);
    if (!existingCompany) return;
    const cleanName = editForm.name.trim();
    const cleanContact = editForm.contact.trim();
    const cleanAddress = editForm.address.trim();

    if (!cleanName) {
      setFeedback('Company name is required.');
      return;
    }
    if (!cleanAddress) {
      setFeedback('Address is required.');
      return;
    }
    if (!isValidOptionalBdPhone(cleanContact)) {
      setFeedback('Mobile number must be 11 digits long and start with 01 (e.g. 01712345678).');
      return;
    }
    const duplicate = companies.some(
      (c) => c.id !== existingCompany.id && String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setFeedback('A company with this name already exists.');
      return;
    }
    onUpdateCompany(
      {
        ...existingCompany,
        name: cleanName,
        contact: cleanContact,
        address: cleanAddress,
      },
      existingCompany.name
    );
    setFeedback(t.company.feedbackUpdated);
    closeEdit();
  };

  const handlePurchaseChange = (e) => {
    const { name, value } = e.target;
    setPurchaseForm((prev) => ({ ...prev, [name]: value }));
  };

  const updatePurchaseProductRow = (index, field, value) => {
    setPurchaseForm((prev) => ({
      ...prev,
      products: prev.products.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
  };

  const addPurchaseProductRow = () => {
    setPurchaseForm((prev) => ({ ...prev, products: [...prev.products, { name: '', quantity: '' }] }));
  };

  const removePurchaseProductRow = (index) => {
    setPurchaseForm((prev) => ({ ...prev, products: prev.products.filter((_, i) => i !== index) }));
  };

  const submitPurchase = (companyId) => {
    const products = purchaseForm.products
      .filter((p) => p.name.trim() && Number(p.quantity) > 0)
      .map((p) => ({ name: p.name.trim(), quantity: Number(p.quantity) }));
    if (products.length === 0) {
      setFeedback(t.company.feedbackInvalid);
      return;
    }

    const total = Number(purchaseForm.totalPurchaseAmount);
    const paid = purchaseForm.amountPaid === '' ? 0 : Number(purchaseForm.amountPaid);
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(paid) || paid < 0) {
      setFeedback('Total purchase amount must be > 0 and amount paid cannot be negative.');
      return;
    }
    if (paid > total) {
      setFeedback(t.company.feedbackAmount);
      return;
    }

    onAddCompanyPurchase(companyId, {
      products,
      totalAmount: total,
      amountPaid: paid,
      purchaseDate: purchaseForm.purchaseDate || todayStr(),
      dueDate: purchaseForm.dueDate || null,
    });

    setActivePurchaseId(null);
    setPurchaseForm({
      products: [{ name: '', quantity: '' }],
      totalPurchaseAmount: '',
      amountPaid: '0',
      purchaseDate: todayStr(),
      dueDate: '',
    });
    setFeedback(t.company.feedbackPurchase);
  };

  const openPayment = (company = null) => {
    const defaultId = company?.id || companies.find((c) => Number(c.dueAmount || 0) > 0)?.id || companies[0]?.id || '';
    setPaymentCompanyId(defaultId);
    setPaymentValue('');
    setPaymentDate(todayStr());
    setPaymentMethod('Cash');
    setPaymentNote('');
    setPaymentError('');
    setIsPaymentModalOpen(true);
  };

  const closePayment = () => {
    setIsPaymentModalOpen(false);
    setPaymentCompanyId('');
    setPaymentValue('');
    setPaymentDate('');
    setPaymentMethod('Cash');
    setPaymentNote('');
    setPaymentError('');
  };

  const selectedPaymentCompany = companies.find((entry) => entry.id === paymentCompanyId) || null;
  const selectedPaymentDue = Number(selectedPaymentCompany?.dueAmount || 0);

  const submitPayment = () => {
    if (!paymentCompanyId) {
      setPaymentError('Please select a company.');
      return;
    }
    const amount = Number(paymentValue);
    if (!Number.isFinite(amount) || !amount || amount <= 0) {
      setPaymentError('Please enter a valid payment amount greater than 0.');
      return;
    }

    const company = companies.find((entry) => entry.id === paymentCompanyId);
    const currentDue = Number(company?.dueAmount || 0);

    if (amount > currentDue) {
      const message = `${t.company.paymentExceedsDue} ${t.company.paymentExceedsDueDetail.replace('{currentDue}', `৳ ${currentDue.toFixed(2)}`).replace('{enteredAmount}', `৳ ${amount.toFixed(2)}`)}`;
      setPaymentError(message);
      return;
    }

    setPaymentError('');
    onRecordCompanyPayment(paymentCompanyId, amount, paymentDate || todayStr(), {
      paymentMethod,
      note: paymentNote.trim(),
    });
    setFeedback(t.company.feedbackPayment);
    closePayment();
  };

  const updateTxProductRow = (index, field, value) => {
    setTxEditForm((prev) => ({
      ...prev,
      products: prev.products.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    }));
  };

  const addTxProductRow = () => {
    setTxEditForm((prev) => ({ ...prev, products: [...prev.products, { name: '', quantity: '' }] }));
  };

  const removeTxProductRow = (index) => {
    setTxEditForm((prev) => ({ ...prev, products: prev.products.filter((_, i) => i !== index) }));
  };

  const startEditTx = (company, tx) => {
    setEditingTx({ companyId: company.id, txId: tx.id });
    setTxEditForm({
      products: Array.isArray(tx.products) && tx.products.length
        ? tx.products.map((p) => ({ name: p.name, quantity: String(p.quantity) }))
        : [{ name: '', quantity: '' }],
      totalPurchaseAmount: String(tx.totalAmount ?? ''),
      amountPaid: String(tx.amountPaid ?? '0'),
      purchaseDate: (tx.date || '').slice(0, 10),
    });
  };

  const submitEditTx = () => {
    const company = companies.find((c) => c.id === editingTx.companyId);
    if (!company) return;
    const tx = company.transactionHistory.find((x) => x.id === editingTx.txId);
    if (!tx) return;

    const products = txEditForm.products
      .filter((p) => p.name.trim() && Number(p.quantity) > 0)
      .map((p) => ({ name: p.name.trim(), quantity: Number(p.quantity) }));
    if (products.length === 0) {
      setFeedback(t.company.feedbackInvalid);
      return;
    }

    const total = Number(txEditForm.totalPurchaseAmount);
    const paid = txEditForm.amountPaid === '' ? 0 : Number(txEditForm.amountPaid);
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(paid) || paid < 0) {
      setFeedback('Total purchase amount must be > 0 and amount paid cannot be negative.');
      return;
    }
    if (paid > total) {
      setFeedback(t.company.feedbackAmount);
      return;
    }

    onEditCompanyTransaction(editingTx.companyId, editingTx.txId, {
      products,
      totalAmount: total,
      amountPaid: paid,
      purchaseDate: txEditForm.purchaseDate || (tx.date ? tx.date.slice(0, 10) : todayStr()),
    });

    setEditingTx(null);
    setFeedback(t.company.feedbackUpdated);
  };

  const getAggregatedProducts = (company) => {
    const map = new Map();
    (company.transactionHistory || []).forEach((tx) => {
      if (tx.type === 'purchase' && Array.isArray(tx.products)) {
        tx.products.forEach((p) => {
          const qty = Number(p.quantity || 0);
          map.set(p.name, (map.get(p.name) || 0) + qty);
        });
      }
    });
    return Array.from(map.entries()).map(([name, quantity]) => ({ name, quantity }));
  };

  const getCompanyMedicines = (companyName) => {
    const clean = String(companyName || '').trim().toLowerCase();
    if (!clean) return [];
    return medicines.filter((m) => String(m?.companyName || '').trim().toLowerCase() === clean);
  };

  const getPaymentStatus = (company) => {
    if (Number(company.dueAmount || 0) > 0) return 'due';
    return 'paid';
  };

  const getTransactionSnapshot = (company) => {
    return rebuildCompanyTransactionTimeline(company.transactionHistory || []);
  };

  const totalPayable = useMemo(() => {
    return companies.reduce((sum, company) => sum + Number(company.dueAmount || 0), 0);
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return companies.filter((company) => {
      const matchesSearch = `${company.name || ''} ${company.contact || ''} ${company.address || ''}`.toLowerCase().includes(query);
      const dueAmount = Number(company.dueAmount || 0);
      let matchesStatus = true;
      if (statusFilter === 'Payable') matchesStatus = dueAmount > 0;
      else if (statusFilter === 'Paid') matchesStatus = dueAmount <= 0;
      return matchesSearch && matchesStatus;
    });
  }, [companies, searchTerm, statusFilter]);

  const sortedCompanies = useMemo(() => {
    return [...filteredCompanies].sort((a, b) => {
      const aDue = Number(a.dueAmount || 0);
      const bDue = Number(b.dueAmount || 0);
      if ((aDue > 0 ? 1 : 0) !== (bDue > 0 ? 1 : 0)) return bDue > 0 ? 1 : -1;
      return bDue - aDue;
    });
  }, [filteredCompanies]);

  const getStatusBadge = (status) => {
    return status === 'due'
      ? <span className="badge badge-danger">{t.company.statusDue}</span>
      : <span className="badge badge-success">{t.company.statusPaid}</span>;
  };

  const resetReplacementForm = () => {
    setReplacementForm({
      name: '',
      genericName: '',
      category: 'Tablet',
      animalType: 'Other',
      price: '',
      cost: '',
      stock: '',
      expiryDate: '',
      description: '',
      cashPaid: '0',
    });
    setReplacementError('');
  };

  const openCompanyDetails = (companyId) => {
    setSelectedCompanyId(companyId);
    setActivePurchaseId(null);
    setEditingCompanyId(null);
    setEditingTx(null);
    setIsExpiryReturnOpen(false);
    setIsReplacementOpen(false);
    setRecentExpiryReturnPrompt(null);
    setExpiryReturnError('');
    setReplacementError('');
    setFeedback('');
  };

  const openExpiryReturnPanel = (company) => {
    const expiredBatches = getExpiredBatchesForCompany(medicines, company?.name);
    const initialQty = {};
    expiredBatches.forEach((b) => {
      initialQty[b.key] = '';
    });
    setReturnQuantities(initialQty);
    setExpiryReturnError('');
    setActivePurchaseId(null);
    setEditingCompanyId(null);
    setIsReplacementOpen(false);
    setRecentExpiryReturnPrompt(null);
    setIsExpiryReturnOpen(true);
  };

  const openReplacementPanel = () => {
    resetReplacementForm();
    setActivePurchaseId(null);
    setEditingCompanyId(null);
    setIsExpiryReturnOpen(false);
    setIsReplacementOpen(true);
  };

  const handleSubmitExpiryReturn = async (e) => {
    e.preventDefault();
    if (!selectedCompany || isSubmittingReturn) return;
    setExpiryReturnError('');

    const items = selectedCompanyExpiredBatches
      .map((batch) => {
        const raw = Number(returnQuantities[batch.key] || 0);
        const qty = Math.max(0, Math.floor(raw));
        return { batch, qty };
      })
      .filter(({ qty }) => qty > 0);

    if (items.length === 0) {
      setExpiryReturnError('Please enter how many expired units you want to return (at least 1).');
      return;
    }

    const exceeding = items.find(({ batch, qty }) => qty > batch.availableQty);
    if (exceeding) {
      setExpiryReturnError(
        `Return quantity (${exceeding.qty}) exceeds available expired stock (${exceeding.batch.availableQty}) for ${exceeding.batch.medicineName} (${exceeding.batch.batchLabel}).`
      );
      return;
    }

    setIsSubmittingReturn(true);
    try {
      const result = await onReturnExpiredToCompany?.({
        companyId: selectedCompany.id,
        items: items.map(({ batch, qty }) => ({
          medicineId: batch.medicineId,
          batchNumber: batch.batchNumber,
          quantity: qty,
        })),
      });
      const returnedQty = items.reduce((sum, item) => sum + item.qty, 0);
      const returnedSummary = items.map(({ batch, qty }) => `${batch.medicineName} (${qty})`).join(', ');
      setIsExpiryReturnOpen(false);
      setReturnQuantities({});
      setFeedback(
        `Returned ${returnedQty} expired unit(s) worth ৳${Number(result?.totalReturnCost || 0).toFixed(2)}.`
      );
      setRecentExpiryReturnPrompt({
        totalReturnCost: Number(result?.totalReturnCost || 0),
        returnCredit: Number(result?.returnCredit || 0),
        returnedQty,
        returnedSummary,
      });
    } catch (err) {
      setExpiryReturnError(err?.message || 'Failed to process expired medicine return.');
    } finally {
      setIsSubmittingReturn(false);
    }
  };

  const handleConfirmAddCredit = () => {
    if (!selectedCompany || !recentExpiryReturnPrompt) return;
    setFeedback(
      `Added ৳${recentExpiryReturnPrompt.totalReturnCost.toFixed(2)} credit to ${selectedCompany.name}. Available Return Credit: ৳${Number(selectedCompany.returnCredit || recentExpiryReturnPrompt.returnCredit || 0).toFixed(2)}.`
    );
    setRecentExpiryReturnPrompt(null);
  };

  const handleApplyCreditToDueAction = async () => {
    if (!selectedCompany) return;
    try {
      const res = await onApplyCreditToDue?.({ companyId: selectedCompany.id });
      setRecentExpiryReturnPrompt(null);
      if (res?.appliedAmount) {
        setFeedback(`Applied ৳${Number(res.appliedAmount).toFixed(2)} credit to ${selectedCompany.name}'s payable due.`);
      }
    } catch (err) {
      setFeedback(err?.message || 'Failed to apply credit to due.');
    }
  };

  const handleSubmitReplacement = async (e) => {
    e.preventDefault();
    if (!selectedCompany || isSubmittingReplacement) return;
    setReplacementError('');

    if (!replacementForm.name.trim()) {
      setReplacementError('Medicine name is required.');
      return;
    }
    const qty = parseInt(replacementForm.stock, 10);
    const price = parseFloat(replacementForm.price);
    const cost = parseFloat(replacementForm.cost);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0 || !Number.isFinite(cost) || cost < 0) {
      setReplacementError('Please enter valid quantity (> 0), retail price, and purchase cost.');
      return;
    }

    setIsSubmittingReplacement(true);
    try {
      const res = await onAddMedicineWithCompanyCredit?.({
        companyId: selectedCompany.id,
        medicineInput: replacementForm,
      });
      setIsReplacementOpen(false);
      setRecentExpiryReturnPrompt(null);
      resetReplacementForm();
      setFeedback(
        `Added ${replacementForm.name.trim()} (${qty} units) to inventory. Return credit applied: ৳${Number(res?.creditUsed || 0).toFixed(2)}${Number(res?.dueAmount || 0) > 0 ? ` · Excess added to due: ৳${Number(res.dueAmount).toFixed(2)}` : ''}.`
      );
    } catch (err) {
      setReplacementError(err?.message || 'Failed to add product to inventory.');
    } finally {
      setIsSubmittingReplacement(false);
    }
  };

  return (
    <div>
      <div className="page-container fade-in">
        {selectedCompany ? (
          (() => {
            const status = getPaymentStatus(selectedCompany);
            const suppliedProducts = getAggregatedProducts(selectedCompany);
            const inventoryMeds = getCompanyMedicines(selectedCompany.name);
            const chronological = getTransactionSnapshot(selectedCompany);

            return (
              <>
                <div className="company-detail-header">
                  <div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setSelectedCompanyId(null);
                          setActivePurchaseId(null);
                          setEditingCompanyId(null);
                          setEditingTx(null);
                          setFeedback('');
                        }}
                      >
                        ← Back to Company List
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={onBack}
                      >
                        {t.common?.back || '← Back'}
                      </button>
                    </div>
                    <div className="company-list-title-row">
                      <h2 style={{ margin: 0 }}>{selectedCompany.name}</h2>
                      <code className="item-id">{selectedCompany.id}</code>
                      {getStatusBadge(status)}
                    </div>
                    <p className="subtitle" style={{ marginTop: '4px' }}>
                      📞 {selectedCompany.contact || 'No phone'} &bull; 📍 {selectedCompany.address || 'No address'}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => openPayment(selectedCompany)}
                      disabled={Number(selectedCompany.dueAmount || 0) <= 0}
                    >
                      💳 {t.company.receivePayment}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => (
                        isExpiryReturnOpen ? setIsExpiryReturnOpen(false) : openExpiryReturnPanel(selectedCompany)
                      )}
                      disabled={selectedCompanyExpiredBatches.length === 0}
                      title={selectedCompanyExpiredBatches.length === 0 ? 'No expired stock for this company' : 'Return expired medicines to this company'}
                    >
                      ↩️ Return Expired ({selectedCompanyExpiredBatches.length})
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => (
                        isReplacementOpen ? setIsReplacementOpen(false) : openReplacementPanel()
                      )}
                    >
                      💊 Add to Inventory (Credit: ৳{Number(selectedCompany.returnCredit || 0).toFixed(2)})
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditingCompanyId(null);
                        setIsExpiryReturnOpen(false);
                        setIsReplacementOpen(false);
                        setActivePurchaseId(activePurchaseId === selectedCompany.id ? null : selectedCompany.id);
                      }}
                    >
                      ➕ {t.company.addPurchase}
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => startEdit(selectedCompany)}
                    >
                      ✏️ {t.company.edit}
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDeleteClick(selectedCompany.id)}
                    >
                      🗑️ {t.company.delete}
                    </button>
                  </div>
                </div>

                {feedback && !isModalOpen && (
                  <p className="company-feedback" style={{ marginBottom: '12px' }}>{feedback}</p>
                )}

                <div className="company-detail-kpis">
                  <div className="glass-card company-detail-kpi">
                    <span>{t.company.tableTotal}</span>
                    <strong>৳ {Number(selectedCompany.totalPurchaseAmount || 0).toFixed(2)}</strong>
                  </div>
                  <div className="glass-card company-detail-kpi">
                    <span>{t.company.tablePaid}</span>
                    <strong style={{ color: 'var(--success)' }}>৳ {Number(selectedCompany.amountPaid || 0).toFixed(2)}</strong>
                  </div>
                  <div className="glass-card company-detail-kpi">
                    <span>{t.company.tableDue}</span>
                    <strong className={Number(selectedCompany.dueAmount || 0) > 0 ? 'text-danger' : ''}>
                      ৳ {Number(selectedCompany.dueAmount || 0).toFixed(2)}
                    </strong>
                  </div>
                  <div className="glass-card company-detail-kpi">
                    <span>Expired Return Credit</span>
                    <strong style={{ color: Number(selectedCompany.returnCredit || 0) > 0 ? 'var(--success)' : 'var(--text-primary)' }}>
                      ৳ {Number(selectedCompany.returnCredit || 0).toFixed(2)}
                    </strong>
                  </div>
                </div>

                {recentExpiryReturnPrompt && !isReplacementOpen && (
                  <div className="glass-card company-request-prompt-card">
                    <h4 style={{ margin: '0 0 6px 0' }}>
                      ✅ Returned {recentExpiryReturnPrompt.returnedQty} Expired Unit(s) — Credit: ৳{recentExpiryReturnPrompt.totalReturnCost.toFixed(2)}
                    </h4>
                    <p className="subtitle" style={{ margin: '0 0 12px 0' }}>
                      Choose what to do with the <strong>৳{recentExpiryReturnPrompt.totalReturnCost.toFixed(2)}</strong> credit received from <strong>{selectedCompany.name}</strong>:
                    </p>
                    <div className="company-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={openReplacementPanel}
                      >
                        💊 Add to Inventory
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleConfirmAddCredit}
                      >
                        💰 Add Credit (৳{recentExpiryReturnPrompt.totalReturnCost.toFixed(2)})
                      </button>
                    </div>
                  </div>
                )}

                {Number(selectedCompany.returnCredit || 0) > 0 && !recentExpiryReturnPrompt && !isReplacementOpen && (
                  <div className="company-credit-banner">
                    <div>
                      <strong>💰 Company Credit Available: ৳ {Number(selectedCompany.returnCredit || 0).toFixed(2)}</strong>
                      <div className="company-list-sub">
                        Add any product of {selectedCompany.name} to inventory using this credit{Number(selectedCompany.dueAmount || 0) > 0 ? ' or apply credit toward company due.' : '.'}
                      </div>
                    </div>
                    <div className="company-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={openReplacementPanel}>
                        💊 Add to Inventory
                      </button>
                      {Number(selectedCompany.dueAmount || 0) > 0 && (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleApplyCreditToDueAction}>
                          💳 Apply Credit to Due
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {isExpiryReturnOpen && (
                  <div className="glass-card company-detail-section">
                    <h4>↩️ Return Expired Products to {selectedCompany.name}</h4>
                    <p className="subtitle" style={{ marginTop: 0, marginBottom: '12px' }}>
                      How many units of each expired product do you want to return? Enter the quantity below, then choose <strong>Add to Inventory</strong> or <strong>Add Credit</strong>.
                    </p>
                    {selectedCompanyExpiredBatches.length === 0 ? (
                      <p className="subtitle" style={{ margin: 0 }}>No expired medicine batches found for {selectedCompany.name}.</p>
                    ) : (
                      <form onSubmit={handleSubmitExpiryReturn}>
                        {selectedCompanyExpiredBatches.map((b) => {
                          const qty = Math.max(0, Math.floor(Number(returnQuantities[b.key] || 0)));
                          const lineCredit = Number((qty * Number(b.unitCost || 0)).toFixed(2));
                          return (
                            <div key={b.key} className="company-return-row">
                              <div>
                                <strong>{b.medicineName}</strong> <span className="badge badge-danger">{b.batchLabel}</span>
                                <div className="company-list-sub">
                                  Exp: {b.expiryDate} ({b.daysExpired}d ago) &bull; Expired Stock: {b.availableQty}
                                </div>
                              </div>
                              <div>
                                <div className="company-list-sub">Purchase Cost / unit</div>
                                <strong>৳ {Number(b.unitCost || 0).toFixed(2)}</strong>
                              </div>
                              <div>
                                <label className="company-list-sub" htmlFor={`ret-${b.key}`}>How many to return? (Max {b.availableQty})</label>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                  <input
                                    id={`ret-${b.key}`}
                                    type="number"
                                    min="0"
                                    max={b.availableQty}
                                    placeholder={`0 - ${b.availableQty}`}
                                    className="form-control"
                                    value={returnQuantities[b.key] ?? ''}
                                    onChange={(e) => {
                                      setExpiryReturnError('');
                                      setReturnQuantities((prev) => ({ ...prev, [b.key]: e.target.value }));
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => {
                                      setExpiryReturnError('');
                                      setReturnQuantities((prev) => ({ ...prev, [b.key]: String(b.availableQty) }));
                                    }}
                                  >
                                    All ({b.availableQty})
                                  </button>
                                </div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div className="company-list-sub">Purchase Cost Credit</div>
                                <strong style={{ color: 'var(--success)' }}>৳ {lineCredit.toFixed(2)}</strong>
                              </div>
                            </div>
                          );
                        })}

                        {expiryReturnError && <div className="payment-error" style={{ marginBottom: '12px' }}>{expiryReturnError}</div>}

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '12px' }}>
                          <div>
                            <strong>
                              Total Return Credit: ৳{' '}
                              {selectedCompanyExpiredBatches
                                .reduce((sum, b) => sum + Math.max(0, Math.floor(Number(returnQuantities[b.key] || 0))) * Number(b.unitCost || 0), 0)
                                .toFixed(2)}
                            </strong>
                          </div>
                          <div className="company-actions">
                            <button type="submit" className="btn btn-primary btn-sm" disabled={isSubmittingReturn}>
                              {isSubmittingReturn ? 'Processing...' : 'Confirm Return to Company'}
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsExpiryReturnOpen(false)}>
                              {t.company.paymentCancel}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {isReplacementOpen && (() => {
                  const qtyNum = Math.max(0, parseInt(replacementForm.stock, 10) || 0);
                  const costNum = Math.max(0, parseFloat(replacementForm.cost) || 0);
                  const totalCostPreview = Number((qtyNum * costNum).toFixed(2));
                  const availCredit = Number(selectedCompany.returnCredit || 0);
                  const creditAppliedPreview = Number(Math.min(availCredit, totalCostPreview).toFixed(2));
                  const extraCashPreview = Math.min(
                    Math.max(0, totalCostPreview - creditAppliedPreview),
                    Math.max(0, parseFloat(replacementForm.cashPaid) || 0)
                  );
                  const dueAddedPreview = Number(Math.max(0, totalCostPreview - creditAppliedPreview - extraCashPreview).toFixed(2));
                  const remainingCreditPreview = Number(Math.max(0, availCredit - creditAppliedPreview).toFixed(2));

                  return (
                    <div className="glass-card company-detail-section">
                      <h4>💊 Add New Product of {selectedCompany.name} (Using Return Credit: ৳ {availCredit.toFixed(2)})</h4>
                      <p className="subtitle" style={{ marginTop: 0, marginBottom: '12px' }}>
                        Add any new product (or a new expiry batch of an existing product) from {selectedCompany.name} into inventory.
                      </p>
                      <form onSubmit={handleSubmitReplacement} className="inline-form-box" style={{ padding: 0 }}>
                        <div className="modal-form-grid">
                          <div className="form-group">
                            <label className="form-label" htmlFor="repMedName">Medicine Name *</label>
                            <input
                              id="repMedName"
                              type="text"
                              required
                              list={`company-meds-${selectedCompany.id}`}
                              className="form-control"
                              placeholder="Enter product name"
                              value={replacementForm.name}
                              onChange={(e) => {
                                setReplacementError('');
                                const nextName = e.target.value;
                                const match = inventoryMeds.find(
                                  (m) => String(m.name || '').trim().toLowerCase() === nextName.trim().toLowerCase()
                                );
                                setReplacementForm((prev) => ({
                                  ...prev,
                                  name: nextName,
                                  genericName: match ? (match.genericName || prev.genericName) : prev.genericName,
                                  category: match ? (match.category || prev.category) : prev.category,
                                  animalType: match ? (match.animalType || prev.animalType) : prev.animalType,
                                  price: match && !prev.price ? String(match.price || '') : prev.price,
                                  cost: match && !prev.cost ? String(match.cost || '') : prev.cost,
                                }));
                              }}
                            />
                            <datalist id={`company-meds-${selectedCompany.id}`}>
                              {inventoryMeds.map((m) => (
                                <option key={m.id} value={m.name} />
                              ))}
                            </datalist>
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repGeneric">Generic Name (Optional)</label>
                            <AutocompleteField
                              id="repGeneric"
                              className="form-control"
                              placeholder="Optional chemical formula"
                              value={replacementForm.genericName}
                              suggestions={collectUniqueSuggestions(medicines.map((m) => m?.genericName))}
                              suggestionHeader="Previous generic names"
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, genericName: e.target.value }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repCategory">Category</label>
                            <SearchableSelect
                              id="repCategory"
                              value={replacementForm.category}
                              options={VET_CATEGORIES}
                              placeholder="Select Category"
                              searchPlaceholder="Search category..."
                              onChange={(val) => setReplacementForm((prev) => ({ ...prev, category: val }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repAnimalType">Animal Type</label>
                            <select
                              id="repAnimalType"
                              className="form-control"
                              value={replacementForm.animalType}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, animalType: e.target.value }))}
                            >
                              {ANIMAL_TYPES.map((a) => <option key={a} value={a}>{a}</option>)}
                            </select>
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repPrice">Retail Selling Price (৳) *</label>
                            <input
                              id="repPrice"
                              type="number"
                              min="0"
                              step="any"
                              required
                              className="form-control"
                              placeholder="0.00"
                              value={replacementForm.price}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, price: e.target.value }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repCost">Purchase Cost Price (৳) *</label>
                            <input
                              id="repCost"
                              type="number"
                              min="0"
                              step="any"
                              required
                              className="form-control"
                              placeholder="0.00"
                              value={replacementForm.cost}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, cost: e.target.value }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repStock">Stock Quantity *</label>
                            <input
                              id="repStock"
                              type="number"
                              min="1"
                              required
                              className="form-control"
                              placeholder="0"
                              value={replacementForm.stock}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, stock: e.target.value }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repExpiry">Expiry Date</label>
                            <input
                              id="repExpiry"
                              type="date"
                              className="form-control"
                              value={replacementForm.expiryDate}
                              onChange={(e) => {
                                setReplacementError('');
                                setReplacementForm((prev) => ({ ...prev, expiryDate: e.target.value }));
                              }}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repCashPaid">Extra Cash Paid (If Cost Exceeds Credit)</label>
                            <input
                              id="repCashPaid"
                              type="number"
                              min="0"
                              step="any"
                              className="form-control"
                              placeholder="0"
                              value={replacementForm.cashPaid}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, cashPaid: e.target.value }))}
                            />
                          </div>

                          <div className="form-group">
                            <label className="form-label" htmlFor="repDesc">Short Description</label>
                            <input
                              id="repDesc"
                              type="text"
                              className="form-control"
                              placeholder="Optional notes"
                              value={replacementForm.description}
                              onChange={(e) => setReplacementForm((prev) => ({ ...prev, description: e.target.value }))}
                            />
                          </div>
                        </div>

                        <div className="company-credit-banner" style={{ marginBottom: 0 }}>
                          <span>New Product Purchase Total: <strong>৳ {totalCostPreview.toFixed(2)}</strong></span>
                          <span>Credit Applied: <strong style={{ color: 'var(--success)' }}>-৳ {creditAppliedPreview.toFixed(2)}</strong></span>
                          <span>Remaining Credit: <strong>৳ {remainingCreditPreview.toFixed(2)}</strong></span>
                          <span>Due Added: <strong className={dueAddedPreview > 0 ? 'text-danger' : ''}>৳ {dueAddedPreview.toFixed(2)}</strong></span>
                        </div>

                        {replacementError && <div className="payment-error">{replacementError}</div>}

                        <div className="company-actions">
                          <button type="submit" className="btn btn-primary btn-sm" disabled={isSubmittingReplacement}>
                            {isSubmittingReplacement
                              ? 'Adding...'
                              : `Add to Inventory (Apply ৳${creditAppliedPreview.toFixed(2)} Credit)`}
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIsReplacementOpen(false)}>
                            {t.company.paymentCancel}
                          </button>
                        </div>
                      </form>
                    </div>
                  );
                })()}

                {activePurchaseId === selectedCompany.id && (
                  <div className="glass-card company-detail-section">
                    <h4>➕ {t.company.addPurchase}</h4>
                    <form
                      className="inline-form-box"
                      style={{ padding: 0 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitPurchase(selectedCompany.id);
                      }}
                    >
                      <div className="product-rows">
                        {purchaseForm.products.map((row, index) => (
                          <div className="product-row" key={index}>
                            <input className="form-control" placeholder={t.company.productNamePlaceholder} value={row.name} onChange={(e) => updatePurchaseProductRow(index, 'name', e.target.value)} />
                            <input className="form-control product-qty" type="number" min="0" step="any" placeholder={t.company.quantityLabel} value={row.quantity} onChange={(e) => updatePurchaseProductRow(index, 'quantity', e.target.value)} />
                            {purchaseForm.products.length > 1 && (
                              <button type="button" className="btn btn-danger btn-sm" onClick={() => removePurchaseProductRow(index)}>{t.company.removeProduct}</button>
                            )}
                          </div>
                        ))}
                      </div>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={addPurchaseProductRow}>+ {t.company.addProduct}</button>
                      <div className="form-row">
                        <input className="form-control" type="number" min="0.01" step="any" required placeholder={t.company.totalAmountLabel} name="totalPurchaseAmount" value={purchaseForm.totalPurchaseAmount} onChange={handlePurchaseChange} />
                        <input className="form-control" type="number" min="0" step="any" placeholder={t.company.amountPaidLabel} name="amountPaid" value={purchaseForm.amountPaid} onChange={handlePurchaseChange} />
                      </div>
                      <div className="form-row">
                        <input className="form-control" type="date" name="purchaseDate" value={purchaseForm.purchaseDate} onChange={handlePurchaseChange} />
                        <input className="form-control" type="date" name="dueDate" value={purchaseForm.dueDate} onChange={handlePurchaseChange} />
                      </div>
                      <div className="company-actions">
                        <button type="submit" className="btn btn-primary btn-sm">{t.company.paymentSave}</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setActivePurchaseId(null)}>{t.company.paymentCancel}</button>
                      </div>
                    </form>
                  </div>
                )}

                {editingCompanyId === selectedCompany.id && (
                  <div className="glass-card company-detail-section">
                    <h4>✏️ {t.company.edit}</h4>
                    <div className="inline-form-box" style={{ padding: 0 }}>
                      <input
                        className="form-control"
                        placeholder={`${t.company.nameLabel} *`}
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      />
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={11}
                        className="form-control"
                        placeholder={`${t.company.contactLabel} (Optional, 11 digits 01...)`}
                        value={editForm.contact}
                        onChange={(e) => setEditForm({ ...editForm, contact: sanitizeBdPhoneInput(e.target.value) })}
                      />
                      {editForm.contact.length > 0 && !BD_PHONE_REGEX.test(editForm.contact) && (
                        <span style={{ fontSize: '11px', color: 'var(--danger)', fontWeight: 600 }}>
                          Mobile number must be 11 digits starting with 01 (e.g. 01712345678).
                        </span>
                      )}
                      <AutocompleteField
                        as="textarea"
                        className="form-control company-textarea"
                        required
                        rows={2}
                        placeholder={`${t.company.addressLabel} *`}
                        value={editForm.address}
                        suggestions={collectUniqueSuggestions(addressSuggestions, companies.map((c) => c?.address))}
                        suggestionHeader="Previous addresses"
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      />
                      <div className="company-actions">
                        <button className="btn btn-primary btn-sm" onClick={saveEdit}>{t.company.paymentSave}</button>
                        <button className="btn btn-secondary btn-sm" onClick={closeEdit}>{t.company.paymentCancel}</button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="glass-card company-detail-section">
                  <h4>💊 Medicines in Inventory ({inventoryMeds.length})</h4>
                  {inventoryMeds.length > 0 ? (
                    <div className="table-wrapper" style={{ marginBottom: 0 }}>
                      <div className="table-container">
                        <table className="custom-table">
                          <thead>
                            <tr>
                              <th>Medicine Name</th>
                              <th>Generic Name</th>
                              <th>Category</th>
                              <th>Animal Type</th>
                              <th>Stock</th>
                              <th>Expiry Date</th>
                              <th>Purchase Cost</th>
                              <th>Retail Price</th>
                            </tr>
                          </thead>
                          <tbody>
                            {inventoryMeds.map((m) => {
                              const expSummary = getMedicineExpirySummary(m);
                              return (
                                <tr key={m.id}>
                                  <td><strong>{m.name}</strong></td>
                                  <td>{m.genericName || '-'}</td>
                                  <td><span className="badge badge-info">{m.category || '-'}</span></td>
                                  <td>{m.animalType || 'Other'}</td>
                                  <td>
                                    {getMedicineTotalStock(m)}
                                    {expSummary.expiredStockCount > 0 && (
                                      <div className="text-danger" style={{ fontSize: '11px', fontWeight: 600 }}>
                                        {expSummary.expiredStockCount} expired
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    {expSummary.earliestAnyExpiry ? (
                                      <div>
                                        <div>{expSummary.earliestAnyExpiry}</div>
                                        {expSummary.hasExpiredStock && (
                                          <span className="badge badge-danger" style={{ fontSize: '10px', marginTop: '2px' }}>EXPIRED</span>
                                        )}
                                        {expSummary.isHighRisk && (
                                          <span className="badge badge-warning" style={{ fontSize: '10px', marginTop: '2px', marginLeft: expSummary.hasExpiredStock ? '4px' : 0 }}>
                                            HIGH RISK
                                          </span>
                                        )}
                                      </div>
                                    ) : '-'}
                                  </td>
                                  <td>৳ {Number(m.cost || 0).toFixed(2)}</td>
                                  <td>৳ {Number(m.price || 0).toFixed(2)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <p className="subtitle" style={{ margin: 0 }}>
                      No medicines currently linked in inventory. Purchased items: {suppliedProducts.length ? suppliedProducts.map((p) => `${p.name} (${p.quantity})`).join(', ') : 'None'}
                    </p>
                  )}
                </div>

                <div className="glass-card company-detail-section">
                  <h4>📜 {t.company.historyTitle} ({chronological.length})</h4>
                  {chronological.length === 0 ? (
                    <p className="subtitle" style={{ margin: 0 }}>No purchases or payments recorded yet for this company.</p>
                  ) : (
                    <div className="history-list" style={{ maxHeight: '420px' }}>
                      {[...chronological].reverse().map((tx) => {
                        const isEditing = editingTx && editingTx.companyId === selectedCompany.id && editingTx.txId === tx.id;
                        if (isEditing) {
                          return (
                            <form
                              key={tx.id}
                              className="history-item history-edit"
                              onSubmit={(e) => {
                                e.preventDefault();
                                submitEditTx();
                              }}
                            >
                              <div className="product-rows">
                                {txEditForm.products.map((row, index) => (
                                  <div className="product-row" key={index}>
                                    <input className="form-control" placeholder={t.company.productNamePlaceholder} value={row.name} onChange={(e) => updateTxProductRow(index, 'name', e.target.value)} />
                                    <input className="form-control product-qty" type="number" min="0" step="any" placeholder={t.company.quantityLabel} value={row.quantity} onChange={(e) => updateTxProductRow(index, 'quantity', e.target.value)} />
                                    {txEditForm.products.length > 1 && (
                                      <button type="button" className="btn btn-danger btn-sm" onClick={() => removeTxProductRow(index)}>{t.company.removeProduct}</button>
                                    )}
                                  </div>
                                ))}
                              </div>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={addTxProductRow}>+ {t.company.addProduct}</button>
                              <div className="form-row">
                                <input className="form-control" type="number" min="0.01" step="any" required placeholder={t.company.totalAmountLabel} value={txEditForm.totalPurchaseAmount} onChange={(e) => setTxEditForm({ ...txEditForm, totalPurchaseAmount: e.target.value })} />
                                <input className="form-control" type="number" min="0" step="any" placeholder={t.company.amountPaidLabel} value={txEditForm.amountPaid} onChange={(e) => setTxEditForm({ ...txEditForm, amountPaid: e.target.value })} />
                              </div>
                              <div className="form-row">
                                <input className="form-control" type="date" value={txEditForm.purchaseDate} onChange={(e) => setTxEditForm({ ...txEditForm, purchaseDate: e.target.value })} />
                              </div>
                              <div className="company-actions">
                                <button type="submit" className="btn btn-primary btn-sm">{t.company.paymentSave}</button>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingTx(null)}>{t.company.paymentCancel}</button>
                              </div>
                            </form>
                          );
                        }
                        return (
                          <div key={tx.id} className={`history-item history-${tx.type}`}>
                            {tx.type === 'expiry_return' ? (
                              <div className="history-main">
                                <span className="history-badge expiry_return">EXPIRY RETURN CREDIT</span>
                                <span className="history-date">{formatDateTime(tx.createdAt || tx.date)}</span>
                                <span className="history-detail">
                                  {Array.isArray(tx.products) ? tx.products.map((p) => `${p.name} (${p.batchLabel || ''}, ${p.quantity} × ৳${Number(p.unitCost || 0).toFixed(2)})`).join(', ') : ''}
                                  {' · '}Credit Added: <strong style={{ color: 'var(--success)' }}>+৳{Number(tx.totalAmount || 0).toFixed(2)}</strong>
                                  {' · '}Return Credit Balance: ৳{Number(tx.remainingReturnCredit ?? 0).toFixed(2)}
                                </span>
                              </div>
                            ) : tx.type === 'credit_adjustment' ? (
                              <div className="history-main">
                                <span className="history-badge payment">CREDIT APPLIED TO DUE</span>
                                <span className="history-date">{formatDateTime(tx.createdAt || tx.date)}</span>
                                <span className="history-detail">
                                  Credit Applied: ৳{Number(tx.amount || 0).toFixed(2)}
                                  {' · '}Previous Due: ৳{Number(tx.previousDue || 0).toFixed(2)}
                                  {' · '}Remaining Due: ৳{Number(tx.remainingDue || 0).toFixed(2)}
                                  {' · '}Return Credit Balance: ৳{Number(tx.remainingReturnCredit ?? 0).toFixed(2)}
                                </span>
                              </div>
                            ) : tx.type === 'purchase' ? (
                              <div className="history-main">
                                <span className="history-badge purchase">{t.company.typePurchase}</span>
                                <span className="history-date">{formatDateTime(tx.createdAt || tx.date)}</span>
                                <span className="history-detail">
                                  {Array.isArray(tx.products) ? tx.products.map((p) => `${p.name} (${p.quantity})`).join(', ') : ''}
                                  {' · '}{t.company.totalPurchase} ৳{Number(tx.totalAmount || 0).toFixed(2)}
                                  {Number(tx.creditUsed || 0) > 0 && ` · Return Credit Used ৳${Number(tx.creditUsed).toFixed(2)}`}
                                  {' · '}{t.company.amountPaid} ৳{Number(tx.amountPaid || 0).toFixed(2)}
                                  {' · '}{t.company.dueAmount} ৳{Number(tx.dueAmount || 0).toFixed(2)}
                                  {' · '}{t.company.totalPayableLabel} ৳{Number(tx.totalOutstandingDue || tx.remainingDue || 0).toFixed(2)}
                                  {tx.dueDate && ` · ${t.company.dueDate} ${formatDate(tx.dueDate)}`}
                                </span>
                                <button className="btn btn-secondary btn-sm history-edit-btn" onClick={() => startEditTx(selectedCompany, tx)}>{t.company.editRecord}</button>
                              </div>
                            ) : (
                              <div className="history-main">
                                <span className="history-badge payment">{t.company.typePayment}</span>
                                <span className="history-date">{formatDateTime(tx.createdAt || tx.date)}</span>
                                <span className="history-detail">
                                  {t.company.paymentAmount} ৳{Number(tx.amount || 0).toFixed(2)}
                                  {tx.paymentMethod ? ` · ${tx.paymentMethod}` : ''}
                                  {' · '}{t.company.previousDue} ৳{Number(tx.previousDue || 0).toFixed(2)}
                                  {' · '}{t.company.remainingDueAfterPayment} ৳{Number(tx.remainingDue || 0).toFixed(2)}
                                  {tx.note ? ` · ${tx.note}` : ''}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            );
          })()
        ) : (
          <>
            {/* Page Header */}
            <div className="inventory-header">
              <div>
                <h2>{t.company.title}</h2>
                <p className="subtitle">Click any company in the list to view supplied medicines, purchases, and payment details.</p>
              </div>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onBack}
                >
                  {t.common?.back || '← Back'}
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => openPayment(null)}
                  disabled={companies.length === 0 || totalPayable <= 0}
                  title={t.company.receivePayment}
                >
                  💳 {t.company.receivePayment}
                </button>
                <button className="btn btn-primary" onClick={openAddModal}>
                  {t.company.addButton}
                </button>
              </div>
            </div>

            {/* Summary + Filters Toolbar */}
            <div className="glass-card toolbar-card">
              <div className="toolbar-grid">
                <div className="form-group no-margin">
                  <label className="form-label">{t.company.searchLabel}</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder={t.company.searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>

                <div className="form-group no-margin">
                  <label className="form-label">{t.company.statusFilterLabel}</label>
                  <select
                    className="form-control"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="All">{t.company.allItems}</option>
                    <option value="Payable">{t.company.dueFilter}</option>
                    <option value="Paid">{t.company.paidFilter}</option>
                  </select>
                </div>

                <div className="form-group no-margin company-balance-box">
                  <label className="form-label">{t.company.totalPayable}</label>
                  <p className="company-balance-value">৳{Number(totalPayable || 0).toFixed(2)}</p>
                </div>
              </div>
            </div>

            {feedback && !isModalOpen && (
              <p className="company-feedback" style={{ marginBottom: '12px' }}>{feedback}</p>
            )}

            {/* Clickable Company List */}
            <div className="company-list-grid">
              {sortedCompanies.map((company) => {
                const status = getPaymentStatus(company);
                const products = getAggregatedProducts(company);
                const invCount = getCompanyMedicines(company.name).length;
                const expiredBatches = getExpiredBatchesForCompany(medicines, company.name);
                const returnCredit = Number(company.returnCredit || 0);

                return (
                  <div
                    key={company.id}
                    className="company-list-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => openCompanyDetails(company.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openCompanyDetails(company.id);
                      }
                    }}
                  >
                    <div className="company-list-main">
                      <div className="company-list-title-row">
                        <strong>{company.name}</strong>
                        <code className="item-id">{company.id}</code>
                        {getStatusBadge(status)}
                        {expiredBatches.length > 0 && (
                          <span className="badge badge-danger">{expiredBatches.length} Expired Batch</span>
                        )}
                        {returnCredit > 0 && (
                          <span className="badge badge-success">Credit: ৳{returnCredit.toFixed(2)}</span>
                        )}
                      </div>
                      <span className="company-list-sub">
                        {company.contact || 'No phone'} &bull; {company.address || 'No address'} &bull; {invCount} medicine{invCount === 1 ? '' : 's'} &bull; {products.length} purchased item{products.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="company-list-metrics">
                      <div className="company-metric-col">
                        <span className="company-metric-label">{t.company.tableTotal}</span>
                        <span className="company-metric-val">৳ {Number(company.totalPurchaseAmount || 0).toFixed(2)}</span>
                      </div>
                      <div className="company-metric-col">
                        <span className="company-metric-label">{t.company.tablePaid}</span>
                        <span className="company-metric-val">৳ {Number(company.amountPaid || 0).toFixed(2)}</span>
                      </div>
                      <div className="company-metric-col">
                        <span className="company-metric-label">{t.company.tableDue}</span>
                        <span className={`company-metric-val ${Number(company.dueAmount || 0) > 0 ? 'text-danger' : ''}`}>
                          ৳ {Number(company.dueAmount || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="company-list-cta">
                        {expiredBatches.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openCompanyDetails(company.id);
                              openExpiryReturnPanel(company);
                            }}
                          >
                            ↩️ Return Expired
                          </button>
                        )}
                        {Number(company.dueAmount || 0) > 0 && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPayment(company);
                            }}
                          >
                            💰 Pay
                          </button>
                        )}
                        <span className="btn btn-secondary btn-sm">Details →</span>
                      </div>
                    </div>
                  </div>
                );
              })}

              {sortedCompanies.length === 0 && (
                <div className="glass-card" style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  {t.company.empty}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Add Company Modal */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="glass-card modal-container">
            <div className="modal-header">
              <h3>{t.company.modalAddTitle}</h3>
              <button className="modal-close-btn" onClick={closeModal}>×</button>
            </div>

            <form onSubmit={handleSubmit} className="modal-form">
              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="cName">{t.company.nameLabel} *</label>
                  <input type="text" id="cName" required className="form-control" placeholder={t.company.namePlaceholder} value={formData.name} onChange={handleChange} name="name" />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="cContact">{t.company.contactLabel} (Optional)</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    id="cContact"
                    className="form-control"
                    placeholder="01XXXXXXXXX (Optional, 11 digits)"
                    value={formData.contact}
                    onChange={handleChange}
                    name="contact"
                  />
                  {formData.contact.length > 0 && !BD_PHONE_REGEX.test(formData.contact) && (
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11px', color: 'var(--danger)', fontWeight: 600 }}>
                      Mobile number must be 11 digits starting with 01 (e.g. 01712345678).
                    </span>
                  )}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="cAddress">{t.company.addressLabel} *</label>
                <AutocompleteField
                  as="textarea"
                  id="cAddress"
                  name="address"
                  required
                  rows={2}
                  className="form-control company-textarea"
                  placeholder={t.company.addressPlaceholder}
                  value={formData.address}
                  suggestions={collectUniqueSuggestions(addressSuggestions, companies.map((c) => c?.address))}
                  suggestionHeader="Previous addresses"
                  onChange={handleChange}
                />
              </div>

              <div className="form-group">
                <label className="form-label">{t.company.productsLabel}</label>
                <div className="product-rows">
                  {formData.products.map((row, index) => (
                    <div className="product-row" key={index}>
                      <input className="form-control" placeholder={t.company.productNamePlaceholder} value={row.name} onChange={(e) => updateProductRow(index, 'name', e.target.value)} />
                      <input className="form-control product-qty" type="number" min="0" step="any" placeholder={t.company.quantityLabel} value={row.quantity} onChange={(e) => updateProductRow(index, 'quantity', e.target.value)} />
                      {formData.products.length > 1 && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => removeProductRow(index)}>{t.company.removeProduct}</button>
                      )}
                    </div>
                  ))}
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={addProductRow}>+ {t.company.addProduct}</button>
              </div>

              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="cTotal">{t.company.totalAmountLabel}</label>
                  <input type="number" id="cTotal" min="0" step="any" className="form-control" placeholder="0" value={formData.totalPurchaseAmount} onChange={handleChange} name="totalPurchaseAmount" />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="cPaid">{t.company.amountPaidLabel}</label>
                  <input type="number" id="cPaid" min="0" step="any" className="form-control" placeholder="0" value={formData.amountPaid} onChange={handleChange} name="amountPaid" />
                </div>
              </div>

              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="cPurchaseDate">{t.company.purchaseDateLabel}</label>
                  <input type="date" id="cPurchaseDate" className="form-control" value={formData.purchaseDate} onChange={handleChange} name="purchaseDate" />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="cDueDate">{t.company.dueDateLabel}</label>
                  <input type="date" id="cDueDate" className="form-control" value={formData.dueDate} onChange={handleChange} name="dueDate" />
                </div>
              </div>

              {feedback && <p className="company-feedback">{feedback}</p>}

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={closeModal}>{t.company.paymentCancel}</button>
                <button type="submit" className="btn btn-primary">{t.company.saveCompany}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Payment Modal */}
      {isPaymentModalOpen && (
        <div className="modal-overlay" onClick={closePayment}>
          <div className="glass-card modal-container" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>💳 {t.company.receivePayment}</h3>
              <button className="modal-close-btn" onClick={closePayment}>×</button>
            </div>

            <form className="modal-form" onSubmit={(e) => { e.preventDefault(); submitPayment(); }}>
              <div className="form-group">
                <label className="form-label" htmlFor="payCompanySelect">{t.company.nameLabel}</label>
                <select
                  id="payCompanySelect"
                  className="form-control"
                  value={paymentCompanyId}
                  onChange={(e) => {
                    setPaymentCompanyId(e.target.value);
                    setPaymentValue('');
                    setPaymentError('');
                  }}
                >
                  <option value="">Select Company</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (Due: ৳{Number(c.dueAmount || 0).toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>

              {selectedPaymentCompany && (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    marginBottom: '14px',
                    fontSize: '13px',
                  }}
                >
                  <span>
                    {t.company.tableDue}: <strong className="text-danger">৳ {selectedPaymentDue.toFixed(2)}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={selectedPaymentDue <= 0}
                    onClick={() => {
                      setPaymentValue(String(selectedPaymentDue));
                      setPaymentError('');
                    }}
                  >
                    Pay Full Due (৳{selectedPaymentDue.toFixed(2)})
                  </button>
                </div>
              )}

              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="payAmount">{t.company.paymentAmount} (৳)</label>
                  <input
                    id="payAmount"
                    type="number"
                    min="0"
                    step="any"
                    required
                    className="form-control"
                    placeholder="0.00"
                    value={paymentValue}
                    onChange={(e) => {
                      setPaymentValue(e.target.value);
                      if (paymentError) setPaymentError('');
                    }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="payMethod">Payment Method</label>
                  <select
                    id="payMethod"
                    className="form-control"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="bKash">bKash</option>
                    <option value="Nagad">Nagad</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>

              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="payDate">{t.company.paymentDate}</label>
                  <input id="payDate" type="date" className="form-control" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="payNote">Reference / Note (Optional)</label>
                  <input
                    id="payNote"
                    type="text"
                    className="form-control"
                    placeholder="e.g. Receipt # or bank ref"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                  />
                </div>
              </div>

              {paymentError && <div className="payment-error" style={{ marginBottom: '12px' }}>{paymentError}</div>}

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={closePayment}>{t.company.paymentCancel}</button>
                <button type="submit" className="btn btn-primary" disabled={selectedPaymentDue <= 0}>
                  {t.company.paymentSave}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={isDeleteDialogOpen}
        title={t.common.confirmDeleteTitle}
        message={t.common.confirmDelete}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
        t={t}
      />
    </div>
  );
}
