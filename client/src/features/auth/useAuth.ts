import { useEffect, useState } from 'react';
import type { User } from '../../../../shared/review';
import { api } from '../../services/api';

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<{ user: User | null }>('/api/auth/me', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setUser(data.user);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Unable to check your session.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  return {
    user,
    setUser,
    mode,
    loading,
    error,
    toggleMode: () => setMode((value) => (value === 'login' ? 'register' : 'login')),
    refresh: () => {
      setError('');
      setLoading(true);
      setRetry((value) => value + 1);
    },
    signOut: async () => {
      await api('/api/auth/logout', { method: 'POST' });
      setMode('login');
      setUser(null);
    },
  };
}
