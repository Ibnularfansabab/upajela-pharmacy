const getHistoryTimestamp = (entry) => {
  return entry.createdAt || entry.date || entry.paymentDate || new Date().toISOString();
};

const toAmount = (value) => Number(value || 0);

export const rebuildCompanyTransactionTimeline = (history = []) => {
  const orderedHistory = [...history].sort(
    (a, b) => new Date(getHistoryTimestamp(a)).getTime() - new Date(getHistoryTimestamp(b)).getTime()
  );

  let runningPayable = 0;
  let runningReturnCredit = 0;

  return orderedHistory.map((entry) => {
    const timestamp = getHistoryTimestamp(entry);

    if (entry.type === 'expiry_return') {
      const creditAmount = toAmount(entry.totalAmount ?? entry.creditAmount);
      runningReturnCredit = Number((runningReturnCredit + creditAmount).toFixed(2));

      return {
        ...entry,
        type: 'expiry_return',
        createdAt: timestamp,
        date: entry.date || timestamp,
        totalAmount: creditAmount,
        creditAmount,
        remainingReturnCredit: runningReturnCredit,
        totalOutstandingDue: Number(runningPayable.toFixed(2)),
        remainingDue: Number(runningPayable.toFixed(2)),
      };
    }

    if (entry.type === 'credit_adjustment') {
      const requested = toAmount(entry.amount ?? entry.creditAmount);
      const applied = Number(Math.min(runningReturnCredit, runningPayable, Math.max(0, requested)).toFixed(2));
      const previousDue = Number(runningPayable.toFixed(2));
      runningReturnCredit = Number(Math.max(0, runningReturnCredit - applied).toFixed(2));
      runningPayable = Number(Math.max(0, runningPayable - applied).toFixed(2));

      return {
        ...entry,
        type: 'credit_adjustment',
        createdAt: timestamp,
        date: entry.date || timestamp,
        amount: applied,
        previousDue,
        remainingDue: runningPayable,
        remainingReturnCredit: runningReturnCredit,
        totalOutstandingDue: runningPayable,
      };
    }

    if (entry.type === 'purchase') {
      const totalAmount = toAmount(entry.totalAmount);
      const requestedCredit = toAmount(entry.creditUsed);
      const creditUsed = Number(Math.min(runningReturnCredit, Math.max(0, requestedCredit)).toFixed(2));
      const amountPaid = toAmount(entry.amountPaid);
      const dueCreated = toAmount(entry.dueAmount ?? Math.max(0, totalAmount - creditUsed - amountPaid));

      runningReturnCredit = Number(Math.max(0, runningReturnCredit - creditUsed).toFixed(2));
      runningPayable = Number((runningPayable + dueCreated).toFixed(2));

      return {
        ...entry,
        type: 'purchase',
        createdAt: timestamp,
        date: entry.date || timestamp,
        totalAmount,
        creditUsed,
        amountPaid,
        dueAmount: dueCreated,
        remainingReturnCredit: runningReturnCredit,
        totalOutstandingDue: runningPayable,
        remainingDue: runningPayable
      };
    }

    const paymentAmount = toAmount(entry.amount ?? entry.paymentAmount);
    const previousDue = Number(runningPayable.toFixed(2));
    const remainingDue = Number(Math.max(0, previousDue - paymentAmount).toFixed(2));

    runningPayable = remainingDue;

    return {
      ...entry,
      type: 'payment',
      createdAt: timestamp,
      date: entry.date || timestamp,
      paymentDate: entry.paymentDate || timestamp,
      amount: paymentAmount,
      previousDue,
      remainingDue,
      remainingReturnCredit: runningReturnCredit,
      totalOutstandingDue: remainingDue
    };
  });
};

export const summarizeCompanyBalances = (history = []) => {
  const orderedHistory = rebuildCompanyTransactionTimeline(history);
  let totalPurchaseAmount = 0;
  let amountPaid = 0;
  let dueAmount = 0;
  let returnCredit = 0;

  for (const entry of orderedHistory) {
    if (entry.type === 'expiry_return') {
      returnCredit = Number(entry.remainingReturnCredit ?? (returnCredit + toAmount(entry.totalAmount)));
      dueAmount = Number(entry.totalOutstandingDue ?? dueAmount);
    } else if (entry.type === 'credit_adjustment') {
      dueAmount = Number(entry.remainingDue ?? dueAmount);
      returnCredit = Number(entry.remainingReturnCredit ?? returnCredit);
    } else if (entry.type === 'purchase') {
      totalPurchaseAmount = Number((totalPurchaseAmount + toAmount(entry.totalAmount)).toFixed(2));
      amountPaid = Number((amountPaid + toAmount(entry.amountPaid)).toFixed(2));
      dueAmount = Number(entry.totalOutstandingDue ?? dueAmount);
      returnCredit = Number(entry.remainingReturnCredit ?? returnCredit);
    } else if (entry.type === 'payment') {
      amountPaid = Number((amountPaid + toAmount(entry.amount)).toFixed(2));
      dueAmount = Number(entry.remainingDue ?? dueAmount);
      returnCredit = Number(entry.remainingReturnCredit ?? returnCredit);
    }
  }

  return {
    transactionHistory: orderedHistory,
    totalPurchaseAmount,
    amountPaid,
    dueAmount,
    returnCredit
  };
};