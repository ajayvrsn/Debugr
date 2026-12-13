import { AuthForm } from './features/auth/AuthForm';
import { useAuth } from './features/auth/useAuth';
import { Workspace } from './features/workspace/Workspace';
import { Wordmark } from './components/layout/Wordmark';
import { Loading } from './components/layout/Loading';

export default function App() {
  const { user, setUser, mode, toggleMode, loading, error, refresh, signOut } = useAuth();
  if (loading) return <Loading className="page-loading">Loading workspace…</Loading>;
  if (user) return <Workspace key={user.id} user={user} signOut={signOut} />;
  return (
    <main className="auth-page">
      <div className="auth-frame">
        <Wordmark />
        {error && (
          <div role="alert" className="notice-error">
            {error}{' '}
            <button className="text-button" onClick={refresh}>
              Retry
            </button>
          </div>
        )}
        <AuthForm mode={mode} onSuccess={setUser} onToggleMode={toggleMode} />
      </div>
    </main>
  );
}
