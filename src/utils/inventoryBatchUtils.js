const now = () => new Date().toISOString();

const toNumber = (value) => Number(value || 0);

export const EXPIRY_HIGH_RISK_MONTHS = 3;

const pad2 = (value) => String(value).padStart(2, '0');

export const normalizeExpiryDateString = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
};

export const parseExpiryDateOnly = (value) => {
  const normalized = normalizeExpiryDateString(value);
  if (!normalized) return null;
  const [y, m, d] = normalized.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 0, 0, 0, 0);
};

const getTodayMidnight = (referenceDate = new Date()) => (
  new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 0, 0, 0, 0)
);

const addMonthsMidnight = (baseDate, months) => {
  const targetYear = baseDate.getFullYear();
  const targetMonth = baseDate.getMonth() + months;
  const day = baseDate.getDate();
  const endOfTargetMonth = new Date(targetYear, targetMonth + 1, 0, 0, 0, 0, 0);
  const clampedDay = Math.min(day, endOfTargetMonth.getDate());
  return new Date(targetYear, targetMonth, clampedDay, 0, 0, 0, 0);
};

export const getExpiryStatus = (expiryDate, referenceDate = new Date()) => {
  const expDate = parseExpiryDateOnly(expiryDate);
  if (!expDate) {
    return {
      key: 'none',
      label: 'No Expiry',
      expiryDate: '',
      isExpired: false,
      isHighRisk: false,
      daysLeft: null,
    };
  }

  const today = getTodayMidnight(referenceDate);
  const highRiskLimit = addMonthsMidnight(today, EXPIRY_HIGH_RISK_MONTHS);
  const daysLeft = Math.round((expDate.getTime() - today.getTime()) / 86400000);
  const formatted = normalizeExpiryDateString(expiryDate);

  if (expDate.getTime() < today.getTime()) {
    return {
      key: 'expired',
      label: 'Expired',
      expiryDate: formatted,
      isExpired: true,
      isHighRisk: true,
      daysLeft,
    };
  }

  if (expDate.getTime() <= highRiskLimit.getTime()) {
    return {
      key: 'high_risk',
      label: daysLeft === 0 ? 'High Risk (Expires Today)' : `High Risk (${daysLeft}d left)`,
      expiryDate: formatted,
      isExpired: false,
      isHighRisk: true,
      daysLeft,
    };
  }

  return {
    key: 'valid',
    label: 'Valid',
    expiryDate: formatted,
    isExpired: false,
    isHighRisk: false,
    daysLeft,
  };
};

const toBatchNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : null;
};

export const formatBatchLabel = (batchNumber) => {
  const numeric = toBatchNumber(batchNumber);
  return numeric ? `Batch ${numeric}` : '-';
};

export const getNextBatchNumber = (medicine) => {
  const batches = getMedicineBatches(medicine);
  const numbers = batches
    .map((batch) => toBatchNumber(batch.batchNumber))
    .filter((batchNumber) => batchNumber !== null);

  return numbers.length === 0 ? 1 : Math.max(...numbers) + 1;
};

const normalizeBatch = (batch, index) => {
  const batchNumber = toBatchNumber(batch.batchNumber) || (index + 1);
  return {
    ...batch,
    batchNumber,
    batchLabel: batch.batchLabel || formatBatchLabel(batchNumber),
    id: `batch-${batchNumber}`,
    quantity: toNumber(batch.quantity),
    expiryDate: normalizeExpiryDateString(batch.expiryDate),
  };
};

const sortBatchesForSale = (batches = []) => [...batches].sort((a, b) => {
  const expA = parseExpiryDateOnly(a.expiryDate)?.getTime() ?? Number.POSITIVE_INFINITY;
  const expB = parseExpiryDateOnly(b.expiryDate)?.getTime() ?? Number.POSITIVE_INFINITY;
  if (expA !== expB) return expA - expB;

  const timeA = new Date(a.stockInDate || a.purchaseDate || 0).getTime();
  const timeB = new Date(b.stockInDate || b.purchaseDate || 0).getTime();
  if (timeA !== timeB) return timeA - timeB;

  const batchA = toBatchNumber(a.batchNumber) || 0;
  const batchB = toBatchNumber(b.batchNumber) || 0;
  if (batchA !== batchB) return batchA - batchB;

  return String(a.id || '').localeCompare(String(b.id || ''));
});

