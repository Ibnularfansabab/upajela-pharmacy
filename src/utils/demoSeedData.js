import { formatDateOnly } from './dateUtils.js';
import { rebuildCustomerHistoryTimeline, summarizeCustomerBalances } from './customerHistory.js';
import { rebuildCompanyTransactionTimeline, summarizeCompanyBalances } from './companyHistory.js';
import { isFirebaseConfigured } from '../lib/firebase.js';
import { writeLocalAndNotify } from '../lib/firestoreStore.js';
import { upsertMany as upsertMedicines } from '../lib/repositories/medicinesRepo.js';
import { upsertMany as upsertCompanies } from '../lib/repositories/companiesRepo.js';
import { upsertMany as upsertCustomers } from '../lib/repositories/customersRepo.js';
import { upsertMany as upsertTransactions } from '../lib/repositories/transactionsRepo.js';
import { upsertMany as upsertReturns } from '../lib/repositories/returnsRepo.js';
import { setShopBalance as persistShopBalance } from '../lib/repositories/shopBalanceRepo.js';

export function buildDemoSeedData(referenceDate = new Date()) {
  const today = formatDateOnly(referenceDate);
  const nowIso = referenceDate.toISOString();
  const daysAgoIso = (days) => new Date(referenceDate.getTime() - days * 86400000).toISOString();
  const daysAgoDate = (days) => formatDateOnly(new Date(referenceDate.getTime() - days * 86400000));
  const daysFromNowDate = (days) => formatDateOnly(new Date(referenceDate.getTime() + days * 86400000));

  const medicines = [
    {
      id: 'MED-101',
      name: 'Renamycin LA',
      companyName: 'ACI Animal Health',
      genericName: 'Oxytetracycline 20%',
      category: 'Injection',
      animalType: 'Cattle',
      price: 140,
      cost: 105,
      stock: 28,
      location: 'North Rack 1',
      tabletsPerStrip: 1,
      description: 'Long-acting broad-spectrum antibiotic for cattle and goats.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 28,
          purchaseCost: 105,
          sellingPrice: 140,
          location: 'North Rack 1',
          expiryDate: daysFromNowDate(240),
          stockInDate: daysAgoIso(5),
          purchaseDate: daysAgoIso(5),
          notes: 'Initial stock from ACI Animal Health',
        },
      ],
    },
    {
      id: 'MED-102',
      name: 'ACI-Vit Plus',
      companyName: 'ACI Animal Health',
      genericName: 'Multivitamin & Minerals',
      category: 'Oral Powder',
      animalType: 'Poultry',
      price: 220,
      cost: 170,
      stock: 9,
      location: 'North Rack 2',
      tabletsPerStrip: 1,
      description: 'Poultry growth & immunity booster powder (100g sachet).',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 9,
          purchaseCost: 170,
          sellingPrice: 220,
          location: 'North Rack 2',
          expiryDate: daysFromNowDate(45),
          stockInDate: daysAgoIso(10),
          purchaseDate: daysAgoIso(10),
          notes: 'Low stock — reorder soon',
        },
      ],
    },
    {
      id: 'MED-103',
      name: 'Cal-D-Vet',
      companyName: 'Renata Animal Health',
      genericName: 'Calcium + Vitamin D3',
      category: 'Oral Solution',
      animalType: 'Cattle',
      price: 320,
      cost: 250,
      stock: 18,
      location: 'South Rack 1',
      tabletsPerStrip: 1,
      description: 'Liquid calcium supplement for dairy cows (500ml bottle).',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 18,
          purchaseCost: 250,
          sellingPrice: 320,
          location: 'South Rack 1',
          expiryDate: daysFromNowDate(320),
          stockInDate: daysAgoIso(4),
          purchaseDate: daysAgoIso(4),
          notes: '',
        },
      ],
    },
    {
      id: 'MED-104',
      name: 'Renamox Bolus',
      companyName: 'Renata Animal Health',
      genericName: 'Amoxicillin Trihydrate',
      category: 'Bolus',
      animalType: 'Goat',
      price: 35,
      cost: 24,
      stock: 45,
      location: 'South Rack 2',
      tabletsPerStrip: 1,
      description: 'Veterinary antibiotic bolus for bacterial infections.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 45,
          purchaseCost: 24,
          sellingPrice: 35,
          location: 'South Rack 2',
          expiryDate: daysFromNowDate(210),
          stockInDate: daysAgoIso(20),
          purchaseDate: daysAgoIso(20),
          notes: 'Standard shelf stock',
        },
      ],
    },
    {
      id: 'MED-105',
      name: 'CeftriVet 1g',
      companyName: 'Square Pharmaceuticals',
      genericName: 'Ceftriaxone Sodium',
      category: 'Injection',
      animalType: 'Cattle',
      price: 120,
      cost: 85,
      stock: 22,
      location: 'East Rack 1',
      tabletsPerStrip: 1,
      description: '1g sterile vial for severe bacterial infections.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 22,
          purchaseCost: 85,
          sellingPrice: 120,
          location: 'East Rack 1',
          expiryDate: daysFromNowDate(365),
          stockInDate: daysAgoIso(2),
          purchaseDate: daysAgoIso(2),
          notes: '',
        },
      ],
    },
    {
      id: 'MED-106',
      name: 'Napa Extend',
      companyName: 'Square Pharmaceuticals',
      genericName: 'Paracetamol 665mg',
      category: 'Tablet',
      animalType: 'Other',
      price: 10,
      cost: 7,
      stock: 120,
      location: 'East Rack 2',
      tabletsPerStrip: 10,
      description: 'Extended-release analgesic and antipyretic tablet.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 120,
          purchaseCost: 7,
          sellingPrice: 10,
          location: 'East Rack 2',
          expiryDate: daysFromNowDate(290),
          stockInDate: daysAgoIso(7),
          purchaseDate: daysAgoIso(7),
          notes: '',
        },
      ],
    },
    {
      id: 'MED-107',
      name: 'Seclo 20',
      companyName: 'Incepta Pharmaceuticals',
      genericName: 'Omeprazole 20mg',
      category: 'Capsule',
      animalType: 'Other',
      price: 8,
      cost: 5.5,
      stock: 80,
      location: 'West Rack 1',
      tabletsPerStrip: 10,
      description: 'Proton pump inhibitor for gastric acidity.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 80,
          purchaseCost: 5.5,
          sellingPrice: 8,
          location: 'West Rack 1',
          expiryDate: daysFromNowDate(310),
          stockInDate: daysAgoIso(6),
          purchaseDate: daysAgoIso(6),
          notes: '',
        },
      ],
    },
    {
      id: 'MED-108',
      name: 'Ivermectin 1%',
      companyName: 'Opsonin Pharma',
      genericName: 'Ivermectin',
      category: 'Injection',
      animalType: 'Buffalo',
      price: 160,
      cost: 120,
      stock: 11,
      location: 'West Rack 2',
      tabletsPerStrip: 1,
      description: 'Antiparasitic injection for internal & external parasites.',
      batches: [
        {
          id: 'batch-1',
          batchNumber: 1,
          batchLabel: 'Batch 1',
          quantity: 3,
          purchaseCost: 115,
          sellingPrice: 160,
          location: 'West Rack 2',
          expiryDate: daysFromNowDate(60),
          stockInDate: daysAgoIso(90),
          purchaseDate: daysAgoIso(90),
          notes: 'Earlier batch',
        },
        {
          id: 'batch-2',
          batchNumber: 2,
          batchLabel: 'Batch 2',
          quantity: 8,
          purchaseCost: 120,
          sellingPrice: 160,
          location: 'West Rack 2',
          expiryDate: daysFromNowDate(420),
          stockInDate: daysAgoIso(3),
          purchaseDate: daysAgoIso(3),
          notes: 'Restock batch',
        },
      ],
    },
  ];

  const makeCompany = (id, name, contact, address, rawHistory) => {
    const timeline = rebuildCompanyTransactionTimeline(rawHistory);
    const summary = summarizeCompanyBalances(timeline);
    return {
      id,
      name,
      contact,
      address,
      totalPurchaseAmount: summary.totalPurchaseAmount,
      amountPaid: summary.amountPaid,
      dueAmount: summary.dueAmount,
      transactionHistory: summary.transactionHistory,
    };
  };

  const companies = [
    makeCompany('COMP-201', 'ACI Animal Health', '01711-112233', 'Bogra Depot', [
      {
        id: 'ctx-201-1',
        type: 'purchase',
        createdAt: daysAgoIso(5),
        date: daysAgoDate(5),
        products: [
          { name: 'Renamycin LA', quantity: 28 },
          { name: 'ACI-Vit Plus', quantity: 10 },
        ],
        totalAmount: 4640,
        amountPaid: 0,
        dueAmount: 4640,
      },
      {
        id: 'ctx-201-2',
        type: 'payment',
        createdAt: nowIso,
        date: today,
        amount: 1500,
        paymentMethod: 'bKash',
        note: 'ACI-BK-104',
      },
    ]),
    makeCompany('COMP-202', 'Renata Animal Health', '01712-445566', 'Sherpur Road, Bogra', [
      {
        id: 'ctx-202-1',
        type: 'purchase',
        createdAt: daysAgoIso(4),
        date: daysAgoDate(4),
        products: [
          { name: 'Cal-D-Vet', quantity: 20 },
          { name: 'Renamox Bolus', quantity: 50 },
        ],
        totalAmount: 6200,
        amountPaid: 0,
        dueAmount: 6200,
      },
      {
        id: 'ctx-202-2',
        type: 'payment',
        createdAt: nowIso,
        date: today,
        amount: 2200,
        paymentMethod: 'Bank Transfer',
        note: 'DBBL-8821',
      },
    ]),
    makeCompany('COMP-203', 'Square Pharmaceuticals', '01713-778899', 'Bogra Regional Office', [
      {
        id: 'ctx-203-1',
        type: 'purchase',
        createdAt: daysAgoIso(2),
        date: daysAgoDate(2),
        products: [
          { name: 'CeftriVet 1g', quantity: 22 },
          { name: 'Napa Extend', quantity: 140 },
        ],
        totalAmount: 2850,
        amountPaid: 0,
        dueAmount: 2850,
      },
      {
        id: 'ctx-203-2',
        type: 'payment',
        createdAt: nowIso,
        date: today,
        amount: 1000,
        paymentMethod: 'Cash',
        note: 'Counter cash voucher',
      },
    ]),
    makeCompany('COMP-204', 'Incepta Pharmaceuticals', '01714-223344', 'Satmatha, Bogra', [
      {
        id: 'ctx-204-1',
        type: 'purchase',
        createdAt: daysAgoIso(6),
        date: daysAgoDate(6),
        products: [{ name: 'Seclo 20', quantity: 100 }],
        totalAmount: 550,
        amountPaid: 0,
        dueAmount: 550,
      },
      {
        id: 'ctx-204-2',
        type: 'payment',
        createdAt: nowIso,
        date: today,
        amount: 550,
        paymentMethod: 'Nagad',
        note: 'Settled in full',
      },
    ]),
    makeCompany('COMP-205', 'Opsonin Pharma', '01715-667788', 'Barishal / Bogra Depot', [
      {
        id: 'ctx-205-1',
        type: 'purchase',
        createdAt: daysAgoIso(3),
        date: daysAgoDate(3),
        products: [{ name: 'Ivermectin 1%', quantity: 8 }],
        totalAmount: 960,
        amountPaid: 0,
        dueAmount: 960,
      },
    ]),
  ];

  const makeCustomer = (id, name, phone, address, createdAt, rawHistory) => {
    const timeline = rebuildCustomerHistoryTimeline(rawHistory);
    const summary = summarizeCustomerBalances(timeline);
    return {
      id,
      name,
      phone,
      address,
      createdAt,
      totalPurchaseAmount: summary.totalPurchaseAmount,
      cashPaid: summary.cashPaid,
      dueAmount: summary.dueAmount,
      totalDue: summary.totalDue,
      dueEntries: timeline.map((e) => ({ ...e })),
      paymentHistory: summary.paymentHistory,
    };
  };

  const customers = [
    makeCustomer('CUST-301', 'Rahim Uddin', '01711334455', 'Sherpur Bazar, Bogra', nowIso, [
      {
        id: 'ch-301-1',
        type: 'sale',
        createdAt: nowIso,
        purchaseDate: nowIso,
        invoiceNumber: 'TX-9001',
        products: [
          { medicineId: 'MED-101', name: 'Renamycin LA', batchNumber: 1, quantity: 3, price: 140 },
          { medicineId: 'MED-106', name: 'Napa Extend', batchNumber: 1, quantity: 20, price: 10 },
        ],
        totalPurchaseAmount: 620,
        cashPaid: 400,
      },
    ]),
    makeCustomer('CUST-302', 'Karim Dairy Farm', '01819556677', 'Mirzapur, Sherpur', daysAgoIso(20), [
      {
        id: 'ch-302-1',
        type: 'sale',
        createdAt: daysAgoIso(20),
        purchaseDate: daysAgoIso(20),
        invoiceNumber: 'TX-8940',
        products: [
          { medicineId: 'MED-103', name: 'Cal-D-Vet', batchNumber: 1, quantity: 5, price: 320 },
          { medicineId: 'MED-104', name: 'Renamox Bolus', batchNumber: 1, quantity: 10, price: 35 },
        ],
        totalPurchaseAmount: 1950,
        cashPaid: 750,
      },
    ]),
    makeCustomer('CUST-303', 'Mizan Poultry', '01912778899', 'Garidaha, Bogra', daysAgoIso(35), [
      {
        id: 'ch-303-1',
        type: 'sale',
        createdAt: daysAgoIso(35),
        purchaseDate: daysAgoIso(35),
        invoiceNumber: 'TX-8812',
        products: [
          { medicineId: 'MED-102', name: 'ACI-Vit Plus', batchNumber: 1, quantity: 6, price: 220 },
        ],
        totalPurchaseAmount: 1320,
        cashPaid: 500,
      },
      {
        id: 'ch-303-2',
        type: 'payment',
        createdAt: nowIso,
        paymentDate: today,
        invoiceNumber: 'TX-8812',
        paymentAmount: 300,
      },
    ]),
    makeCustomer('CUST-304', 'Salam Mia', '01755990011', 'Khamarkandi, Sherpur', nowIso, [
      {
        id: 'ch-304-1',
        type: 'sale',
        createdAt: nowIso,
        purchaseDate: nowIso,
        invoiceNumber: 'TX-9002',
        products: [
          { medicineId: 'MED-105', name: 'CeftriVet 1g', batchNumber: 1, quantity: 4, price: 120 },
          { medicineId: 'MED-107', name: 'Seclo 20', batchNumber: 1, quantity: 20, price: 8 },
        ],
        totalPurchaseAmount: 640,
        cashPaid: 640,
      },
    ]),
  ];

  const transactions = [
    {
      id: 'TX-9002',
      timestamp: nowIso,
      salesperson: 'Upazila (Admin)',
      items: [
        { id: 'MED-105-1', medicineId: 'MED-105', name: 'CeftriVet 1g', category: 'Injection', batchNumber: 1, batchNo: 'Batch 1', quantity: 4, price: 120, cost: 85, location: 'East Rack 1' },
        { id: 'MED-107-1', medicineId: 'MED-107', name: 'Seclo 20', category: 'Capsule', batchNumber: 1, batchNo: 'Batch 1', quantity: 20, price: 8, cost: 5.5, location: 'West Rack 1', strips: 2, looseTablets: 0, totalTablets: 20, tabletsPerStrip: 10 },
      ],
      subtotal: 640,
      discount: 0,
      total: 640,
      cashReceived: 640,
      changeGiven: 0,
      customer: { id: 'CUST-304', name: 'Salam Mia', phone: '01755990011' },
      paymentType: 'cash',
    },
    {
      id: 'TX-9001',
      timestamp: nowIso,
      salesperson: 'Assistant',
      items: [
        { id: 'MED-101-1', medicineId: 'MED-101', name: 'Renamycin LA', category: 'Injection', batchNumber: 1, batchNo: 'Batch 1', quantity: 3, price: 140, cost: 105, location: 'North Rack 1' },
        { id: 'MED-106-1', medicineId: 'MED-106', name: 'Napa Extend', category: 'Tablet', batchNumber: 1, batchNo: 'Batch 1', quantity: 20, price: 10, cost: 7, location: 'East Rack 2', strips: 2, looseTablets: 0, totalTablets: 20, tabletsPerStrip: 10 },
      ],
      subtotal: 620,
      discount: 0,
      total: 620,
      cashReceived: 400,
      changeGiven: 0,
      customer: { id: 'CUST-301', name: 'Rahim Uddin', phone: '01711334455' },
      paymentType: 'partial',
    },
    {
      id: 'TX-8940',
      timestamp: daysAgoIso(20),
      salesperson: 'Upazila (Admin)',
      items: [
        { id: 'MED-103-1', medicineId: 'MED-103', name: 'Cal-D-Vet', category: 'Oral Solution', batchNumber: 1, batchNo: 'Batch 1', quantity: 5, price: 320, cost: 250, location: 'South Rack 1' },
        { id: 'MED-104-1', medicineId: 'MED-104', name: 'Renamox Bolus', category: 'Bolus', batchNumber: 1, batchNo: 'Batch 1', quantity: 10, price: 35, cost: 24, location: 'South Rack 2' },
      ],
      subtotal: 1950,
      discount: 0,
      total: 1950,
      cashReceived: 750,
      changeGiven: 0,
      customer: { id: 'CUST-302', name: 'Karim Dairy Farm', phone: '01819556677' },
      paymentType: 'partial',
    },
    {
      id: 'TX-8812',
      timestamp: daysAgoIso(35),
      salesperson: 'Assistant',
      items: [
        { id: 'MED-102-1', medicineId: 'MED-102', name: 'ACI-Vit Plus', category: 'Oral Powder', batchNumber: 1, batchNo: 'Batch 1', quantity: 6, price: 220, cost: 170, location: 'North Rack 2' },
      ],
      subtotal: 1320,
      discount: 0,
      total: 1320,
      cashReceived: 500,
      changeGiven: 0,
      customer: { id: 'CUST-303', name: 'Mizan Poultry', phone: '01912778899' },
      paymentType: 'partial',
    },
  ];

  const returns = [
    {
      id: 'RET-9001',
      returnDate: nowIso,
      originalInvoiceId: 'TX-9002',
      customerId: 'CUST-304',
      customerName: 'Salam Mia',
      medicineId: 'MED-107',
      medicineName: 'Seclo 20',
      batchNumber: 1,
      batchLabel: 'Batch 1',
      returnQuantity: 5,
      reason: 'changed_mind',
      refundAmount: 40,
      dueAdjustment: 0,
      cashRefund: 40,
      refundType: 'cash',
      processedBy: 'Admin',
      status: 'completed',
    },
  ];

  // Cash collected from customers (400 + 750 + 500 + 300 + 640) - cash refund (40)
  const shopBalance = 2550;

  return {
    medicines,
    companies,
    customers,
    transactions,
    returns,
    shopBalance,
  };
}

