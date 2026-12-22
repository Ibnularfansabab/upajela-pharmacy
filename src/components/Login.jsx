import React, { useEffect, useState } from 'react';
import './Login.css';
import PasswordInput from './PasswordInput.jsx';
import { isFirebaseConfigured } from '../lib/firebase.js';
import {
  checkNeedsInitialSetup,
  registerFirstAdmin,
  signInWithCredentials,
} from '../lib/repositories/usersRepo.js';

const formatAuthError = (err) => {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid username or password.';
    case 'auth/invalid-email':
      return 'Please enter a valid username or email.';
    case 'auth/email-already-in-use':
      return 'This username/email is already registered.';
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
  const [username, setUsername] = useState('');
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsShaking(false);

    if (!username.trim() || !password) {
      triggerShake('Please enter both username and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (isFirebaseConfigured && mode === 'setup') {
        if (!name.trim()) {
          triggerShake('Please enter the Admin name.');
          setIsSubmitting(false);
          return;
        }
        await registerFirstAdmin({ name, username, password });
      } else {
        const session = await signInWithCredentials(username, password);
        if (!isFirebaseConfigured) {
          onLoginSuccess(session);
        }
      }
    } catch (err) {
      triggerShake(formatAuthError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const fillCredentials = (u, p) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="login-page-container">
      <div className={`glass-card login-card ${isShaking ? 'shake-anim' : ''}`}>
        <div className="login-brand">
          <span className="login-logo-cross">✚</span>
          <h2>{t.login.title}</h2>
          <p className="login-subtitle">{t.login.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          {isFirebaseConfigured && mode === 'setup' && (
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
            <label className="form-label" htmlFor="loginUsername">
              {t.login.usernameLabel || 'Username'}
            </label>
            <input
              type="text"
              id="loginUsername"
              required
              autoComplete="username"
              placeholder={t.login.usernamePlaceholder || 'Enter username (e.g. admin or staff)'}
              className={`form-control ${error ? 'input-error' : ''}`}
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (error) setError('');
              }}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="loginPass">{t.login.passwordLabel}</label>
            <PasswordInput
              id="loginPass"
              required
              autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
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

          <button type="submit" className="btn btn-primary login-submit-btn" disabled={isSubmitting}>
            {isSubmitting
              ? 'Please wait...'
              : isFirebaseConfigured && mode === 'setup'
              ? 'Create First Admin Account →'
              : t.login.login}
          </button>
        </form>

        {isFirebaseConfigured ? (
          <>
            <div className="demo-credentials-box">
              <h4>{mode === 'setup' ? 'First-Time Pharmacy Setup' : 'Multi-Device Cloud Sync Active'}</h4>
              <ul>
                <li>
                  {mode === 'setup'
                    ? 'Create the first Admin account. Afterward, sign in from the PC or any phone and add Staff accounts inside the app.'
                    : 'Sign in with your Admin or Staff username & password from the counter PC or any phone.'}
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
            <div className="demo-credentials-box">
              <h4>{t.login.demoTitle}</h4>
              <ul>
                <li className="credential-row">
                  <div className="credential-meta">
                    <span className="credential-role-label">🛡️ Admin Login (Full Access)</span>
                    <span>
                      Username: <code>admin</code> &bull; Password: <code>admin123</code>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm credential-fill-btn"
                    onClick={() => fillCredentials('admin', 'admin123')}
                  >
                    Use
                  </button>
                </li>
                <li className="credential-row">
                  <div className="credential-meta">
                    <span className="credential-role-label">🧑‍⚕️ Staff Login (POS &amp; Search)</span>
                    <span>
                      Username: <code>staff</code> &bull; Password: <code>staff123</code>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm credential-fill-btn"
                    onClick={() => fillCredentials('staff', 'staff123')}
                  >
                    Use
                  </button>
                </li>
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