export const getMedicineBatches = (medicine) => {
  if (!medicine || !Array.isArray(medicine.batches)) return [];
  return medicine.batches.map(normalizeBatch);
};

export const getMedicineTotalStock = (medicine) => {
  const batches = getMedicineBatches(medicine);
  if (batches.length === 0) return toNumber(medicine?.stock);
  return batches.reduce((sum, batch) => sum + toNumber(batch.quantity), 0);
};

export const getMedicineSellableStock = (medicine, referenceDate = new Date()) => {
  const batches = getMedicineBatches(medicine);
  if (batches.length === 0) {
    const fallbackStatus = getExpiryStatus(medicine?.expiryDate, referenceDate);
    return fallbackStatus.isExpired ? 0 : toNumber(medicine?.stock);
  }
  return batches.reduce((sum, batch) => {
    const status = getExpiryStatus(batch.expiryDate, referenceDate);
    return status.isExpired ? sum : sum + toNumber(batch.quantity);
  }, 0);
};

export const getMedicineExpirySummary = (medicine, referenceDate = new Date()) => {
  const batches = sortBatchesForSale(getMedicineBatches(medicine));
  const stockedBatches = batches.filter((b) => toNumber(b.quantity) > 0);
  const expiredBatches = [];
  const highRiskBatches = [];
  const sellableBatches = [];

  for (const batch of stockedBatches) {
    const status = getExpiryStatus(batch.expiryDate, referenceDate);
    if (status.isExpired) {
      expiredBatches.push({ ...batch, expiryStatus: status });
    } else {
      sellableBatches.push({ ...batch, expiryStatus: status });
      if (status.isHighRisk) {
        highRiskBatches.push({ ...batch, expiryStatus: status });
      }
    }
  }

  const expiredStockCount = expiredBatches.reduce((sum, b) => sum + toNumber(b.quantity), 0);
  const highRiskStockCount = highRiskBatches.reduce((sum, b) => sum + toNumber(b.quantity), 0);
  const sellableStockCount = sellableBatches.reduce((sum, b) => sum + toNumber(b.quantity), 0);

  const earliestSellableBatch = sellableBatches.find((b) => Boolean(b.expiryDate)) || null;
  const earliestAnyBatch = stockedBatches.find((b) => Boolean(b.expiryDate)) || null;
  const nearestRiskBatch = highRiskBatches[0] || expiredBatches[0] || earliestSellableBatch || earliestAnyBatch;

  return {
    expiredBatches,
    highRiskBatches,
    sellableBatches,
    expiredStockCount,
    highRiskStockCount,
    sellableStockCount,
    earliestSellableExpiry: earliestSellableBatch?.expiryDate || '',
    earliestAnyExpiry: earliestAnyBatch?.expiryDate || normalizeExpiryDateString(medicine?.expiryDate),
    nearestStatus: nearestRiskBatch
      ? getExpiryStatus(nearestRiskBatch.expiryDate, referenceDate)
      : getExpiryStatus(medicine?.expiryDate, referenceDate),
    isExpired: expiredBatches.length > 0 && sellableBatches.length === 0,
    hasExpiredStock: expiredBatches.length > 0,
    isHighRisk: highRiskBatches.length > 0,
    hasAnyAlert: expiredBatches.length > 0 || highRiskBatches.length > 0,
  };
};

export const getCurrentSellingBatch = (medicine, referenceDate = new Date()) => {
  const batches = sortBatchesForSale(getMedicineBatches(medicine));
  return batches.find((batch) => (
    toNumber(batch.quantity) > 0 &&
    !getExpiryStatus(batch.expiryDate, referenceDate).isExpired
  )) || null;
};