export function seedLocalDemoDataIfEmpty() {
  try {
    if (localStorage.getItem('shabab_demo_seeded') === 'true') return false;
    const hasExisting = ['shabab_medicines', 'shabab_companies', 'shabab_customers', 'shabab_transactions']
      .some((key) => {
        const raw = localStorage.getItem(key);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0;
      });
    if (hasExisting) {
      localStorage.setItem('shabab_demo_seeded', 'true');
      return false;
    }

    const demo = buildDemoSeedData();
    localStorage.setItem('shabab_medicines', JSON.stringify(demo.medicines));
    localStorage.setItem('shabab_companies', JSON.stringify(demo.companies));
    localStorage.setItem('shabab_customers', JSON.stringify(demo.customers));
    localStorage.setItem('shabab_transactions', JSON.stringify(demo.transactions));
    localStorage.setItem('shabab_returns', JSON.stringify(demo.returns));
    localStorage.setItem('shabab_shop_balance', JSON.stringify({ id: 'shop_balance', value: demo.shopBalance }));
    localStorage.setItem('shabab_demo_seeded', 'true');
    return true;
  } catch {
    return false;
  }
}

export async function pushDemoData() {
  const demo = buildDemoSeedData();

  if (!isFirebaseConfigured) {
    writeLocalAndNotify('shabab_medicines', demo.medicines);
    writeLocalAndNotify('shabab_companies', demo.companies);
    writeLocalAndNotify('shabab_customers', demo.customers);
    writeLocalAndNotify('shabab_transactions', demo.transactions);
    writeLocalAndNotify('shabab_returns', demo.returns);
    writeLocalAndNotify('shabab_shop_balance', { id: 'shop_balance', value: demo.shopBalance });
    localStorage.setItem('shabab_demo_seeded', 'true');
    return demo;
  }

  await Promise.all([
    upsertMedicines(demo.medicines),
    upsertCompanies(demo.companies),
    upsertCustomers(demo.customers),
    upsertTransactions(demo.transactions),
    upsertReturns(demo.returns),
    persistShopBalance(demo.shopBalance),
  ]);
  return demo;
}
