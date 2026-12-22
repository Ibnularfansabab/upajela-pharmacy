import React, { useState } from 'react';
import './Dashboard.css';
import ConfirmDialog from './ConfirmDialog';
import { getMedicineTotalStock, getMedicineExpirySummary } from '../utils/inventoryBatchUtils';

export default function Dashboard({ medicines, transactions, currentRole, setActiveTab, setInventoryFilter, onLoadDemoData, t }) {
  const [showDemoConfirm, setShowDemoConfirm] = useState(false);
  const [expiryAlertTab, setExpiryAlertTab] = useState('all'); // 'all' | 'high_risk' | 'expired'

  const safeTransactions = Array.isArray(transactions) ? transactions : [];
  const safeMedicines = Array.isArray(medicines) ? medicines : [];

  const totalItems = safeMedicines.length;

  const lowStockMedicines = safeMedicines.filter(m => getMedicineTotalStock(m) < 15);
  const lowStockCount = lowStockMedicines.length;

  const expiryAlerts = safeMedicines
    .map((m) => ({ medicine: m, summary: getMedicineExpirySummary(m) }))
    .filter(({ summary }) => summary.hasAnyAlert);
  const allExpiryAlertBatches = expiryAlerts
    .flatMap(({ medicine, summary }) => ([
      ...summary.expiredBatches.map((b) => ({ medicine, batch: b, kind: 'expired' })),
      ...summary.highRiskBatches.map((b) => ({ medicine, batch: b, kind: 'high_risk' })),
    ]))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'expired' ? -1 : 1;
      return (a.batch.expiryStatus?.daysLeft ?? 9999) - (b.batch.expiryStatus?.daysLeft ?? 9999);
    });
  const visibleExpiryAlertBatches = allExpiryAlertBatches.filter((entry) => (
    expiryAlertTab === 'all' || entry.kind === expiryAlertTab
  ));
  const highRiskExpiryCount = expiryAlerts.filter(({ summary }) => summary.isHighRisk).length;
  const expiredMedicinesCount = expiryAlerts.filter(({ summary }) => summary.hasExpiredStock).length;
  const totalExpiryAlertCount = expiryAlerts.length;

  // Sales by Category (general inventory statistics - safe for all roles)
  const categorySales = {};
  safeTransactions.forEach(tx => {
    const items = Array.isArray(tx.items) ? tx.items : [];
    items.forEach(item => {
      const med = safeMedicines.find(m => m.id === (item.medicineId || item.id));
      const cat = med?.category || item.category || 'Other';
      categorySales[cat] = (categorySales[cat] || 0) + (item.price * item.quantity);
    });
  });

  const categories = Object.keys(categorySales);
  const salesValues = Object.values(categorySales);
  const maxSalesValue = Math.max(...salesValues, 100);

  return (
    <div className="page-container fade-in">
      <div className="dashboard-welcome" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
        <div>
          <h2>{t.dashboard.welcomeAdmin}</h2>
          <p className="welcome-text">{t.dashboard.intro}</p>
        </div>
        {currentRole === 'Admin' && onLoadDemoData && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowDemoConfirm(true)}
          >
            🌱 Load Demo Data
          </button>
        )}
      </div>

      {/* KPI Cards Grid */}
      <div className="kpi-grid">
        <div className="glass-card kpi-card">
          <div className="kpi-icon items-icon">📦</div>
          <div className="kpi-data">
            <span className="kpi-title">{t.dashboard.items}</span>
            <h3 className="kpi-value">{totalItems}</h3>
            <span className="kpi-subtext" style={{cursor: 'pointer'}} onClick={() => setActiveTab('inventory')}>
              {t.dashboard.browseInventory}
            </span>
          </div>
        </div>

        <div 
          className="glass-card kpi-card warning-border clickable-kpi"
          onClick={() => {
            setInventoryFilter('Low Stock');
            setActiveTab('inventory');
          }}
          title="Click to view low stock medicines"
        >
          <div className="kpi-icon warning-icon">⚠️</div>
          <div className="kpi-data">
            <span className="kpi-title">{t.dashboard.lowStock}</span>
            <h3 className="kpi-value text-warning">{lowStockCount}</h3>
            <span className="kpi-subtext">{t.dashboard.lowStockSubtext}</span>
          </div>
        </div>

        <div
          className="glass-card kpi-card danger-border clickable-kpi"
          onClick={() => {
            document.getElementById('dashboard-expiry-alerts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          title="Click to jump to Expiry Alert section"
        >
          <div className="kpi-icon danger-icon">⏳</div>
          <div className="kpi-data">
            <span className="kpi-title">Expiry Alert (≤ 3 Months)</span>
            <h3 className="kpi-value text-danger">{totalExpiryAlertCount}</h3>
            <span className="kpi-subtext">
              {highRiskExpiryCount} High Risk &bull; {expiredMedicinesCount} Expired
            </span>
          </div>
        </div>
      </div>

      <div className="dashboard-layouts-grid">
        {/* Main Panel */}
        <div className="glass-card dashboard-chart-section">
          {currentRole === 'Admin' ? (
            <>
              <h3>{t.dashboard.salesByCategory}</h3>
              <p className="section-description">{t.dashboard.salesByCategoryDesc}</p>
              
              {categories.length > 0 ? (() => {
                const chartWidth = Math.max(500, categories.length * 64 + 80);
                const barWidth = 36;
                const spacing = (chartWidth - 90) / categories.length;
                return (
                <div className="chart-wrapper" style={{ overflowX: 'auto' }}>
                  <svg className="bar-chart-svg" viewBox={`0 0 ${chartWidth} 200`} style={{ minWidth: `${chartWidth}px` }}>
                    {/* Grid lines */}
                    <line x1="40" y1="20" x2={chartWidth - 20} y2="20" stroke="rgba(255,255,255,0.05)" />
                    <line x1="40" y1="70" x2={chartWidth - 20} y2="70" stroke="rgba(255,255,255,0.05)" />
                    <line x1="40" y1="120" x2={chartWidth - 20} y2="120" stroke="rgba(255,255,255,0.05)" />
                    <line x1="40" y1="160" x2={chartWidth - 20} y2="160" stroke="rgba(255,255,255,0.1)" />

                    {/* Bars */}
                    {categories.map((cat, idx) => {
                      const x = 55 + idx * spacing + (spacing - barWidth) / 2;
                      const value = categorySales[cat];
                      const barHeight = (value / maxSalesValue) * 130;
                      const y = 160 - barHeight;

                      return (
                        <g key={cat} className="chart-bar-group">
                          <rect
                            x={x}
                            y={y}
                            width={barWidth}
                            height={barHeight}
                            rx="4"
                            fill="url(#barGradient)"
                            className="chart-rect"
                          />
                          {/* Value label */}
                          <text
                            x={x + barWidth / 2}
                            y={y - 8}
                            textAnchor="middle"
                            fill="var(--text-primary)"
                            fontSize="10"
                            fontWeight="600"
                          >
                            ৳{value.toFixed(0)}
                          </text>
                          {/* X axis Label */}
                          <text
                            x={x + barWidth / 2}
                            y="178"
                            textAnchor="middle"
                            fill="var(--text-secondary)"
                            fontSize="10"
                          >
                            {cat.length > 10 ? `${cat.slice(0, 9)}…` : cat}
                          </text>
                        </g>
                      );
                    })}

                    <defs>
                      <linearGradient id="barGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                        <stop offset="0%" stopColor="var(--accent-hover)" />
                        <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.4" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>
                );
              })() : (
                <div className="empty-chart">
                  <span>{t.dashboard.noData}</span>
                </div>
              )}
            </>
          ) : (
            <div className="staff-action-box">
              <h3>{t.dashboard.quickPos}</h3>
              <p>{t.dashboard.quickPosDesc}</p>
              <button className="btn btn-primary" onClick={() => setActiveTab('pos')}>
                {t.dashboard.launchPos}
              </button>
            </div>
          )}
        </div>

        {/* Alerts & Warnings Panel */}
        <div className="glass-card dashboard-alerts-section">
          <h3>{t.dashboard.urgentAlerts}</h3>
          <p className="section-description">High-risk medicines (≤ 3 months expiry left), expired stock, and low stock items.</p>
          
          <div className="alerts-list">
            {expiryAlerts.map(({ medicine: m, summary }) => {
              const targetBatch = summary.expiredBatches[0] || summary.highRiskBatches[0];
              return (
                <div key={`exp-${m.id}`} className={`alert-item ${summary.hasExpiredStock ? 'danger-item' : 'warning-item'}`}>
                  <span className="alert-icon">{summary.hasExpiredStock ? '🚨' : '⏳'}</span>
                  <div className="alert-info">
                    <h4>
                      {m.name}{' '}
                      <span
                        className={`badge ${summary.hasExpiredStock ? 'badge-danger' : 'badge-warning'}`}
                        style={{ marginLeft: '6px', fontSize: '10px' }}
                      >
                        {summary.hasExpiredStock ? 'EXPIRED' : 'HIGH RISK (≤ 3M)'}
                      </span>
                    </h4>
                    <p className={`alert-desc ${summary.hasExpiredStock ? 'text-danger' : 'text-warning'}`}>
                      {m.companyName || '-'} &bull; {targetBatch?.batchLabel || 'Batch'} &bull; Exp: {targetBatch?.expiryDate || '-'}
                      {summary.hasExpiredStock
                        ? ` (${summary.expiredStockCount} expired units — return in Company Panel)`
                        : ` (${summary.nearestStatus?.daysLeft ?? 0} days left • ${summary.highRiskStockCount} units)`}
                    </p>
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      if (summary.hasExpiredStock) {
                        setActiveTab('companies');
                      } else {
                        document.getElementById('dashboard-expiry-alerts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }
                    }}
                  >
                    {summary.hasExpiredStock ? 'Return' : 'View'}
                  </button>
                </div>
              );
            })}

            {lowStockMedicines.map(m => (
              <div key={m.id} className="alert-item warning-item">
                <span className="alert-icon">⚠️</span>
                <div className="alert-info">
                  <h4>{m.name} {m.genericName ? <span className="alert-generic">({m.genericName})</span> : null}</h4>
                  <p className="alert-desc text-warning">{t.dashboard.lowStockText.replace('{count}', m.stock)}</p>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => setActiveTab('inventory')}>
                  {t.dashboard.restock}
                </button>
              </div>
            ))}

            {lowStockCount === 0 && totalExpiryAlertCount === 0 && (
              <div className="all-clear">
                <span className="clear-icon">✅</span>
                <h4>{t.dashboard.allClear}</h4>
                <p>{t.dashboard.allClearDesc}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Dedicated Expiry Alert Section (Dashboard Only) */}
      <div id="dashboard-expiry-alerts" className={`glass-card dashboard-expiry-panel ${expiredMedicinesCount > 0 ? 'has-expired' : ''}`}>
        <div className="dashboard-expiry-header">
          <div>
            <h3>⏳ Expiry Alert Section</h3>
            <p className="section-description" style={{ marginBottom: 0 }}>
              Medicines with <strong>≤ 3 months</strong> expiry left are marked <strong>HIGH RISK</strong>. Expired stock can be returned in Company Panel.
            </p>
          </div>
          <div className="dashboard-expiry-tabs">
            <button
              type="button"
              className={`btn btn-sm ${expiryAlertTab === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setExpiryAlertTab('all')}
            >
              All ({allExpiryAlertBatches.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${expiryAlertTab === 'high_risk' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setExpiryAlertTab('high_risk')}
            >
              High Risk ≤ 3M ({allExpiryAlertBatches.filter((e) => e.kind === 'high_risk').length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${expiryAlertTab === 'expired' ? 'btn-danger' : 'btn-secondary'}`}
              onClick={() => setExpiryAlertTab('expired')}
            >
              Expired ({allExpiryAlertBatches.filter((e) => e.kind === 'expired').length})
            </button>
            {expiredMedicinesCount > 0 && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setActiveTab('companies')}
              >
                ↩️ Return Expired in Company Panel
              </button>
            )}
          </div>
        </div>

        {visibleExpiryAlertBatches.length === 0 ? (
          <div className="all-clear" style={{ padding: '24px 12px' }}>
            <span className="clear-icon">✅</span>
            <h4>No Expiry Alerts</h4>
            <p style={{ margin: 0 }}>No expired or high-risk (≤ 3 months) medicine batches right now.</p>
          </div>
        ) : (
          <div className="dashboard-expiry-grid">
            {visibleExpiryAlertBatches.map(({ medicine, batch, kind }) => (
              <div
                key={`dash-exp-${medicine.id}-${batch.batchNumber}`}
                className={`dashboard-expiry-item ${kind === 'expired' ? 'is-expired' : 'is-high-risk'}`}
              >
                <div>
                  <div className="dashboard-expiry-title">
                    <strong>{medicine.name}</strong>
                    <span className={`badge ${kind === 'expired' ? 'badge-danger' : 'badge-warning'}`}>
                      {kind === 'expired' ? 'EXPIRED' : 'HIGH RISK (≤ 3M)'}
                    </span>
                  </div>
                  <div className="dashboard-expiry-meta">
                    {medicine.companyName || '-'} &bull; {batch.batchLabel} &bull; Exp: <strong>{batch.expiryDate}</strong>
                    {' · '}
                    {kind === 'expired'
                      ? `Expired ${Math.abs(batch.expiryStatus?.daysLeft || 0)}d ago`
                      : `${batch.expiryStatus?.daysLeft ?? 0}d left`}
                    {' · '}Stock: <strong>{batch.quantity}</strong>
                  </div>
                </div>
                {kind === 'expired' && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setActiveTab('companies')}
                  >
                    Return
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={showDemoConfirm}
        title="Load Demo Data"
        message="This will populate sample medicines, companies, customers, sales transactions, and returns. Continue?"
        confirmLabel="Load Demo Data"
        cancelLabel={t.common?.cancel || 'Cancel'}
        onConfirm={() => {
          setShowDemoConfirm(false);
          onLoadDemoData?.();
        }}
        onCancel={() => setShowDemoConfirm(false)}
        t={t}
      />
    </div>
  );
}
