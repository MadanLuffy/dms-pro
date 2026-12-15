import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, KeyRound, ArrowRight, Eye, EyeOff, Building2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { homePath } from '../utils/home';
import ThemeToggle from '../components/ThemeToggle';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (user) navigate(homePath(user), { replace: true });
  }, [user, navigate]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const loggedIn = await login(email.trim(), password);
      navigate(homePath(loggedIn), { replace: true });
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', padding: 0, background: 'var(--bg-app)' }}>
      {/* Classic NIC e-Office Top Utility & Navy Masthead */}
      <div className="gov-flag-bar" />
      <div className="nic-header">
        <div className="nic-header-container" style={{ padding: '0.65rem 1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
            <div className="nic-emblem-box">
              <Building2 size={20} />
            </div>
            <div>
              <div style={{ fontSize: '1.08rem', fontWeight: 800, color: '#ffffff', letterSpacing: '-0.01em', lineHeight: 1.15 }}>
                e-Office <span style={{ color: '#fbbf24' }}>DMS</span>
              </div>
              <div style={{ fontSize: '0.7rem', color: '#bfdbfe', fontWeight: 600 }}>
                ಇ-ಕಚೇರಿ · Electronic File, Green Note &amp; Dak Management Portal
              </div>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </div>

      {/* Center Login Card */}
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem 1rem' }}>
        <div className="login-card" style={{ maxWidth: 440, width: '100%', borderRadius: 12, border: '1px solid var(--border-strong)', borderTop: '4px solid #00356e', boxShadow: '0 12px 32px rgba(0, 27, 60, 0.1)' }}>
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.35rem', marginBottom: '0.5rem' }}>
            <div style={{ width: 46, height: 46, borderRadius: 10, background: '#e0ecff', color: '#00356e', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.2rem', border: '1px solid rgba(0, 53, 110, 0.18)' }}>
              <ShieldCheck size={24} />
            </div>

            <h1 style={{ fontSize: '1.28rem', fontWeight: 800, color: 'var(--text-main)', margin: '0.1rem 0 0', letterSpacing: '-0.01em' }}>
              e-Office Document System
            </h1>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-light)', margin: 0, fontWeight: 500 }}>
              ಅಧಿಕೃತ ಪ್ರವೇಶ · Sign in to access eFile &amp; Dak Desk
            </p>
          </div>

          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.75rem' }}>
            {error && <div role="alert" className="alert alert-error">{error}</div>}

            <div>
              <label htmlFor="login-email" className="field-label" style={{ fontWeight: 700, fontSize: '0.78rem' }}>
                Official Email ID / ಬಳಕೆದಾರರ ಇಮೇಲ್ *
              </label>
              <div className="field-wrap">
                <Mail size={16} className="field-icon" style={{ color: 'var(--text-light)' }} />
                <input
                  id="login-email"
                  className="field-control"
                  type="email"
                  required
                  autoComplete="username"
                  placeholder="name@organization.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ fontWeight: 500 }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="field-label" style={{ fontWeight: 700, fontSize: '0.78rem' }}>
                Password / ಗುಪ್ತಪದ *
              </label>
              <div className="field-wrap">
                <KeyRound size={16} className="field-icon" style={{ color: 'var(--text-light)' }} />
                <input
                  id="login-password"
                  className="field-control"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ paddingRight: '2.4rem' }}
                />
                <button
                  type="button"
                  className="field-eye"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="btn btn-primary btn-lg"
              style={{ marginTop: '0.2rem', width: '100%', fontSize: '0.9rem', fontWeight: 700, background: '#00356e', borderColor: '#002b5c' }}
            >
              <ArrowRight size={17} />
              {busy ? 'Signing in...' : 'Sign In to e-Office'}
            </button>
          </form>
        </div>
      </div>

      {/* Portal Footer */}
      <footer style={{ textAlign: 'center', padding: '0.85rem 1rem', fontSize: '0.73rem', color: 'var(--text-light)', borderTop: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
        <div>
          © {new Date().getFullYear()} e-Office DMS · Electronic File, Green Note &amp; Dak Management System
        </div>
      </footer>
    </div>
  );
}
