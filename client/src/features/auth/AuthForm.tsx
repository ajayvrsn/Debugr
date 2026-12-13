import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import type { User } from '../../../../shared/review';
import { api, post } from '../../services/api';

interface AuthFormProps {
  mode: 'login' | 'register';
  onSuccess: (user: User) => void;
  onToggleMode: () => void;
}

export function AuthForm({ mode, onSuccess, onToggleMode }: AuthFormProps) {
  const [formData, setFormData] = useState({ name: '', email: '', password: '' });
  const [pending, setPending] = useState<'email' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const status = new URLSearchParams(window.location.search).get('google_login');
    if (status === 'account_exists') return 'An account already uses this email. Sign in with your password.';
    if (status === 'failed') return 'Google sign-in could not be completed. Please try again.';
    return null;
  });
  const isRegistering = mode === 'register';
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('google_login')) return;
    url.searchParams.delete('google_login');
    window.history.replaceState(window.history.state, '', url);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const request = new AbortController();
    running.current = request;
    setPending('email');
    setError(null);
    try {
      const data = await post<{ user: User }>(
        isRegistering ? '/api/auth/register' : '/api/auth/login',
        formData,
        request.signal,
      );
      onSuccess(data.user);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      running.current = null;
      setPending(null);
    }
  }

  async function handleGoogleLogin() {
    if (running.current) return;
    const request = new AbortController();
    running.current = request;
    setPending('google');
    setError(null);
    try {
      const data = await api<{ url: string }>('/api/auth/external/url', { signal: request.signal });
      window.location.assign(data.url);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error ? err.message : 'Google sign-in failed');
      setPending(null);
      running.current = null;
    }
  }

  return (
    <div className="auth-panel">
      <h1>{isRegistering ? 'Create an account' : 'Sign in'}</h1>
      <form className="auth-form" onSubmit={handleSubmit}>
        {isRegistering && (
          <label>
            Name
            <input
              type="text"
              name="name"
              autoComplete="name"
              required
              value={formData.name}
              onChange={(event) => setFormData({ ...formData, name: event.target.value })}
            />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={formData.email}
            onChange={(event) => setFormData({ ...formData, email: event.target.value })}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            autoComplete={isRegistering ? 'new-password' : 'current-password'}
            required
            value={formData.password}
            onChange={(event) => setFormData({ ...formData, password: event.target.value })}
          />
        </label>
        {error && (
          <p className="notice-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button-primary" disabled={pending !== null}>
          {pending === 'email' && <Loader2 className="spinner" size={16} aria-hidden="true" />}
          {isRegistering ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <div className="auth-divider">or</div>
      <button
        type="button"
        className="button auth-google"
        onClick={handleGoogleLogin}
        disabled={pending !== null}
      >
        {pending === 'google' && <Loader2 className="spinner" size={16} aria-hidden="true" />}
        Continue with Google
      </button>
      <p className="auth-switch">
        {isRegistering ? 'Already have an account?' : 'New to Debugr?'}{' '}
        <button
          type="button"
          className="text-button"
          disabled={pending !== null}
          onClick={() => {
            setError(null);
            onToggleMode();
          }}
        >
          {isRegistering ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </div>
  );
}