export const getBatchSellingStatus = (medicine, batch, referenceDate = new Date()) => {
  const quantity = toNumber(batch?.quantity);
  const expiryStatus = getExpiryStatus(batch?.expiryDate, referenceDate);

  if (quantity <= 0) {
    return {
      key: 'completed',
      label: 'Completed / Stock Finished',
      expiryStatus,
    };
  }

  if (expiryStatus.isExpired) {
    return {
      key: 'expired',
      label: 'Expired (Return to Company)',
      expiryStatus,
    };
  }

  const currentBatch = getCurrentSellingBatch(medicine, referenceDate);
  if (currentBatch && toBatchNumber(currentBatch.batchNumber) === toBatchNumber(batch.batchNumber)) {
    return {
      key: 'current',
      label: expiryStatus.isHighRisk ? 'Currently Selling (High Risk)' : 'Currently Selling',
      expiryStatus,
    };
  }

  return {
    key: 'next',
    label: expiryStatus.isHighRisk ? 'Next Available (High Risk)' : 'Next Available',
    expiryStatus,
  };
};

export const getMedicineBatchesWithStatus = (medicine, referenceDate = new Date()) => {
  return sortBatchesForSale(getMedicineBatches(medicine)).map((batch) => ({
    ...batch,
    expiryStatus: getExpiryStatus(batch.expiryDate, referenceDate),
    sellingStatus: getBatchSellingStatus(medicine, batch, referenceDate),
  }));
};

export const getLatestMedicineBatch = (medicine) => {
  const batches = getMedicineBatches(medicine);
  if (batches.length === 0) return null;

  return [...batches].sort((a, b) => {
    const timeA = new Date(a.stockInDate || a.purchaseDate || 0).getTime();
    const timeB = new Date(b.stockInDate || b.purchaseDate || 0).getTime();
    if (timeA !== timeB) return timeB - timeA;
    return String(b.id || '').localeCompare(String(a.id || ''));
  })[0];
};

export const buildMedicineBatch = ({
  batchNumber,
  quantity,
  purchaseCost,
  sellingPrice,
  location,
  expiryDate = '',
  notes = '',
  stockInDate,
  purchaseDate,
  id,
}) => ({
  batchNumber: toBatchNumber(batchNumber) || 1,
  batchLabel: formatBatchLabel(batchNumber),
  id: id || `batch-${toBatchNumber(batchNumber) || 1}`,
  quantity: toNumber(quantity),
  purchaseCost: toNumber(purchaseCost),
  sellingPrice: toNumber(sellingPrice),
  location: location || '',
  expiryDate: normalizeExpiryDateString(expiryDate),
  stockInDate: stockInDate || purchaseDate || now(),
  purchaseDate: purchaseDate || stockInDate || now(),
  notes: notes || '',
});

export const normalizeMedicineRecord = (medicine) => {
  const source = medicine && typeof medicine === 'object' ? medicine : {};
  const existingBatches = getMedicineBatches(source);
  const fallbackBatch = existingBatches.length === 0 && toNumber(source.stock) > 0
    ? [buildMedicineBatch({
        batchNumber: 1,
        quantity: source.stock,
        purchaseCost: source.cost,
        sellingPrice: source.price,
        location: source.location,
        expiryDate: source.expiryDate || '',
        notes: source.description || '',
        stockInDate: source.createdAt || now(),
      })]
    : [];
  const batches = existingBatches.length > 0 ? existingBatches : fallbackBatch;
  const latestBatch = getLatestMedicineBatch({ batches });
  const activeSellingBatch = getCurrentSellingBatch({ batches }) || latestBatch;
  const totalStock = getMedicineTotalStock({ batches });
  const normalizedBatches = batches.map(normalizeBatch);
  const expirySummary = getMedicineExpirySummary({ ...source, batches: normalizedBatches });

  return {
    ...source,
    price: toNumber(activeSellingBatch?.sellingPrice ?? source.price),
    cost: toNumber(activeSellingBatch?.purchaseCost ?? source.cost),
    stock: totalStock,
    sellableStock: expirySummary.sellableStockCount,
    expiredStock: expirySummary.expiredStockCount,
    expiryDate: activeSellingBatch?.expiryDate || expirySummary.earliestAnyExpiry || normalizeExpiryDateString(source.expiryDate),
    location: source.location || latestBatch?.location || '',
    tabletsPerStrip: toNumber(source.tabletsPerStrip ?? 1),
    batches: normalizedBatches,
  };
};

