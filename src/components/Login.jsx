import React, { useEffect, useState } from 'react';
import './Login.css';
import { isFirebaseConfigured } from '../lib/firebase.js';
import {
  checkNeedsInitialSetup,
  registerFirstAdmin,
  signInWithEmail,
} from '../lib/repositories/usersRepo.js';

const formatFirebaseAuthError = (err) => {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'This email is already registered.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    default:
      return err?.message || 'Sign in failed. Please try again.';
  }
};

export default function Login({ onLoginSuccess, externalError = '', t }) {
  const [mode, setMode] = useState('signin'); // 'signin' | 'setup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    checkNeedsInitialSetup().then((needed) => {
      setNeedsInitialSetup(needed);
      if (needed) setMode('setup');
    });
  }, []);

  useEffect(() => {
    if (externalError) {
      setError(externalError);
    }
  }, [externalError]);

  const triggerShake = (msg) => {
    setError(msg);
    setIsShaking(true);
    setTimeout(() => setIsShaking(false), 500);
  };

  const handleLocalPreviewSubmit = (e) => {
    e.preventDefault();
    setError('');
    setIsShaking(false);

    const trimmedPassword = password.trim();
    if (trimmedPassword === 'admin') {
      onLoginSuccess('Admin');
    } else if (trimmedPassword === 'staff') {
      onLoginSuccess('Staff');
    } else {
      triggerShake(t.login.error);
    }
  };

  const handleFirebaseSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsShaking(false);

    if (!email.trim() || !password) {
      triggerShake('Please enter both email and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'setup') {
        if (!name.trim()) {
          triggerShake('Please enter the Admin name.');
          setIsSubmitting(false);
          return;
        }
        await registerFirstAdmin({ name, email, password });
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err) {
      triggerShake(formatFirebaseAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="login-page-container">
      <div className={`glass-card login-card ${isShaking ? 'shake-anim' : ''}`}>
        <div className="login-brand">
          <span className="login-logo-cross">✚</span>
          <h2>{t.login.title}</h2>
          <p className="login-subtitle">{t.login.subtitle}</p>
        </div>

        {isFirebaseConfigured ? (
          <>
            <form onSubmit={handleFirebaseSubmit} className="login-form">
              {mode === 'setup' && (
                <div className="form-group">
                  <label className="form-label" htmlFor="loginName">Admin Name</label>
                  <input
                    type="text"
                    id="loginName"
                    required
                    placeholder="e.g. Owner Name"
                    className="form-control"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError('');
                    }}
                  />
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="loginEmail">Email Address</label>
                <input
                  type="email"
                  id="loginEmail"
                  required
                  autoComplete="email"
                  placeholder="name@pharmacy.com"
                  className={`form-control ${error ? 'input-error' : ''}`}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError('');
                  }}
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="loginPass">{t.login.passwordLabel}</label>
                <input
                  type="password"
                  id="loginPass"
                  required
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  placeholder="••••••••"
                  className={`form-control ${error ? 'input-error' : ''}`}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                />
              </div>

              {error && <span className="login-error-text">{error}</span>}

              <button type="submit" className="btn btn-primary login-submit-btn" disabled={isSubmitting}>
                {isSubmitting
                  ? 'Please wait...'
                  : mode === 'setup'
                  ? 'Create First Admin Account →'
                  : t.login.login}
              </button>
            </form>

            <div className="demo-credentials-box">
              <h4>{mode === 'setup' ? 'First-Time Pharmacy Setup' : 'Multi-Device Cloud Sync Active'}</h4>
              <ul>
                <li>
                  {mode === 'setup'
                    ? 'Create the first Admin account. Afterward, sign in from the PC or any phone and add Staff accounts inside the app.'
                    : 'Sign in with your Admin or Staff email & password from the counter PC or any phone.'}
                </li>
                {(needsInitialSetup || mode === 'setup') && (
                  <li style={{ marginTop: '6px' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setMode(mode === 'setup' ? 'signin' : 'setup');
                        setError('');
                      }}
                    >
                      {mode === 'setup' ? 'Already have an account? Sign In' : 'First time? Create Admin Account'}
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="login-footer">
              <span>Firebase Cloud Sync &bull; Real-time Multi-Device</span>
            </div>
          </>
        ) : (
          <>
            <form onSubmit={handleLocalPreviewSubmit} className="login-form">
              <div className="form-group">
                <label className="form-label" htmlFor="loginPass">{t.login.passwordLabel}</label>
                <input
                  type="password"
                  id="loginPass"
                  required
                  placeholder={t.login.placeholder}
                  className={`form-control ${error ? 'input-error' : ''}`}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError('');
                  }}
                />
              </div>

              {error && <span className="login-error-text">{error}</span>}

              <button type="submit" className="btn btn-primary login-submit-btn">
                {t.login.login}
              </button>
            </form>

            <div className="demo-credentials-box">
              <h4>Local Preview Mode (Firebase not configured in .env)</h4>
              <ul>
                <li>{t.login.demoAdmin}</li>
                <li>{t.login.demoStaff}</li>
                <li>Add Firebase keys from <code>.env.example</code> to <code>.env</code> to sync across PC &amp; phones.</li>
              </ul>
            </div>

            <div className="login-footer">
              <span>{t.login.footer}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
