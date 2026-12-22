const getHistoryTimestamp = (entry) => {
  return entry.createdAt || entry.purchaseDate || entry.paymentDate || new Date().toISOString();
};

const toAmount = (value) => Number(value || 0);

export const getOldestOutstandingDueDate = (history = []) => {
  const timeline = rebuildCustomerHistoryTimeline(history);
  const pendingDues = [];

  for (const entry of timeline) {
    if ((entry.type === 'sale' || entry.type === 'opening_due') && entry.dueCreated > 0) {
      pendingDues.push({
        invoiceNumber: entry.invoiceNumber || null,
        date: entry.purchaseDate || entry.createdAt,
        amount: entry.dueCreated,
      });
    } else if (entry.type === 'return') {
      const dueReduction = toAmount(entry.dueAdjustment ?? entry.totalPurchaseAmount ?? entry.refundAmount ?? 0);
      let remaining = dueReduction;
      if (entry.invoiceNumber && remaining > 0) {
        const match = pendingDues.find((d) => d.invoiceNumber === entry.invoiceNumber && d.amount > 0);
        if (match) {
          const take = Math.min(match.amount, remaining);
          match.amount = Number((match.amount - take).toFixed(2));
          remaining = Number((remaining - take).toFixed(2));
        }
      }
      while (remaining > 0 && pendingDues.length > 0) {
        if (pendingDues[0].amount <= 0) {
          pendingDues.shift();
          continue;
        }
        const take = Math.min(pendingDues[0].amount, remaining);
        pendingDues[0].amount = Number((pendingDues[0].amount - take).toFixed(2));
        remaining = Number((remaining - take).toFixed(2));
        if (pendingDues[0].amount <= 0) pendingDues.shift();
      }
    } else if (entry.type === 'payment') {
      let remaining = entry.paymentAmount;
      while (remaining > 0 && pendingDues.length > 0) {
        if (pendingDues[0].amount <= 0) {
          pendingDues.shift();
          continue;
        }
        if (pendingDues[0].amount <= remaining) {
          remaining = Number((remaining - pendingDues[0].amount).toFixed(2));
          pendingDues.shift();
        } else {
          pendingDues[0].amount = Number((pendingDues[0].amount - remaining).toFixed(2));
          remaining = 0;
        }
      }
    }
  }

  const firstActive = pendingDues.find((d) => d.amount > 0);
  return firstActive ? firstActive.date : null;
};

export const summarizeCustomerBalances = (history = []) => {
  const orderedHistory = rebuildCustomerHistoryTimeline(history);
  let cashPaid = 0;
  let dueAmount = 0;
  let totalPurchaseAmount = 0;

  for (const entry of orderedHistory) {
    if (entry.type === 'sale' || entry.type === 'opening_due') {
      totalPurchaseAmount = Number((totalPurchaseAmount + toAmount(entry.totalPurchaseAmount)).toFixed(2));
      cashPaid = Number((cashPaid + toAmount(entry.cashPaid)).toFixed(2));
      dueAmount = Number(entry.totalOutstandingDue ?? dueAmount);
    } else if (entry.type === 'return') {
      const returnAmount = toAmount(entry.totalPurchaseAmount ?? entry.refundAmount ?? 0);
      const cashRefund = toAmount(entry.cashRefund ?? entry.cashPaid ?? 0);
      totalPurchaseAmount = Number(Math.max(0, totalPurchaseAmount - returnAmount).toFixed(2));
      cashPaid = Number(Math.max(0, cashPaid - cashRefund).toFixed(2));
      dueAmount = Number(entry.totalOutstandingDue ?? dueAmount);
    } else if (entry.type === 'payment') {
      cashPaid = Number((cashPaid + toAmount(entry.paymentAmount)).toFixed(2));
      dueAmount = Number(entry.remainingDue ?? dueAmount);
    }
  }

  return {
    paymentHistory: orderedHistory,
    totalPurchaseAmount,
    cashPaid,
    dueAmount,
    totalDue: dueAmount
  };
};

export const rebuildCustomerHistoryTimeline = (history = []) => {
  const orderedHistory = [...history].sort(
    (a, b) => new Date(getHistoryTimestamp(a)).getTime() - new Date(getHistoryTimestamp(b)).getTime()
  );

  let runningDue = 0;

  return orderedHistory.map((entry) => {
    const timestamp = getHistoryTimestamp(entry);

    if (entry.type === 'sale' || entry.type === 'opening_due') {
      const totalPurchaseAmount = toAmount(entry.totalPurchaseAmount ?? entry.totalBill ?? entry.totalAmount);
      const cashPaid = entry.type === 'opening_due'
        ? 0
        : toAmount(entry.cashPaid ?? entry.cashAmount ?? entry.amountReceived);
      const calculatedDue = Number(Math.max(0, totalPurchaseAmount - cashPaid).toFixed(2));
      const dueCreated = Number.isFinite(calculatedDue) && calculatedDue >= 0
        ? calculatedDue
        : toAmount(entry.dueCreated ?? entry.dueAmount ?? entry.remainingDue ?? 0);

      runningDue = Number((runningDue + dueCreated).toFixed(2));

      return {
        ...entry,
        type: entry.type,
        createdAt: timestamp,
        purchaseDate: entry.purchaseDate || timestamp,
        totalPurchaseAmount,
        cashPaid,
        dueCreated,
        totalOutstandingDue: runningDue,
        remainingDue: runningDue
      };
    }

    if (entry.type === 'return') {
      const returnAmount = toAmount(entry.totalPurchaseAmount ?? entry.refundAmount ?? 0);
      const explicitDueAdj = entry.dueAdjustment !== undefined && entry.dueAdjustment !== null
        ? toAmount(entry.dueAdjustment)
        : Math.min(runningDue, returnAmount);
      const dueAdjusted = Number(Math.min(runningDue, Math.max(0, explicitDueAdj)).toFixed(2));
      const cashRefund = toAmount(entry.cashRefund ?? entry.cashPaid ?? Math.max(0, returnAmount - dueAdjusted));
      runningDue = Number(Math.max(0, runningDue - dueAdjusted).toFixed(2));

      return {
        ...entry,
        type: 'return',
        createdAt: timestamp,
        purchaseDate: entry.purchaseDate || timestamp,
        totalPurchaseAmount: returnAmount,
        dueAdjustment: dueAdjusted,
        cashRefund,
        cashPaid: cashRefund,
        dueCreated: 0,
        totalOutstandingDue: runningDue,
        remainingDue: runningDue
      };
    }

    const paymentAmount = toAmount(entry.paymentAmount ?? entry.amountReceived ?? entry.amount);
    const previousDue = Number(runningDue.toFixed(2));
    const remainingDue = Number(Math.max(0, previousDue - paymentAmount).toFixed(2));

    runningDue = remainingDue;

    return {
      ...entry,
      type: 'payment',
      createdAt: timestamp,
      paymentDate: entry.paymentDate || timestamp,
      paymentAmount,
      previousDue,
      remainingDue,
      totalOutstandingDue: remainingDue
    };
  });
};