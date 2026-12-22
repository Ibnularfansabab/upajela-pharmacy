import React, { useState } from 'react';
import './FinanceAuth.css';
import PasswordInput from './PasswordInput';

const PIN_KEY = 'shabab_finance_pin';

const getStoredPin = () => localStorage.getItem(PIN_KEY) || '1234';
const setStoredPin = (pin) => localStorage.setItem(PIN_KEY, pin);

export default function FinanceAuth({ onVerified, onLocked, onBack, t }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [isSetup, setIsSetup] = useState(() => !localStorage.getItem(PIN_KEY));
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');

    const nowMs = Date.now();
    if (lockedUntil > nowMs) {
      const waitSec = Math.ceil((lockedUntil - nowMs) / 1000);
      setError(`Too many wrong attempts. Try again in ${waitSec}s.`);
      return;
    }

    if (isSetup) {
      if (pin.length < 4) {
        setError('PIN must be at least 4 digits');
        return;
      }
      setStoredPin(pin);
      setIsSetup(false);
      setFailedAttempts(0);
      onVerified?.();
      return;
    }

    if (pin === getStoredPin()) {
      setFailedAttempts(0);
      setLockedUntil(0);
      onVerified?.();
    } else {
      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      if (nextAttempts >= 5) {
        setLockedUntil(Date.now() + 30000);
        setFailedAttempts(0);
        setError('Too many failed attempts. Please wait 30 seconds before trying again.');
      } else {
        setError('Incorrect PIN. Please try again.');
      }
    }
    setPin('');
  };

  const handleCancel = () => {
    setPin('');
    setError('');
    onLocked?.();
    onBack?.();
  };

  return (
    <div className="modal-overlay">
      <div className="modal-container finance-auth-container" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>🔒 {isSetup ? 'Set Security PIN' : 'Enter Security PIN'}</h3>
        </div>

        <p style={{ color: 'var(--text-secondary)', marginBottom: '20px', fontSize: '14px', lineHeight: 1.6 }}>
          {isSetup
            ? 'Create a 4-6 digit PIN to protect financial reports. This PIN will be required every time you access Financial Reports.'
            : 'Please enter your security PIN to access financial reports and profit information.'}
        </p>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">{isSetup ? 'Create PIN' : 'Enter PIN'}</label>
            <PasswordInput
              inputMode="numeric"
              maxLength={6}
              pattern="[0-9]*"
              className="form-control finance-pin-input"
              placeholder="••••"
              ariaLabelTarget="PIN"
              value={pin}
              onChange={(e) => {
                const val = e.target.value.replace(/\D/g, '').slice(0, 6);
                setPin(val);
                setError('');
              }}
              autoFocus
            />
          </div>

          {error && (
            <div style={{ color: 'var(--danger)', fontSize: '13px', marginBottom: '16px', textAlign: 'center' }}>
              {error}
            </div>
          )}

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={handleCancel}>
              {t?.common?.back || '← Back'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={pin.length < 4}>
              {isSetup ? 'Set PIN' : 'Verify'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