export const appendMedicineBatch = (medicine, batchInput) => {
  const normalizedMedicine = normalizeMedicineRecord(medicine);
  const nextBatchNumber = getNextBatchNumber(normalizedMedicine);
  const batches = [...getMedicineBatches(normalizedMedicine), buildMedicineBatch({
    ...batchInput,
    batchNumber: nextBatchNumber,
  })];
  return normalizeMedicineRecord({
    ...normalizedMedicine,
    location: batchInput?.location || normalizedMedicine.location,
    batches,
    stock: getMedicineTotalStock({ batches }),
  });
};

export const consumeMedicineStock = (medicine, quantity, referenceDate = new Date()) => {
  const normalizedMedicine = normalizeMedicineRecord(medicine);
  const remainingToSell = Math.max(0, toNumber(quantity));
  const batches = sortBatchesForSale(getMedicineBatches(normalizedMedicine).map((batch) => ({ ...batch })));

  let remaining = remainingToSell;
  const consumedBatches = [];
  const updatedBatches = batches.map((batch) => {
    if (remaining <= 0) return batch;

    const available = toNumber(batch.quantity);
    if (available <= 0) return batch;
    if (getExpiryStatus(batch.expiryDate, referenceDate).isExpired) return batch;

    const sold = Math.min(available, remaining);
    remaining -= sold;

    consumedBatches.push({
      ...batch,
      batchLabel: batch.batchLabel || formatBatchLabel(batch.batchNumber),
      consumedQuantity: sold,
    });

    return {
      ...batch,
      quantity: available - sold,
    };
  });

  return {
    medicine: normalizeMedicineRecord({
      ...normalizedMedicine,
      batches: updatedBatches,
      stock: getMedicineTotalStock({ batches: updatedBatches }),
    }),
    consumedBatches,
    shortfall: remaining,
  };
};

export const planMedicineSale = (medicine, quantity, referenceDate = new Date()) => {
  const normalizedMedicine = normalizeMedicineRecord(medicine);
  const { medicine: updatedMedicine, consumedBatches, shortfall } = consumeMedicineStock(normalizedMedicine, quantity, referenceDate);
  const saleLines = consumedBatches.map((batch) => {
    const lineQuantity = toNumber(batch.consumedQuantity || batch.quantity || 0);
    const linePrice = toNumber(batch.sellingPrice || normalizedMedicine.price || 0);
    const lineCost = toNumber(batch.purchaseCost || normalizedMedicine.cost || 0);

    return {
      medicineId: normalizedMedicine.id,
      medicineName: normalizedMedicine.name,
      companyName: normalizedMedicine.companyName || '',
      genericName: normalizedMedicine.genericName,
      category: normalizedMedicine.category,
      batchNumber: batch.batchNumber,
      batchLabel: batch.batchLabel || formatBatchLabel(batch.batchNumber),
      expiryDate: batch.expiryDate || '',
      quantity: lineQuantity,
      price: linePrice,
      cost: lineCost,
      shelfLocation: batch.location || normalizedMedicine.location,
      lineTotal: Number((linePrice * lineQuantity).toFixed(2)),
      lineCostTotal: Number((lineCost * lineQuantity).toFixed(2)),
    };
  });

  return {
    medicine: updatedMedicine,
    saleLines,
    shortfall,
    requestedQuantity: toNumber(quantity),
    fulfilledQuantity: saleLines.reduce((sum, line) => sum + toNumber(line.quantity, 0), 0),
    totalSellingAmount: Number(saleLines.reduce((sum, line) => sum + toNumber(line.lineTotal, 0), 0).toFixed(2)),
    totalPurchaseCost: Number(saleLines.reduce((sum, line) => sum + toNumber(line.lineCostTotal, 0), 0).toFixed(2)),
  };
};

