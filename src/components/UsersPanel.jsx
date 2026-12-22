import React, { useEffect, useState } from 'react';
import PasswordInput from './PasswordInput.jsx';
import { isFirebaseConfigured } from '../lib/firebase.js';
import {
  createPharmacyUser,
  subscribePharmacyUsers,
  updatePharmacyUser,
} from '../lib/repositories/usersRepo.js';

export default function UsersPanel({ currentUser, notify, onBack, t }) {
  const [users, setUsers] = useState([]);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('Staff');
  const [isCreating, setIsCreating] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    const unsub = subscribePharmacyUsers(setUsers);
    return () => unsub();
  }, []);

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setFormError('');

    if (!name.trim() || !username.trim() || password.length < 6) {
      setFormError('Enter full name, username, and a password of at least 6 characters.');
      return;
    }

    setIsCreating(true);
    try {
      await createPharmacyUser({ name, username, password, role });
      setName('');
      setUsername('');
      setPassword('');
      setRole('Staff');
      notify?.(`Account created for ${username.trim()} (${role}).`, 'success');
    } catch (err) {
      setFormError(err?.message || 'Failed to create user account.');
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggleActive = async (user) => {
    if (user.uid === currentUser?.uid) {
      notify?.('You cannot deactivate your own currently signed-in Admin account.', 'error');
      return;
    }
    try {
      await updatePharmacyUser(user.uid, { active: user.active === false });
      notify?.(`Updated status for ${user.name || user.username}.`, 'success');
    } catch (err) {
      notify?.(err?.message || 'Failed to update user status.', 'error');
    }
  };

  const handleRoleChange = async (user, nextRole) => {
    if (user.uid === currentUser?.uid) {
      notify?.('You cannot change your own Admin role while signed in.', 'error');
      return;
    }
    try {
      await updatePharmacyUser(user.uid, { role: nextRole });
      notify?.(`Updated role for ${user.name || user.username} to ${nextRole}.`, 'success');
    } catch (err) {
      notify?.(err?.message || 'Failed to update role.', 'error');
    }
  };

  return (
    <div className="page-container fade-in">
      <div className="inventory-header">
        <div>
          <h2>Staff &amp; Admin Accounts</h2>
          <p className="subtitle">Create and manage login accounts for the counter PC and staff phones.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t?.common?.back || '← Back'}
        </button>
      </div>

      {!isFirebaseConfigured && (
        <div className="glass-card" style={{ marginBottom: '20px', borderLeft: '4px solid var(--warning)' }}>
          <strong>Local Mode:</strong> Accounts created here work on this browser immediately. Add your Firebase keys to <code>.env</code> to sync accounts across PC &amp; phones.
        </div>
      )}

      <div className="glass-card" style={{ marginBottom: '24px' }}>
        <h3 style={{ marginBottom: '12px' }}>Create New Account</h3>
        <form onSubmit={handleCreateUser} className="modal-form">
          <div className="modal-form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="uName">Full Name</label>
              <input
                id="uName"
                type="text"
                className="form-control"
                placeholder="e.g. Counter Assistant"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="uUsername">Username</label>
              <input
                id="uUsername"
                type="text"
                className="form-control"
                placeholder="e.g. staff2"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="uPass">Password (min 6 chars)</label>
              <PasswordInput
                id="uPass"
                minLength={6}
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="uRole">Role</label>
              <select
                id="uRole"
                className="form-control"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="Staff">Staff</option>
                <option value="Admin">Admin</option>
              </select>
            </div>
          </div>

          {formError && (
            <div style={{ color: 'var(--danger)', fontSize: '13px', marginBottom: '12px', fontWeight: 600 }}>
              {formError}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={isCreating}>
            {isCreating ? 'Creating...' : '+ Create User Account'}
          </button>
        </form>
      </div>

      <div className="table-wrapper">
        <div className="table-container">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Username</th>
                <th>Role</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.uid === currentUser?.uid;
                const isActive = u.active !== false;
                return (
                  <tr key={u.uid}>
                    <td>
                      <strong>{u.name || '-'}</strong>
                      {isSelf && <span className="cell-badge badge-info" style={{ marginLeft: '8px' }}>You</span>}
                    </td>
                    <td><code>{u.username || u.email}</code></td>
                    <td>
                      <select
                        className="form-control"
                        style={{ maxWidth: '130px' }}
                        value={u.role === 'Admin' ? 'Admin' : 'Staff'}
                        disabled={isSelf}
                        onChange={(e) => handleRoleChange(u, e.target.value)}
                      >
                        <option value="Staff">Staff</option>
                        <option value="Admin">Admin</option>
                      </select>
                    </td>
                    <td>
                      <span className={`badge ${isActive ? 'badge-success' : 'badge-danger'}`}>
                        {isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={isSelf}
                        onClick={() => handleToggleActive(u)}
                      >
                        {isActive ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="empty-table-cell">
                    No user accounts found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
