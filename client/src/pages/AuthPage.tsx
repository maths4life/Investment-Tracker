import { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, ArrowRight, AlertCircle, User, UserPlus, LogIn, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { checkHealthApi } from '../lib/api';

export default function AuthPage({ onLoginSuccess }: { onLoginSuccess?: () => void }) {
  const { login, register } = useAuth();
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [slowNotice, setSlowNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Pre-warm the backend on page load and surface DB issues immediately
  useEffect(() => {
    let active = true;
    checkHealthApi().catch((err: unknown) => {
      if (!active) return;
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('paused') || msg.includes('Database connection failed')) {
        setErrorMsg(msg);
      }
    });
    return () => { active = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanUser = username.trim();
    if (!cleanUser) {
      setErrorMsg('Please enter your username.');
      return;
    }

    setSubmitting(true);
    setSlowNotice(false);
    const slowTimer = setTimeout(() => setSlowNotice(true), 2500);

    try {
      if (isRegisterMode) {
        const res = await register(cleanUser, password);
        if (res.success) {
          onLoginSuccess?.();
        } else {
          setErrorMsg(res.error || 'Failed to create account.');
        }
      } else {
        const res = await login(cleanUser, password);
        if (res.success) {
          onLoginSuccess?.();
        } else {
          setErrorMsg(res.error || 'Invalid username or password.');
        }
      }
    } finally {
      clearTimeout(slowTimer);
      setSlowNotice(false);
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        {/* Brand header */}
        <div className="text-center space-y-1">
          <div className="inline-flex p-2.5 rounded-md bg-fill text-text mb-2 border border-divider">
            <ShieldCheck size={22} strokeWidth={1.5} />
          </div>
          <h1 className="text-xl font-medium text-text">Investment Tracker</h1>
          <p className="text-xs text-muted">
            Quiet, editorial personal finance tracking
          </p>
        </div>

        {/* Card */}
        <div className="bg-surface border border-divider rounded-md p-6 shadow-sm space-y-5">
          {/* Mode Tabs */}
          <div className="flex border-b border-divider -mx-6 px-6 pb-3 gap-6">
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode(false);
                setErrorMsg(null);
              }}
              className={`text-xs font-medium pb-1 flex items-center gap-1.5 transition-colors relative ${
                !isRegisterMode
                  ? 'text-text font-semibold after:absolute after:bottom-[-13px] after:left-0 after:right-0 after:h-[2px] after:bg-text'
                  : 'text-muted hover:text-text'
              }`}
            >
              <LogIn size={13} />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setIsRegisterMode(true);
                setErrorMsg(null);
              }}
              className={`text-xs font-medium pb-1 flex items-center gap-1.5 transition-colors relative ${
                isRegisterMode
                  ? 'text-text font-semibold after:absolute after:bottom-[-13px] after:left-0 after:right-0 after:h-[2px] after:bg-text'
                  : 'text-muted hover:text-text'
              }`}
            >
              <UserPlus size={13} />
              Create Account
            </button>
          </div>

          {errorMsg && (
            <div className="p-3 bg-[#fdf2f1] border border-[#f5c7c2] rounded text-xs text-negative flex items-start gap-2">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Username & Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label">Username</label>
              <div className="relative">
                <User size={14} className="absolute left-2.5 top-2.5 text-muted pointer-events-none" />
                <input
                  type="text"
                  required
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="input pl-8 text-xs"
                  placeholder="Enter your username"
                />
              </div>
            </div>

            <div>
              <label className="label">Password</label>
              <div className="relative">
                <KeyRound size={14} className="absolute left-2.5 top-2.5 text-muted pointer-events-none" />
                <input
                  type="password"
                  autoComplete={isRegisterMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input pl-8 text-xs font-mono"
                  placeholder={isRegisterMode ? 'Create a password (no restrictions)' : 'Enter your password'}
                />
              </div>
              {isRegisterMode && (
                <p className="text-[11px] text-muted mt-1">
                  No character length or complexity restrictions.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn btn-primary w-full justify-center py-2 text-xs"
            >
              <span>
                {submitting
                  ? (isRegisterMode ? 'Creating Account...' : 'Signing In...')
                  : (isRegisterMode ? 'Create Account' : 'Sign In')}
              </span>
              {submitting ? <Loader2 size={13} className="animate-spin" /> : <ArrowRight size={13} strokeWidth={1.5} />}
            </button>

            {slowNotice && (
              <p className="text-[11px] text-muted text-center">
                Waking up backend server, this can take up to 30–50s on the first request...
              </p>
            )}
          </form>

          {/* Bottom helper */}
          <div className="text-center pt-1 border-t border-divider">
            {isRegisterMode ? (
              <p className="text-[11px] text-muted">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(false);
                    setErrorMsg(null);
                  }}
                  className="text-text font-medium hover:underline"
                >
                  Sign in
                </button>
              </p>
            ) : (
              <p className="text-[11px] text-muted">
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsRegisterMode(true);
                    setErrorMsg(null);
                  }}
                  className="text-text font-medium hover:underline"
                >
                  Create one now
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
