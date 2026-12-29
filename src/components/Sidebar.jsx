import React from 'react';
import './Sidebar.css';

export default function Sidebar({ activeTab, setActiveTab, currentRole, isOpen = false, onClose, t }) {
  // Navigation tabs with icons and role restriction flags
  const tabs = [
    { id: 'dashboard', name: t.sidebar.dashboard, icon: '📊', adminOnly: false },
    { id: 'pos', name: t.sidebar.pos, icon: '🛒', adminOnly: false },
    { id: 'sales-history', name: t.sidebar.salesHistory || 'Selling History', icon: '🧾', adminOnly: false },
    { id: 'returns', name: t.sidebar.returns, icon: '↩️', adminOnly: false },
    { id: 'customers', name: t.sidebar.customers, icon: '👤', adminOnly: false },
    { id: 'inventory', name: t.sidebar.inventory, icon: '📦', adminOnly: false },
    { id: 'companies', name: t.sidebar.companies, icon: '🏭', adminOnly: false },
    { id: 'reports', name: t.sidebar.reports, icon: '📈', adminOnly: true },
    { id: 'users', name: t.sidebar.users || 'Staff & Users', icon: '🔐', adminOnly: true },
    { id: 'settings', name: t.sidebar.settings || 'Settings', icon: '⚙️', adminOnly: true }
  ];

  return (
    <>
      <div
        className={`sidebar-backdrop ${isOpen ? 'open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`app-sidebar ${isOpen ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="avatar-circle">💊</div>
          <div className="store-info">
            <h3>{t.header.title}</h3>
            <span className="location">{t.sidebar.location}</span>
          </div>
          {onClose && (
            <button
              type="button"
              className="sidebar-close-btn"
              onClick={onClose}
              aria-label="Close navigation menu"
            >
              &times;
            </button>
          )}
        </div>

      <nav className="sidebar-nav">
        <ul>
          {tabs.map((tab) => {
            // Hide adminOnly pages from Staff
            if (tab.adminOnly && currentRole !== 'Admin') return null;

            return (
              <li key={tab.id}>
                <button
                  className={`nav-item ${activeTab === tab.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <span className="nav-icon">{tab.icon}</span>
                  <span className="nav-text">{tab.name}</span>
                  {activeTab === tab.id && <span className="active-indicator" />}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="sidebar-footer">
        <div className="footer-status">
          <span className="status-dot online" />
          <span className="status-text">{t.sidebar.status}</span>
        </div>
        <div className="footer-copyright">
          v1.0.0 &copy; 2026
        </div>
      </div>
      </aside>
    </>
  );
}
