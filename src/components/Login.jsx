import React, { useEffect, useState } from 'react';
import './Login.css';
import PasswordInput from './PasswordInput.jsx';
import { isFirebaseConfigured } from '../lib/firebase.js';
import { signInWithCredentials } from '../lib/repositories/usersRepo.js';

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
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isShaking, setIsShaking] = useState(false);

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
      const session = await signInWithCredentials(username, password);
      if (!isFirebaseConfigured) {
        onLoginSuccess(session);
      }
    } catch (err) {
      triggerShake(formatAuthError(err));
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

        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group">
            <label className="form-label" htmlFor="loginUsername">
              {t.login.usernameLabel || 'Username'}
            </label>
            <input
              type="text"
              id="loginUsername"
              required
              autoComplete="username"
              placeholder={t.login.usernamePlaceholder || 'Enter username'}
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
              autoComplete="current-password"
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
            {isSubmitting ? 'Please wait...' : t.login.login}
          </button>
        </form>

        <div className="login-footer">
          <span>
            {isFirebaseConfigured
              ? 'Firebase Cloud Sync • Real-time Multi-Device'
              : t.login.footer}
          </span>
        </div>
      </div>
    </div>
  );
}