const normalizeIdentityKey = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Returns an existing medicine matching the same normalized name and company, or null.
 */
export const findDuplicateMedicine = (medicines = [], name, companyName, excludeId = null) => {
  const targetName = normalizeIdentityKey(name);
  const targetCompany = normalizeIdentityKey(companyName);
  if (!targetName || !targetCompany) return null;
  return (Array.isArray(medicines) ? medicines : []).find((m) => (
    m?.id !== excludeId &&
    normalizeIdentityKey(m?.name) === targetName &&
    normalizeIdentityKey(m?.companyName) === targetCompany
  )) || null;
};

/**
 * Returns the first batch on a medicine matching the normalized expiry date, or null.
 */
export const findBatchByExpiry = (medicine, expiryDate) => {
  if (!medicine) return null;
  const targetExp = normalizeExpiryDateString(expiryDate);
  const batches = getMedicineBatches(medicine);
  return batches.find((b) => normalizeExpiryDateString(b.expiryDate) === targetExp) || null;
};

/**
 * Returns true if the given medicine already has a batch with the exact same normalized expiry date.
 */
export const hasSameExpiryBatch = (medicine, expiryDate) => {
  if (!medicine) return false;
  const targetExp = normalizeExpiryDateString(expiryDate);
  const batches = getMedicineBatches(medicine);
  if (batches.length === 0) {
    return normalizeExpiryDateString(medicine.expiryDate) === targetExp;
  }
  return batches.some((b) => normalizeExpiryDateString(b.expiryDate) === targetExp);
};

/**
 * Adds stock to an existing batch if the normalized expiry date matches,
 * or creates a new batch when the expiry date differs.
 */
export const addOrMergeBatchByExpiry = (medicine, batchInput) => {
  const normalizedMedicine = normalizeMedicineRecord(medicine);
  const targetExp = normalizeExpiryDateString(batchInput?.expiryDate);
  const addedQty = Math.max(0, toNumber(batchInput?.quantity));
  const existingBatches = getMedicineBatches(normalizedMedicine);
  const matchIndex = existingBatches.findIndex(
    (b) => normalizeExpiryDateString(b.expiryDate) === targetExp
  );

  if (matchIndex >= 0) {
    const targetBatch = existingBatches[matchIndex];
    const nextQty = toNumber(targetBatch.quantity) + addedQty;
    const nextCost = batchInput?.purchaseCost !== undefined && batchInput?.purchaseCost !== ''
      ? toNumber(batchInput.purchaseCost)
      : toNumber(targetBatch.purchaseCost);
    const nextPrice = batchInput?.sellingPrice !== undefined && batchInput?.sellingPrice !== ''
      ? toNumber(batchInput.sellingPrice)
      : toNumber(targetBatch.sellingPrice);
    const mergedBatch = normalizeBatch({
      ...targetBatch,
      quantity: nextQty,
      purchaseCost: nextCost,
      sellingPrice: nextPrice,
      location: batchInput?.location || targetBatch.location || normalizedMedicine.location || '',
      expiryDate: targetExp,
      stockInDate: batchInput?.stockInDate || targetBatch.stockInDate || now(),
      purchaseDate: batchInput?.purchaseDate || targetBatch.purchaseDate || now(),
      notes: batchInput?.notes || targetBatch.notes || '',
    }, matchIndex);

    const updatedBatches = existingBatches.map((b, idx) => (idx === matchIndex ? mergedBatch : b));
    return {
      medicine: normalizeMedicineRecord({
        ...normalizedMedicine,
        location: batchInput?.location || normalizedMedicine.location,
        batches: updatedBatches,
        stock: getMedicineTotalStock({ batches: updatedBatches }),
      }),
      batch: mergedBatch,
      isNewBatch: false,
    };
  }

  const nextBatchNumber = getNextBatchNumber(normalizedMedicine);
  const createdBatch = buildMedicineBatch({
    ...batchInput,
    batchNumber: nextBatchNumber,
    expiryDate: targetExp,
  });
  const updatedBatches = [...existingBatches, createdBatch];
  return {
    medicine: normalizeMedicineRecord({
      ...normalizedMedicine,
      location: batchInput?.location || normalizedMedicine.location,
      batches: updatedBatches,
      stock: getMedicineTotalStock({ batches: updatedBatches }),
    }),
    batch: createdBatch,
    isNewBatch: true,
  };
};

