import React, { useState } from 'react';
import './Inventory.css';
import ConfirmDialog from './ConfirmDialog';
import { addInventoryHistoryRecord } from '../utils/historyUtils';
import { addMedicineHistoryRecord, getMedicineHistory } from '../utils/medicineHistoryUtils';
import {
  addOrMergeBatchByExpiry,
  findBatchByExpiry,
  findDuplicateMedicine,
  formatBatchLabel,
  getMedicineBatchesWithStatus,
  getMedicineTotalStock,
  getNextBatchNumber,
  normalizeExpiryDateString,
  normalizeMedicineRecord,
} from '../utils/inventoryBatchUtils';
import { VET_CATEGORIES, ANIMAL_TYPES, DEFAULT_PHARMA_COMPANIES } from '../utils/vetOptions';
import SearchableSelect from './SearchableSelect';
import AutocompleteField from './AutocompleteField';
import { collectUniqueSuggestions } from '../utils/suggestionUtils';

export default function Inventory({
  medicines,
  companies = [],
  onAddMedicine,
  onUpdateMedicine,
  onDeleteMedicine,
  onAddCompany,
  onInventoryCompanyPurchase,
  currentRole,
  alertFilter,
  setAlertFilter,
  onBack,
  t,
}) {

  // Filters state
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [companyFilter, setCompanyFilter] = useState('All');
  const [animalTypeFilter, setAnimalTypeFilter] = useState('All');
  // alertFilter and setAlertFilter are managed globally via props

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState('add'); // 'add' | 'edit' | 'restock'
  const [editingId, setEditingId] = useState(null);
  const [restockMedicine, setRestockMedicine] = useState(null);
  
  // Delete confirmation state
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  // Medicine history modal state
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historyView, setHistoryView] = useState('batches');
  const [selectedMedicine, setSelectedMedicine] = useState(null);
  
  // Form State
  const [formName, setFormName] = useState('');
  const [formCompany, setFormCompany] = useState('');
  const [customCompanies, setCustomCompanies] = useState([]);
  const [isAddingNewCompany, setIsAddingNewCompany] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [formGeneric, setFormGeneric] = useState('');
  const [formCategory, setFormCategory] = useState('Tablet');
  const [formAnimalType, setFormAnimalType] = useState('Other');
  const [formPrice, setFormPrice] = useState('');
  const [formCost, setFormCost] = useState('');
  const [formStock, setFormStock] = useState('');
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formRestockQty, setFormRestockQty] = useState('');
  const [formRestockNotes, setFormRestockNotes] = useState('');
  const [formError, setFormError] = useState('');

  const liveDuplicateMedicine = isModalOpen && modalMode !== 'restock'
    ? findDuplicateMedicine(medicines, formName, isAddingNewCompany ? newCompanyName : formCompany, modalMode === 'edit' ? editingId : null)
    : null;
  const incomingNormalizedExpiry = normalizeExpiryDateString(formExpiryDate);
  const matchingSameExpiryBatch = modalMode === 'add' && liveDuplicateMedicine
    ? findBatchByExpiry(liveDuplicateMedicine, incomingNormalizedExpiry)
    : null;
  const isNewBatchForExistingMedicine = Boolean(
    modalMode === 'add' &&
    liveDuplicateMedicine &&
    !matchingSameExpiryBatch
  );
  const isBlockingDuplicate = Boolean(
    modalMode === 'edit' &&
    liveDuplicateMedicine
  );

  const formatBatchDate = (value) => {
    if (!value) return '-';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
  };

  const formatHistoryBatchLabel = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '-';
    const directMatch = raw.match(/Batch\s+\d+/i);
    if (directMatch) return directMatch[0];
    return '-';
  };

  // Extract unique categories, companies, and animal types for filters
  const categories = ['All', ...VET_CATEGORIES];
  const animalTypes = ['All', ...new Set(medicines.map(m => m.animalType).filter(Boolean))];
  const availableCompanies = (() => {
    const map = new Map();
    [
      ...DEFAULT_PHARMA_COMPANIES,
      ...companies.map((c) => c?.name),
      ...medicines.map((m) => m?.companyName),
      ...customCompanies,
    ].forEach((raw) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    });
    return [...map.values()].sort((a, b) => a.localeCompare(b));
  })();
  const companyFilterOptions = ['All', ...availableCompanies];

  const lowStockCount = medicines.filter(m => getMedicineTotalStock(m) < 15).length;
  const selectedMedicineBatches = getMedicineBatchesWithStatus(selectedMedicine || {});

  // Filtering Logic
  const filteredMedicines = medicines.filter(m => {
    const q = searchTerm.toLowerCase();
    const matchesSearch = 
      m.name.toLowerCase().includes(q) ||
      (m.genericName || '').toLowerCase().includes(q) ||
      (m.companyName || '').toLowerCase().includes(q);
    
    const matchesCategory = categoryFilter === 'All' || m.category === categoryFilter;
    const matchesCompany = companyFilter === 'All' || (m.companyName || '').toLowerCase() === companyFilter.toLowerCase();
    const matchesAnimalType = animalTypeFilter === 'All' || m.animalType === animalTypeFilter;
    
    let matchesAlert = true;
    if (alertFilter === 'Low Stock') {
      matchesAlert = getMedicineTotalStock(m) < 15;
    }

    return matchesSearch && matchesCategory && matchesCompany && matchesAnimalType && matchesAlert;
  });

  const ensureCompanySaved = (companyName) => {
    const clean = String(companyName || '').trim();
    if (!clean) return '';
    const existsInCompanies = companies.some((c) => String(c?.name || '').trim().toLowerCase() === clean.toLowerCase());
    if (!existsInCompanies && onAddCompany) {
      onAddCompany({
        id: `COMP-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`,
        name: clean,
        contact: '',
        address: '',
        totalPurchaseAmount: 0,
        amountPaid: 0,
        dueAmount: 0,
        transactionHistory: [],
      });
    }
    return clean;
  };

  const handleConfirmNewCompany = () => {
    const clean = newCompanyName.trim();
    if (!clean) return;
    setCustomCompanies((prev) => (
      prev.some((c) => c.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean]
    ));
    setFormCompany(clean);
    setIsAddingNewCompany(false);
    setNewCompanyName('');
  };

  const openAddModal = () => {
    setModalMode('add');
    setEditingId(null);
    setRestockMedicine(null);
    setFormName('');
    setFormCompany('');
    setIsAddingNewCompany(false);
    setNewCompanyName('');
    setFormGeneric('');
    setFormCategory('Tablet');
    setFormAnimalType('Other');
    setFormPrice('');
    setFormCost('');
    setFormStock('');
    setFormExpiryDate('');
    setFormDesc('');
    setFormRestockQty('');
    setFormRestockNotes('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (med) => {
    setModalMode('edit');
    setEditingId(med.id);
    setRestockMedicine(null);
    const normalizedMed = normalizeMedicineRecord(med);
    setFormName(normalizedMed.name);
    setFormCompany(normalizedMed.companyName || '');
    setIsAddingNewCompany(false);
    setNewCompanyName('');
    setFormGeneric(normalizedMed.genericName || '');
    setFormCategory(normalizedMed.category);
    setFormAnimalType(normalizedMed.animalType || 'Other');
    setFormPrice(normalizedMed.price);
    setFormCost(normalizedMed.cost);
    setFormStock(normalizedMed.stock);
    setFormExpiryDate(normalizedMed.expiryDate || '');
    setFormDesc(normalizedMed.description || '');
    setFormRestockQty('');
    setFormRestockNotes('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openRestockModal = (med) => {
    setModalMode('restock');
    setEditingId(med.id);
    const normalizedMed = normalizeMedicineRecord(med);
    setRestockMedicine(normalizedMed);
    setFormName(normalizedMed.name);
    setFormCompany(normalizedMed.companyName || '');
    setIsAddingNewCompany(false);
    setNewCompanyName('');
    setFormGeneric(normalizedMed.genericName || '');
    setFormCategory(normalizedMed.category);
    setFormAnimalType(normalizedMed.animalType || 'Other');
    setFormPrice(normalizedMed.price);
    setFormCost(normalizedMed.cost);
    setFormStock('');
    setFormExpiryDate('');
    setFormDesc(normalizedMed.description || '');
    setFormRestockQty('');
    setFormRestockNotes('');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setFormError('');

    const resolvedCompany = String(isAddingNewCompany ? newCompanyName : formCompany).trim();
    const normalizedExpiry = normalizeExpiryDateString(formExpiryDate);

    if (modalMode === 'restock' && restockMedicine) {
      const existing = normalizeMedicineRecord(restockMedicine);
      const companyName = resolvedCompany || existing.companyName || '-';
      const addedQty = parseInt(formRestockQty) || 0;
      const newStock = Number(existing.stock || 0) + addedQty;
      const newPrice = formPrice !== '' ? parseFloat(formPrice) : existing.price;
      const newCost = formCost !== '' ? parseFloat(formCost) : existing.cost;
      const newLocation = existing.location || '';

      const { medicine: updatedMed, batch: targetBatch } = addOrMergeBatchByExpiry({
        ...existing,
        companyName: resolvedCompany || existing.companyName || '',
        description: formDesc.trim() || existing.description,
      }, {
        quantity: addedQty,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        location: newLocation,
        expiryDate: normalizedExpiry,
        stockInDate: new Date().toISOString(),
        purchaseDate: new Date().toISOString(),
        notes: formRestockNotes.trim(),
      });
      const targetBatchLabel = targetBatch?.batchLabel || formatBatchLabel(targetBatch?.batchNumber);

      try {
        await onUpdateMedicine(updatedMed);
      } catch (err) {
        setFormError(err?.message || 'Failed to restock medicine.');
        return;
      }
      if (companyName !== '-' && addedQty > 0 && newCost > 0) {
        await onInventoryCompanyPurchase?.({
          companyName,
          medicineName: updatedMed.name,
          quantity: addedQty,
          unitCost: newCost,
        });
      }
      addInventoryHistoryRecord({
        medicineName: updatedMed.name,
        companyName,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        batchNo: targetBatchLabel,
        batchLabel: targetBatchLabel,
        previousStock: Number(existing.stock || 0),
        addedQuantity: addedQty,
        newTotalStock: newStock,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        totalAmount: Number((newCost * addedQty).toFixed(2)),
        shelfLocation: newLocation,
        addedBy: currentRole,
        action: 'Stock In',
        notes: normalizedExpiry ? `Expiry: ${normalizedExpiry}` : '',
      }, currentRole);

      addMedicineHistoryRecord({
        medicineId: existing.id,
        medicineName: updatedMed.name,
        genericName: updatedMed.genericName,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        action: 'Stock In',
        previousStock: Number(existing.stock || 0),
        addedQuantity: addedQty,
        currentStock: newStock,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        shelfLocation: newLocation,
        batchNo: targetBatchLabel,
        supplier: companyName,
        notes: [formRestockNotes.trim() || `Stock In via ${currentRole}`, normalizedExpiry ? `Exp: ${normalizedExpiry}` : ''].filter(Boolean).join(' • '),
      }, currentRole);

      setIsModalOpen(false);
      return;
    }

    if (!resolvedCompany) {
      setFormError('Please select or add a company name.');
      return;
    }

    const duplicate = findDuplicateMedicine(
      medicines,
      formName,
      resolvedCompany,
      modalMode === 'edit' ? editingId : null
    );

    if (modalMode === 'add' && duplicate) {
      const existing = normalizeMedicineRecord(duplicate);
      const addedQty = Math.max(0, parseInt(formStock, 10) || 0);
      const newStock = Number(existing.stock || 0) + addedQty;
      const newPrice = parseFloat(formPrice);
      const newCost = parseFloat(formCost);

      const { medicine: updatedMed, batch: targetBatch, isNewBatch } = addOrMergeBatchByExpiry({
        ...existing,
        genericName: formGeneric.trim() || existing.genericName,
        description: formDesc.trim() || existing.description,
      }, {
        quantity: addedQty,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        location: existing.location || '',
        expiryDate: normalizedExpiry,
        stockInDate: new Date().toISOString(),
        purchaseDate: new Date().toISOString(),
        notes: formDesc.trim() || (normalizedExpiry ? `Added with expiry ${normalizedExpiry}` : ''),
      });
      const targetBatchLabel = targetBatch?.batchLabel || formatBatchLabel(targetBatch?.batchNumber);

      try {
        await onUpdateMedicine(updatedMed);
      } catch (err) {
        setFormError(err?.message || 'Failed to add stock for medicine.');
        return;
      }

      if (addedQty > 0 && newCost > 0) {
        await onInventoryCompanyPurchase?.({
          companyName: resolvedCompany,
          medicineName: updatedMed.name,
          quantity: addedQty,
          unitCost: newCost,
        });
      }

      addInventoryHistoryRecord({
        medicineName: updatedMed.name,
        companyName: resolvedCompany,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        batchNo: targetBatchLabel,
        batchLabel: targetBatchLabel,
        previousStock: Number(existing.stock || 0),
        addedQuantity: addedQty,
        newTotalStock: newStock,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        totalAmount: Number((newCost * addedQty).toFixed(2)),
        shelfLocation: updatedMed.location,
        addedBy: currentRole,
        action: 'Stock In',
        notes: normalizedExpiry ? `Expiry: ${normalizedExpiry}` : '',
      }, currentRole);

      addMedicineHistoryRecord({
        medicineId: existing.id,
        medicineName: updatedMed.name,
        genericName: updatedMed.genericName,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        action: 'Stock In',
        previousStock: Number(existing.stock || 0),
        addedQuantity: addedQty,
        currentStock: newStock,
        purchaseCost: newCost,
        sellingPrice: newPrice,
        shelfLocation: updatedMed.location,
        batchNo: targetBatchLabel,
        supplier: resolvedCompany,
        notes: `${isNewBatch ? 'New batch created' : 'Added to same-expiry batch'} (${normalizedExpiry ? `Exp: ${normalizedExpiry}` : 'No expiry'})`,
      }, currentRole);

      setIsModalOpen(false);
      return;
    }

    if (duplicate) {
      setFormError(`"${formName.trim()}" from "${resolvedCompany}" already exists in inventory.`);
      return;
    }

    const existingForEdit = modalMode === 'edit' ? medicines.find(m => m.id === editingId) : null;
    const payload = {
      name: formName.trim(),
      companyName: resolvedCompany,
      genericName: formGeneric.trim(),
      category: formCategory,
      animalType: formAnimalType,
      price: parseFloat(formPrice),
      cost: parseFloat(formCost),
      stock: parseInt(formStock),
      expiryDate: normalizedExpiry,
      location: existingForEdit?.location || '',
      description: formDesc.trim()
    };

    if (modalMode === 'add') {
      const newMed = {
        ...payload,
        id: `MED-${Date.now().toString().slice(-4)}-${Math.floor(10 + Math.random() * 90)}`,
        batches: payload.stock > 0 ? [{
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: payload.stock,
          purchaseCost: payload.cost,
          sellingPrice: payload.price,
          location: payload.location,
          expiryDate: normalizedExpiry,
          stockInDate: new Date().toISOString(),
          notes: '',
        }] : []
      };
      try {
        await onAddMedicine(newMed);
      } catch (err) {
        setFormError(err?.message || 'Failed to add medicine.');
        return;
      }
      if (newMed.stock > 0 && newMed.cost > 0) {
        await onInventoryCompanyPurchase?.({
          companyName: resolvedCompany,
          medicineName: newMed.name,
          quantity: newMed.stock,
          unitCost: newMed.cost,
        });
      }
      addInventoryHistoryRecord({
        medicineName: newMed.name,
        companyName: resolvedCompany,
        category: newMed.category,
        animalType: newMed.animalType,
        batchNo: newMed.batches[0]?.batchLabel || formatBatchLabel(newMed.batches[0]?.batchNumber),
        batchLabel: newMed.batches[0]?.batchLabel || formatBatchLabel(newMed.batches[0]?.batchNumber),
        previousStock: 0,
        addedQuantity: newMed.stock,
        newTotalStock: newMed.stock,
        purchaseCost: newMed.cost,
        sellingPrice: newMed.price,
        totalAmount: newMed.cost * newMed.stock,
        shelfLocation: newMed.location,
        addedBy: currentRole,
        action: 'Stock In',
      }, currentRole);

      addMedicineHistoryRecord({
        medicineId: newMed.id,
        medicineName: newMed.name,
        genericName: newMed.genericName,
        category: newMed.category,
        animalType: newMed.animalType,
        action: 'Created',
        previousStock: 0,
        addedQuantity: newMed.stock,
        currentStock: newMed.stock,
        purchaseCost: newMed.cost,
        sellingPrice: newMed.price,
        shelfLocation: newMed.location,
        batchNo: newMed.batches[0]?.batchLabel || formatBatchLabel(newMed.batches[0]?.batchNumber),
        supplier: resolvedCompany,
        notes: `Medicine created by ${currentRole}${normalizedExpiry ? ` (Exp: ${normalizedExpiry})` : ''}`,
      }, currentRole);
    } else {
      const originalMed = medicines.find(m => m.id === editingId);
      const updatedMed = normalizeMedicineRecord({
        ...originalMed,
        ...payload,
        id: editingId,
        batches: originalMed?.batches || [],
        stock: getMedicineTotalStock(originalMed),
      });

      const currentSellingBatch = getMedicineBatchesWithStatus(updatedMed).find((b) => b.sellingStatus?.key === 'current')
        || (updatedMed.batches || [])[updatedMed.batches.length - 1];
      const priceChanged = Number(payload.price) !== Number(originalMed?.price);
      const costChanged = Number(payload.cost) !== Number(originalMed?.cost);
      const expiryChanged = normalizedExpiry !== normalizeExpiryDateString(originalMed?.expiryDate);

      const updatedBatches = (updatedMed.batches || []).map(batch => {
        if (!currentSellingBatch || batch.batchNumber !== currentSellingBatch.batchNumber) {
          return batch;
        }
        return {
          ...batch,
          sellingPrice: priceChanged ? payload.price : batch.sellingPrice,
          purchaseCost: costChanged ? payload.cost : batch.purchaseCost,
          expiryDate: expiryChanged ? normalizedExpiry : batch.expiryDate,
        };
      });

      const finalMed = normalizeMedicineRecord({
        ...updatedMed,
        batches: updatedBatches,
      });

      ensureCompanySaved(resolvedCompany);
      try {
        await onUpdateMedicine(finalMed);
      } catch (err) {
        setFormError(err?.message || 'Failed to update medicine.');
        return;
      }
      addInventoryHistoryRecord({
        medicineName: updatedMed.name,
        companyName: resolvedCompany,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        batchNo: '-',
        previousStock: updatedMed.stock,
        addedQuantity: 0,
        newTotalStock: updatedMed.stock,
        purchaseCost: updatedMed.cost,
        sellingPrice: updatedMed.price,
        totalAmount: updatedMed.cost * updatedMed.stock,
        shelfLocation: updatedMed.location,
        addedBy: currentRole,
        action: 'Edit',
      }, currentRole);

      addMedicineHistoryRecord({
        medicineId: updatedMed.id,
        medicineName: updatedMed.name,
        genericName: updatedMed.genericName,
        category: updatedMed.category,
        animalType: updatedMed.animalType,
        action: 'Edited',
        previousStock: Number(originalMed?.stock || updatedMed.stock),
        addedQuantity: 0,
        currentStock: updatedMed.stock,
        purchaseCost: updatedMed.cost,
        sellingPrice: updatedMed.price,
        shelfLocation: updatedMed.location,
        batchNo: '-',
        supplier: resolvedCompany,
        notes: `Medicine details edited by ${currentRole}`,
      }, currentRole);

      if (originalMed && updatedMed.stock < 15 && Number(originalMed.stock || 0) >= 15) {
        addMedicineHistoryRecord({
          medicineId: updatedMed.id,
          medicineName: updatedMed.name,
          genericName: updatedMed.genericName,
          category: updatedMed.category,
          animalType: updatedMed.animalType,
          action: 'Status Changed',
          previousStock: Number(originalMed.stock || 0),
          addedQuantity: 0,
          currentStock: updatedMed.stock,
          purchaseCost: updatedMed.cost,
          sellingPrice: updatedMed.price,
          shelfLocation: updatedMed.location,
          batchNo: '-',
          supplier: '-',
          notes: 'Low stock warning - stock below 15',
        }, currentRole);
      }
    }

    setIsModalOpen(false);
  };

  const handleDelete = (id) => {
    setDeleteTargetId(id);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = () => {
    if (deleteTargetId != null) {
      const med = medicines.find(m => m.id === deleteTargetId);
      if (med) {
        addMedicineHistoryRecord({
          medicineId: med.id,
          medicineName: med.name,
          genericName: med.genericName,
          category: med.category,
          animalType: med.animalType,
          action: 'Deleted',
          previousStock: Number(med.stock || 0),
          addedQuantity: 0,
          newTotalStock: 0,
          purchaseCost: Number(med.cost || 0),
          sellingPrice: Number(med.price || 0),
          shelfLocation: med.location,
          batchNo: '-',
          batchLabel: '-',
          supplier: '-',
          notes: 'Medicine deleted from inventory',
        }, currentRole);
      }
      onDeleteMedicine(deleteTargetId);
    }
    setDeleteTargetId(null);
    setIsDeleteDialogOpen(false);
  };

  const cancelDelete = () => {
    setDeleteTargetId(null);
    setIsDeleteDialogOpen(false);
  };

  const openHistoryModal = async (med) => {
    setSelectedMedicine(normalizeMedicineRecord(med));
    setHistoryRecords([]);
    setHistoryView('batches');
    setIsHistoryOpen(true);
    try {
      const records = await getMedicineHistory(med.id);
      setHistoryRecords(Array.isArray(records) ? records : []);
    } catch (error) {
      console.error('Failed to load medicine history:', error);
      setHistoryRecords([]);
    }
  };

  return (
    <div>
      <div className="page-container fade-in">
      
      {/* Page Header */}
      <div className="inventory-header">
        <div>
          <h2>{t.inventory.title}</h2>
          <p className="subtitle">{t.inventory.subtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-secondary" onClick={onBack}>
            {t.common?.back || '← Back'}
          </button>
          <button className="btn btn-primary" onClick={openAddModal}>
            {t.inventory.addButton}
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="glass-card toolbar-card">
        <div className="toolbar-grid">
          <div className="form-group no-margin">
            <label className="form-label">{t.inventory.searchLabel}</label>
            <input
              type="text"
              className="form-control"
              placeholder={t.inventory.searchPlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="form-group no-margin">
            <label className="form-label">{t.inventory.companyFilterLabel || 'Company'}</label>
            <SearchableSelect
              value={companyFilter}
              options={companyFilterOptions}
              onChange={(val) => setCompanyFilter(val)}
              placeholder={t.inventory.companyFilterLabel || 'Company'}
              searchPlaceholder="Search company..."
            />
          </div>

          <div className="form-group no-margin">
            <label className="form-label">{t.inventory.categoryLabel}</label>
            <SearchableSelect
              value={categoryFilter}
              options={categories}
              onChange={(val) => setCategoryFilter(val)}
              placeholder={t.inventory.categoryLabel}
              searchPlaceholder="Search category..."
            />
          </div>

          <div className="form-group no-margin">
            <label className="form-label">{t.inventory.animalTypeLabel || 'Animal Type'}</label>
            <select
              className="form-control"
              value={animalTypeFilter}
              onChange={(e) => setAnimalTypeFilter(e.target.value)}
            >
              {animalTypes.map(type => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>

          <div className="form-group no-margin">
            <label className="form-label">{t.inventory.statusLabel}</label>
            <select
              className="form-control"
              value={alertFilter}
              onChange={(e) => setAlertFilter(e.target.value)}
            >
              <option value="All">{t.inventory.allItems}</option>
              <option value="Low Stock">{t.inventory.lowStockFilter} ({lowStockCount})</option>
            </select>
          </div>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="table-wrapper">
        <div className="table-container">
          <table className="custom-table">
            <thead>
              <tr>
                <th>{t.inventory.tableId}</th>
                <th>{t.inventory.tableBrand}</th>
                <th>{t.inventory.tableCompany || 'Company'}</th>
                <th>{t.inventory.tableGeneric}</th>
                <th>{t.inventory.tableCategory}</th>
                <th>{t.inventory.tableAnimalType || 'Animal Type'}</th>
                <th>{t.inventory.tableStock}</th>
                <th>{t.inventory.tablePrice}</th>
                <th>{t.inventory.tableCost}</th>
                <th>{t.inventory.tableLocation}</th>
                <th>{t.inventory.tableActions}</th>
              </tr>
            </thead>
            <tbody>
              {filteredMedicines.map(m => {
                const totalStock = getMedicineTotalStock(m);
                const isLowStock = totalStock < 15;
                const activeBatchesCount = (m.batches || []).filter((b) => Number(b.quantity || 0) > 0).length;

                const rowClass = isLowStock ? "row-low-stock" : "";

                return (
                  <tr key={m.id} className={rowClass}>
                    <td><code className="item-id">{m.id}</code></td>
                    <td>
                      <div className="med-title-cell">
                        <strong>{m.name}</strong>
                        {activeBatchesCount > 1 && (
                          <span className="badge badge-info" style={{ fontSize: '10px' }}>
                            {activeBatchesCount} batches
                          </span>
                        )}
                      </div>
                    </td>
                    <td>{m.companyName || '-'}</td>
                    <td className="generic-cell">{m.genericName || '-'}</td>
                    <td><span className="badge badge-info">{m.category}</span></td>
                    <td><span className="badge badge-info">{m.animalType || 'Other'}</span></td>
                    <td>
                      <span className={`stock-cell ${isLowStock ? 'stock-warning' : ''}`}>
                        {totalStock} {isLowStock && '⚠️'}
                      </span>
                    </td>
                    <td>৳ {m.price.toFixed(2)}</td>
                    <td>৳ {m.cost.toFixed(2)}</td>
                    <td>{m.location || '-'}</td>
                    <td>
                      <div className="action-buttons">
                        <button 
                          className="btn btn-secondary btn-sm restock-btn"
                          onClick={() => openRestockModal(m)}
                          title="Stock In / Restock"
                        >
                          ＋
                        </button>
                        <button 
                          className="btn btn-secondary btn-sm"
                          onClick={() => openHistoryModal(m)}
                          title="View Batches/History"
                        >
                          📚
                        </button>
                        <button 
                          className="btn btn-secondary btn-sm edit-btn"
                          onClick={() => openEditModal(m)}
                          title="Edit"
                        >
                          ✏️
                        </button>
                        {currentRole === 'Admin' && (
                          <button 
                            className="btn btn-secondary btn-sm delete-btn"
                            onClick={() => handleDelete(m.id)}
                            title="Delete"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredMedicines.length === 0 && (
                <tr>
                  <td colSpan={12} className="empty-table-cell">
                    {t.inventory.empty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    {/* Add / Edit / Restock Modal Overlay */}
    {isModalOpen && (
        <div className="modal-overlay">
          <div className="glass-card modal-container">
            <div className="modal-header">
              <h3>
                {modalMode === 'add' ? t.inventory.modalAddTitle : modalMode === 'restock' ? t.inventory.restockTitle : t.inventory.modalEditTitle}
              </h3>
              <button className="modal-close-btn" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            
            <form onSubmit={handleFormSubmit} className="modal-form">
              <div className="modal-form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="mName">{t.inventory.brandLabel}</label>
                  <input
                    type="text"
                    id="mName"
                    required
                    placeholder={t.inventory.brandPlaceholder}
                    className="form-control"
                    value={formName}
                    readOnly={modalMode === 'restock'}
                    onChange={(e) => {
                      setFormError('');
                      setFormName(e.target.value);
                    }}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mCompany">{t.inventory.companyLabel || 'Company Name *'}</label>
                  {!isAddingNewCompany ? (
                    <SearchableSelect
                      id="mCompany"
                      value={formCompany}
                      options={availableCompanies}
                      disabled={modalMode === 'restock'}
                      placeholder={t.inventory.companyPlaceholder || 'Select Company'}
                      searchPlaceholder="Search company..."
                      topAction={{
                        label: t.inventory.addNewCompanyOption || '+ Add New Company...',
                        onClick: (typedQuery) => {
                          setFormError('');
                          setIsAddingNewCompany(true);
                          const hasExact = availableCompanies.some(
                            (comp) => comp.toLowerCase() === String(typedQuery || '').trim().toLowerCase()
                          );
                          setNewCompanyName(!hasExact ? String(typedQuery || '').trim() : '');
                        },
                      }}
                      onChange={(val) => {
                        setFormError('');
                        setFormCompany(val);
                      }}
                    />
                  ) : (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        type="text"
                        id="mCompanyNew"
                        required
                        placeholder={t.inventory.newCompanyPlaceholder || 'Enter new company name'}
                        className="form-control"
                        value={newCompanyName}
                        onChange={(e) => {
                          setFormError('');
                          setNewCompanyName(e.target.value);
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleConfirmNewCompany}
                        disabled={!newCompanyName.trim()}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setIsAddingNewCompany(false);
                          setNewCompanyName('');
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mGeneric">{t.inventory.genericLabel}</label>
                  <AutocompleteField
                    id="mGeneric"
                    placeholder={t.inventory.genericPlaceholder}
                    className="form-control"
                    value={formGeneric}
                    readOnly={modalMode === 'restock'}
                    suggestions={collectUniqueSuggestions(medicines.map((m) => m?.genericName))}
                    suggestionHeader="Previous generic names"
                    onChange={(e) => setFormGeneric(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mCategory">{t.inventory.categorySelect}</label>
                  <SearchableSelect
                    id="mCategory"
                    value={formCategory}
                    options={VET_CATEGORIES}
                    disabled={modalMode === 'restock'}
                    placeholder={t.inventory.categorySelect || 'Select Category'}
                    searchPlaceholder="Search category..."
                    onChange={(val) => setFormCategory(val)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mAnimalType">{t.inventory.animalTypeLabel || 'Animal Type *'}</label>
                  <select
                    id="mAnimalType"
                    className="form-control"
                    value={formAnimalType}
                    onChange={(e) => setFormAnimalType(e.target.value)}
                    disabled={modalMode === 'restock'}
                    required
                  >
                    {ANIMAL_TYPES.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mPrice">{t.inventory.priceLabel}</label>
                  <input
                    type="number"
                    id="mPrice"
                    min="0"
                    step="any"
                    required
                    placeholder="0.00"
                    className="form-control"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="mCost">{t.inventory.costLabel}</label>
                  <input
                    type="number"
                    id="mCost"
                    min="0"
                    step="any"
                    required
                    placeholder="0.00"
                    className="form-control"
                    value={formCost}
                    onChange={(e) => setFormCost(e.target.value)}
                  />
                </div>

                {modalMode === 'restock' && (
                  <div className="form-group">
                    <label className="form-label" htmlFor="mRestockQty">{t.inventory.stockInLabel}</label>
                    <input
                      type="number"
                      id="mRestockQty"
                      min="1"
                      required
                      placeholder={t.inventory.stockInPlaceholder}
                      className="form-control"
                      value={formRestockQty}
                      onChange={(e) => setFormRestockQty(e.target.value)}
                    />
                  </div>
                )}

                {modalMode !== 'restock' && (
                  <div className="form-group">
                    <label className="form-label" htmlFor="mStock">{t.inventory.stockLabel}</label>
                    <input
                      type="number"
                      id="mStock"
                      min="0"
                      required
                      placeholder="0"
                      className="form-control"
                      value={formStock}
                      onChange={(e) => setFormStock(e.target.value)}
                      readOnly={modalMode === 'edit'}
                    />
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label" htmlFor="mExpiryDate">Expiry Date</label>
                  <input
                    type="date"
                    id="mExpiryDate"
                    className="form-control"
                    value={formExpiryDate}
                    onChange={(e) => {
                      setFormError('');
                      setFormExpiryDate(e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="mDesc">{modalMode === 'restock' ? t.inventory.restockNotesLabel : t.inventory.descriptionLabel}</label>
                <textarea
                  id="mDesc"
                  placeholder={modalMode === 'restock' ? t.inventory.restockNotesPlaceholder : t.inventory.descriptionPlaceholder}
                  className="form-control"
                  rows="2"
                  value={modalMode === 'restock' ? formRestockNotes : formDesc}
                  onChange={(e) => modalMode === 'restock' ? setFormRestockNotes(e.target.value) : setFormDesc(e.target.value)}
                />
              </div>

              {modalMode === 'add' && liveDuplicateMedicine && !formError && (
                <div
                  role="status"
                  style={{
                    color: 'var(--info)',
                    background: 'var(--info-light)',
                    border: '1px solid rgba(59, 130, 246, 0.35)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '10px 12px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '12px',
                  }}
                >
                  {matchingSameExpiryBatch
                    ? `"${formName.trim()}" from "${String(isAddingNewCompany ? newCompanyName : formCompany).trim()}" already has ${matchingSameExpiryBatch.batchLabel} with ${incomingNormalizedExpiry ? `expiry ${incomingNormalizedExpiry}` : 'no expiry date'}. Saving will add stock to ${matchingSameExpiryBatch.batchLabel}.`
                    : `"${formName.trim()}" from "${String(isAddingNewCompany ? newCompanyName : formCompany).trim()}" already exists. Saving with ${incomingNormalizedExpiry ? `expiry ${incomingNormalizedExpiry}` : 'this expiry'} will create a new batch (${formatBatchLabel(getNextBatchNumber(liveDuplicateMedicine))}).`}
                </div>
              )}

              {(formError || isBlockingDuplicate) && (
                <div
                  role="alert"
                  style={{
                    color: 'var(--danger)',
                    background: 'var(--danger-light)',
                    border: '1px solid rgba(239, 68, 68, 0.35)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '10px 12px',
                    fontSize: '13px',
                    fontWeight: 600,
                    marginBottom: '12px',
                  }}
                >
                  {formError || `"${formName.trim()}" from "${String(isAddingNewCompany ? newCompanyName : formCompany).trim()}" already exists in inventory.`}
                </div>
              )}

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
                  {t.inventory.cancel}
                </button>
                <button type="submit" className="btn btn-primary" disabled={isBlockingDuplicate}>
                  {modalMode === 'restock'
                    ? t.inventory.restockButton
                    : matchingSameExpiryBatch
                      ? 'Add to Existing Batch'
                      : isNewBatchForExistingMedicine
                        ? 'Add as New Batch'
                        : modalMode === 'add'
                          ? t.inventory.saveProduct
                          : t.inventory.applyChanges}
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

      {/* Medicine History Modal */}
      {isHistoryOpen && (
        <div className="modal-overlay" onClick={() => setIsHistoryOpen(false)}>
          <div className="glass-card modal-container" style={{ maxWidth: '900px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{t.inventory.batchesHistoryTitle || 'View Batches / History'}</h3>
              <button className="modal-close-btn" onClick={() => setIsHistoryOpen(false)}>×</button>
            </div>
            <div className="inventory-history-tabs">
              <button
                type="button"
                className={`inventory-history-tab ${historyView === 'batches' ? 'active' : ''}`}
                onClick={() => setHistoryView('batches')}
              >
                {t.inventory.batchesTabLabel || 'Batches'}
              </button>
              <button
                type="button"
                className={`inventory-history-tab ${historyView === 'history' ? 'active' : ''}`}
                onClick={() => setHistoryView('history')}
              >
                {t.inventory.historyTabLabel || 'History'}
              </button>
            </div>
            <div className="medicine-history-content">
              {historyView === 'batches' ? (
                <div className="batch-history-summary">
                  <div className="batch-summary-card">
                    <div>
                      <strong>{selectedMedicine?.name || '-'}</strong>
                      <p>{selectedMedicine?.genericName || '-'}</p>
                    </div>
                    <div>
                      <span>{t.inventory.totalStockLabel || 'Total Stock'}</span>
                      <strong>{getMedicineTotalStock(selectedMedicine || {})}</strong>
                    </div>
                  </div>

                  {selectedMedicineBatches.length === 0 ? (
                    <div className="history-empty">
                      <span>📭</span>
                      <p>{t.inventory.noBatchRecords || 'No batch records found for this medicine.'}</p>
                    </div>
                  ) : (
                    <div className="table-wrapper">
                      <div className="table-container">
                        <table className="custom-table history-table batch-table">
                          <thead>
                            <tr>
                              <th style={{ width: '50px' }}>#</th>
                              <th>{t.history.tableBatch || 'Batch'}</th>
                              <th>{t.inventory.batchQtyLabel || 'Quantity'}</th>
                              <th>Expiry Date</th>
                              <th>{t.inventory.tableCost}</th>
                              <th>{t.inventory.tablePrice}</th>
                              <th>{t.inventory.tableLocation}</th>
                              <th>{t.inventory.batchPurchaseDateLabel || 'Purchase Date'}</th>
                              <th>{t.inventory.batchStatusLabel || 'Status'}</th>
                              <th>{t.common.notes || 'Notes'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedMedicineBatches.map((batch, idx) => (
                              <tr key={batch.batchNumber || idx} className={batch.sellingStatus.key === 'current' ? 'row-current-selling' : batch.sellingStatus.key === 'expired' ? 'row-expired' : ''}>
                                <td><strong>{idx + 1}</strong></td>
                                <td>{batch.batchLabel || formatBatchLabel(batch.batchNumber)}</td>
                                <td>
                                  <span className={`badge ${batch.quantity <= 0 ? 'badge-danger' : 'badge-success'}`}>
                                    {batch.quantity}
                                  </span>
                                </td>
                                <td>
                                  {batch.expiryDate ? (
                                    <div>
                                      <div>{batch.expiryDate}</div>
                                      {batch.expiryStatus?.isExpired && (
                                        <span className="badge badge-danger" style={{ fontSize: '10px', marginTop: '2px' }}>EXPIRED</span>
                                      )}
                                      {!batch.expiryStatus?.isExpired && batch.expiryStatus?.isHighRisk && (
                                        <span className="badge badge-warning" style={{ fontSize: '10px', marginTop: '2px' }}>HIGH RISK</span>
                                      )}
                                    </div>
                                  ) : '-'}
                                </td>
                                <td>৳ {Number(batch.purchaseCost || 0).toFixed(2)}</td>
                                <td>৳ {Number(batch.sellingPrice || 0).toFixed(2)}</td>
                                <td>{batch.location || '-'}</td>
                                <td>{formatBatchDate(batch.purchaseDate || batch.stockInDate)}</td>
                                <td>
                                  <span className={`badge ${batch.sellingStatus.key === 'completed' || batch.sellingStatus.key === 'expired' ? 'badge-danger' : batch.sellingStatus.key === 'current' ? 'badge-success' : 'badge-info'}`}>
                                    {`${batch.batchLabel || formatBatchLabel(batch.batchNumber)} — Stock: ${batch.quantity} — ${batch.sellingStatus.label}`}
                                  </span>
                                </td>
                                <td style={{ maxWidth: '180px', whiteSpace: 'normal' }}>{batch.notes || '-'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              ) : historyRecords.length === 0 ? (
                <div className="history-empty">
                  <span>📭</span>
                  <p>{t.inventory.noHistoryRecords || 'No history records found for this medicine.'}</p>
                </div>
              ) : (
                <div className="table-wrapper">
                  <div className="table-container">
                    <table className="custom-table history-table">
                      <thead>
                        <tr>
                          <th style={{ width: '50px' }}>#</th>
                          <th>{t.history.tableDateTime || 'Date & Time'}</th>
                          <th>{t.history.tableAction || 'Action'}</th>
                          <th>{t.inventory.tableBrand}</th>
                          <th>{t.inventory.tableGeneric}</th>
                          <th>{t.inventory.tableCategory}</th>
                          <th>{t.history.tableBatch || 'Batch'}</th>
                          <th>{t.history.tablePreviousStock || 'Previous Stock'}</th>
                          <th>{t.history.tableAddedQty || 'Added/Removed'}</th>
                          <th>{t.history.tableNewTotal || 'Current Stock'}</th>
                          <th>{t.inventory.tableCost}</th>
                          <th>{t.inventory.tablePrice}</th>
                          <th>{t.inventory.tableLocation}</th>
                          <th>{t.history.tableAddedBy || 'Updated By'}</th>
                          <th>{t.common.notes || 'Notes'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRecords.map((r, idx) => (
                          <tr key={r.id}>
                            <td><strong>{idx + 1}</strong></td>
                            <td>{new Date(r.createdAt).toLocaleString()}</td>
                            <td>
                              <span className={`badge ${r.action === 'Stock In' || r.action === 'Created' ? 'badge-success' : r.action === 'Deleted' ? 'badge-danger' : r.action === 'Sold' ? 'badge-warning' : 'badge-info'}`}>
                                {r.action}
                              </span>
                            </td>
                            <td>{r.medicineName}</td>
                            <td>{r.genericName || '-'}</td>
                            <td>{r.category}</td>
                            <td>{r.batchLabel || formatHistoryBatchLabel(r.batchNo)}</td>
                            <td>{r.previousStock ?? '-'}</td>
                            <td>{r.addedQuantity > 0 ? `+${r.addedQuantity}` : r.addedQuantity < 0 ? r.addedQuantity : '-'}</td>
                            <td>{r.currentStock ?? r.newTotalStock ?? '-'}</td>
                            <td>৳ {Number(r.purchaseCost || 0).toFixed(2)}</td>
                            <td>৳ {Number(r.sellingPrice || 0).toFixed(2)}</td>
                            <td>{r.shelfLocation || '-'}</td>
                            <td>
                              <span className={`badge ${r.updatedBy === 'Admin' ? 'badge-success' : 'badge-info'}`}>
                                {r.updatedBy === 'Admin' ? 'Admin' : 'Staff'}
                              </span>
                            </td>
                            <td style={{ maxWidth: '180px', whiteSpace: 'normal' }}>{r.notes || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setIsHistoryOpen(false)}>
                {t.inventory.cancel || 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
