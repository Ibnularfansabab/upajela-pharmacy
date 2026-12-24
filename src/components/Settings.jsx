import React, { useEffect, useState } from 'react';
import PasswordInput from './PasswordInput.jsx';
import { updateAdminCredentials } from '../lib/repositories/usersRepo.js';

export default function Settings({ currentUser, onCredentialsUpdated, notify, onBack, t }) {
  const [newUsername, setNewUsername] = useState(currentUser?.username || 'admin');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (currentUser?.username) {
      setNewUsername(currentUser.username);
    }
  }, [currentUser?.username]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSuccessMsg('');

    const cleanNextUsername = newUsername.trim().toLowerCase();
    const currentUsername = String(currentUser?.username || '').trim().toLowerCase();

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanNextUsername)) {
      setFormError('Username must be 3-32 characters (letters, numbers, dot, underscore, or hyphen).');
      return;
    }

    if (!currentPassword) {
      setFormError('Please enter your current password to verify your identity.');
      return;
    }

    if (newPassword && newPassword.length < 6) {
      setFormError('New password must be at least 6 characters.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('New password and confirmation do not match.');
      return;
    }

    if (cleanNextUsername === currentUsername && !newPassword) {
      setFormError('Enter a new username or a new password to update.');
      return;
    }

    setIsSaving(true);
    try {
      const updatedSession = await updateAdminCredentials({
        uid: currentUser?.uid,
        currentPassword,
        newUsername: cleanNextUsername,
        newPassword,
      });

      onCredentialsUpdated?.(updatedSession);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNewUsername(updatedSession?.username || cleanNextUsername);

      const message =
        cleanNextUsername !== currentUsername && newPassword
          ? 'Admin username and password updated successfully.'
          : cleanNextUsername !== currentUsername
          ? `Admin username updated to "${updatedSession?.username || cleanNextUsername}".`
          : 'Admin password updated successfully.';

      setSuccessMsg(message);
      notify?.(message, 'success');
    } catch (err) {
      setFormError(err?.message || 'Failed to update Admin credentials.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="page-container fade-in">
      <div className="inventory-header">
        <div>
          <h2>⚙️ Admin Settings</h2>
          <p className="subtitle">Update your Admin login username and password across devices.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          {t?.common?.back || '← Back'}
        </button>
      </div>

      <div className="glass-card" style={{ maxWidth: '640px', marginBottom: '20px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            paddingBottom: '16px',
            marginBottom: '20px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Signed In Admin
            </div>
            <div style={{ fontSize: '16px', fontWeight: 600, marginTop: '2px' }}>
              {currentUser?.name || 'Upazila Admin'}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Current Username</div>
            <code style={{ fontSize: '14px', fontWeight: 600 }}>
              {currentUser?.username || 'admin'}
            </code>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <div className="form-group">
            <label className="form-label" htmlFor="adminNewUsername">Admin Username</label>
            <input
              id="adminNewUsername"
              type="text"
              className="form-control"
              placeholder="e.g. admin or owner_name"
              autoComplete="username"
              value={newUsername}
              onChange={(e) => {
                setNewUsername(e.target.value);
                if (formError) setFormError('');
                if (successMsg) setSuccessMsg('');
              }}
              required
            />
            <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
              3–32 characters: lowercase letters, numbers, dot (.), underscore (_), or hyphen (-).
            </span>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="adminCurrentPass">Current Password</label>
            <PasswordInput
              id="adminCurrentPass"
              placeholder="Enter current password"
              autoComplete="current-password"
              ariaLabelTarget="current password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                if (formError) setFormError('');
                if (successMsg) setSuccessMsg('');
              }}
              required
            />
          </div>

          <div className="modal-form-grid">
            <div className="form-group">
              <label className="form-label" htmlFor="adminNewPass">New Password (Optional)</label>
              <PasswordInput
                id="adminNewPass"
                placeholder="Leave blank to keep current"
                autoComplete="new-password"
                ariaLabelTarget="new password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (formError) setFormError('');
                  if (successMsg) setSuccessMsg('');
                }}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="adminConfirmPass">Confirm New Password</label>
              <PasswordInput
                id="adminConfirmPass"
                placeholder="Re-enter new password"
                autoComplete="new-password"
                ariaLabelTarget="confirm password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (formError) setFormError('');
                  if (successMsg) setSuccessMsg('');
                }}
              />
            </div>
          </div>

          {formError && (
            <div style={{ color: 'var(--danger)', fontSize: '13px', marginBottom: '14px', fontWeight: 600 }}>
              {formError}
            </div>
          )}

          {successMsg && (
            <div style={{ color: 'var(--success)', fontSize: '13px', marginBottom: '14px', fontWeight: 600 }}>
              {successMsg}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={isSaving}>
            {isSaving ? 'Saving Changes...' : 'Save Admin Credentials'}
          </button>
        </form>
      </div>
    </div>
  );
}