/**
 * Collects all expired batches across medicines belonging to a given company.
 */
export const getExpiredBatchesForCompany = (medicines = [], companyName, referenceDate = new Date()) => {
  const targetCompany = normalizeIdentityKey(companyName);
  if (!targetCompany) return [];
  const results = [];

  for (const med of Array.isArray(medicines) ? medicines : []) {
    if (normalizeIdentityKey(med?.companyName) !== targetCompany) continue;
    const normalized = normalizeMedicineRecord(med);
    for (const batch of normalized.batches || []) {
      const qty = toNumber(batch.quantity);
      if (qty <= 0) continue;
      const status = getExpiryStatus(batch.expiryDate, referenceDate);
      if (!status.isExpired) continue;
      const unitCost = toNumber(batch.purchaseCost ?? normalized.cost);
      results.push({
        key: `${normalized.id}::${batch.batchNumber}`,
        medicineId: normalized.id,
        medicineName: normalized.name,
        companyName: normalized.companyName,
        category: normalized.category,
        animalType: normalized.animalType || 'Other',
        batchNumber: batch.batchNumber,
        batchLabel: batch.batchLabel || formatBatchLabel(batch.batchNumber),
        expiryDate: batch.expiryDate,
        daysExpired: Math.abs(status.daysLeft || 0),
        availableQty: qty,
        unitCost,
        totalCostValue: Number((qty * unitCost).toFixed(2)),
      });
    }
  }

  return results.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.medicineName.localeCompare(b.medicineName));
};

/**
 * Deducts returned expired quantity from a specific batch on a medicine record.
 */
export const deductExpiredBatchStock = (medicine, batchNumber, returnQuantity, referenceDate = new Date()) => {
  const normalized = normalizeMedicineRecord(medicine);
  const qtyToReturn = toNumber(returnQuantity);
  const targetBatchNo = toBatchNumber(batchNumber);
  if (qtyToReturn <= 0 || !targetBatchNo) {
    throw new Error('Invalid expired return quantity or batch.');
  }

  let matched = false;
  let deductedLine = null;
  const nextBatches = (normalized.batches || []).map((batch) => {
    if (toBatchNumber(batch.batchNumber) !== targetBatchNo) return batch;
    matched = true;
    const status = getExpiryStatus(batch.expiryDate, referenceDate);
    if (!status.isExpired) {
      throw new Error(`${normalized.name} (${batch.batchLabel}) is not expired.`);
    }
    const available = toNumber(batch.quantity);
    if (qtyToReturn > available) {
      throw new Error(`Return quantity (${qtyToReturn}) exceeds expired stock (${available}) for ${normalized.name} (${batch.batchLabel}).`);
    }
    const unitCost = toNumber(batch.purchaseCost ?? normalized.cost);
    deductedLine = {
      medicineId: normalized.id,
      medicineName: normalized.name,
      batchNumber: batch.batchNumber,
      batchLabel: batch.batchLabel || formatBatchLabel(batch.batchNumber),
      expiryDate: batch.expiryDate,
      quantity: qtyToReturn,
      previousBatchStock: available,
      newBatchStock: available - qtyToReturn,
      unitCost,
      totalCost: Number((qtyToReturn * unitCost).toFixed(2)),
    };
    return {
      ...batch,
      quantity: available - qtyToReturn,
    };
  });

  if (!matched || !deductedLine) {
    throw new Error(`Batch ${targetBatchNo} not found on ${normalized.name}.`);
  }

  const nextMedicine = normalizeMedicineRecord({
    ...normalized,
    batches: nextBatches,
    stock: getMedicineTotalStock({ batches: nextBatches }),
  });

  return {
    medicine: nextMedicine,
    deductedLine,
  };
};