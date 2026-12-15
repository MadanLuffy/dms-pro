import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FileText,
  Plus,
  Search,
  Shield,
  LogOut,
  ChevronDown,
  Settings,
  Clock,
  Mail,
  Building2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getInitials, roleLabel } from '../utils/format';
import { homePath, isAdmin } from '../utils/home';
import ThemeToggle from './ThemeToggle';

export default function Header({ onOpenNewFile, searchQuery, setSearchQuery }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [fontSize, setFontSize] = useState(100);
  const [timeStr, setTimeStr] = useState(() =>
    new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })
  );
  const menuRef = useRef(null);
  const adminUser = isAdmin(user);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeStr(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  if (!user) return null;

  const onFiles = location.pathname === '/files' || location.pathname.startsWith('/files/');
  const onReceipts = location.pathname.startsWith('/receipts');
  const onAudit = location.pathname.startsWith('/audit');
  const onAdmin = location.pathname.startsWith('/admin');
  const onCreate = location.pathname === '/files/new';
  const canViewAudit = user.role === 'SUPERADMIN' || user.role === 'CEO';

  const handleSearch = (value) => {
    setSearchQuery(value);
    if (location.pathname !== '/files') navigate('/files');
  };

  const handleFontSize = (delta) => {
    setFontSize((prev) => {
      const next = delta === 0 ? 100 : Math.min(120, Math.max(88, prev + delta));
      document.documentElement.style.fontSize = next === 100 ? '' : `${(next / 100) * 16}px`;
      return next;
    });
  };

  const todayStr = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return (
    <header className="app-header nic-header" style={{ position: 'sticky', top: 0, zIndex: 1000 }}>
      {/* Top Official Utility Strip */}
      <div className="gov-flag-bar" />
      <div className="nic-utility-bar">
        <div className="nic-header-container">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <span className="nic-portal-pill">e-Office · ಇ-ಕಚೇರಿ</span>
            <span>Paperless Electronic File &amp; Dak Management Portal</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span>{todayStr}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Clock size={12} /> {timeStr}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <button type="button" className="gov-font-size-btn" onClick={() => handleFontSize(-6)} title="Decrease text size">A-</button>
              <button type="button" className="gov-font-size-btn" onClick={() => handleFontSize(0)} title="Reset text size" style={{ opacity: fontSize === 100 ? 1 : 0.75 }}>A</button>
              <button type="button" className="gov-font-size-btn" onClick={() => handleFontSize(6)} title="Increase text size">A+</button>
            </span>
          </div>
        </div>
      </div>

      {/* Main NIC e-Office Navy Masthead */}
      <div className="nic-masthead-bar">
        <div className="nic-header-container" style={{ padding: '0.5rem 1.25rem', gap: '0.85rem' }}>
          {/* Brand */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.1rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="brand"
              onClick={() => navigate(homePath(user))}
              style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
            >
              <div className="nic-emblem-box">
                <Building2 size={20} />
              </div>
              <div>
                <div style={{ fontSize: '1.04rem', fontWeight: 800, color: '#ffffff', letterSpacing: '-0.01em', lineHeight: 1.15 }}>
                  e-Office <span style={{ color: '#fbbf24' }}>DMS</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: '#bfdbfe', fontWeight: 600 }}>
                  ಇ-ಕಡತ ಮತ್ತು ಟಪಾಲು ವ್ಯವಸ್ಥೆ · {user.departmentName || user.deptId}
                </div>
              </div>
            </button>

            {/* Primary Navigation */}
            <nav aria-label="Primary" style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexWrap: 'wrap' }}>
              {adminUser ? (
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className={`nic-nav-btn ${onAdmin ? 'is-active' : ''}`}
                >
                  <Settings size={14} /> Administration
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => navigate('/files')}
                    className={`nic-nav-btn ${onFiles && !onCreate ? 'is-active' : ''}`}
                  >
                    <FileText size={14} /> eFile Registry
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/receipts')}
                    className={`nic-nav-btn ${onReceipts ? 'is-active' : ''}`}
                  >
                    <Mail size={14} /> Receipt / Dak
                  </button>
                  <button
                    type="button"
                    onClick={onOpenNewFile}
                    className={`nic-nav-btn is-create ${onCreate ? 'is-active' : ''}`}
                  >
                    <Plus size={14} /> Create New File
                  </button>
                </>
              )}
              {canViewAudit && (
                <button
                  type="button"
                  onClick={() => navigate('/audit')}
                  className={`nic-nav-btn ${onAudit ? 'is-active' : ''}`}
                >
                  <Shield size={14} /> Audit Log
                </button>
              )}
            </nav>
          </div>

          {/* Search + Profile + Logout */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {!adminUser && (
              <div style={{ position: 'relative', width: 230, maxWidth: '100%' }}>
                <Search size={13} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: '#93c5fd' }} />
                <input
                  type="search"
                  aria-label="Search files by reference number or subject"
                  placeholder="Search eFile / Ref / Subject..."
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="nic-search-input"
                />
              </div>
            )}

            <ThemeToggle />

            {/* Profile Dropdown */}
            <div className="profile-wrap" ref={menuRef}>
              <button
                type="button"
                className="nic-profile-btn"
                onClick={() => setMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <span className="avatar avatar-sm" style={{ background: '#f59e0b', color: '#0f172a', fontWeight: 800 }}>
                  {getInitials(user.name)}
                </span>
                <span style={{ textAlign: 'left', lineHeight: 1.15 }}>
                  <strong style={{ display: 'block', fontSize: '0.76rem', color: '#ffffff' }}>{user.name}</strong>
                  <span style={{ fontSize: '0.64rem', color: '#bfdbfe' }}>{roleLabel(user.role)}</span>
                </span>
                <ChevronDown size={13} style={{ color: '#bfdbfe' }} />
              </button>
              {menuOpen && (
                <div className="profile-menu" role="menu">
                  <div style={{ padding: '0.5rem 0.75rem' }}>
                    <div style={{ fontWeight: 800, fontSize: '0.875rem' }}>{user.name}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-light)' }}>{user.email}</div>
                    <div style={{ marginTop: 6, fontSize: '0.7rem', fontWeight: 700, color: '#2563eb' }}>
                      {roleLabel(user.role)}
                    </div>
                    <span className="badge badge-submitted" style={{ marginTop: 6, display: 'inline-block' }}>
                      {user.departmentName || user.deptId}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => { logout(); navigate('/login'); }}
              className="nic-logout-btn"
              title="Log out"
            >
              <LogOut size={13} /> Log out
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
