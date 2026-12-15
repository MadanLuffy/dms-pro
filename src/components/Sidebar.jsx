import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Inbox,
  Send,
  FolderPlus,
  Archive,
  PauseCircle,
  Layers,
  Mail,
  Plus,
  Shield,
  Settings,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFiles } from '../context/FilesContext';
import { isAdmin } from '../utils/home';

export default function Sidebar({ onOpenNewFile }) {
  const { user } = useAuth();
  const { counts } = useFiles();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  if (!user) return null;
  const adminUser = isAdmin(user);
  const canViewAudit = user.role === 'SUPERADMIN' || user.role === 'CEO';
  const currentView = searchParams.get('view') || 'all';
  const onFilesList = location.pathname === '/files';
  const onReceipts = location.pathname.startsWith('/receipts');
  const onAudit = location.pathname.startsWith('/audit');
  const onAdmin = location.pathname.startsWith('/admin');

  const goView = (view) => {
    navigate(view === 'all' ? '/files' : `/files?view=${view}`);
  };

  return (
    <aside className="eoffice-sidebar" aria-label="e-Office Navigation">
      {!adminUser && (
        <>
          <div className="eoffice-sidebar-cta">
            <button
              type="button"
              onClick={onOpenNewFile}
              className="btn btn-primary"
              style={{ width: '100%', justifyContent: 'center', fontWeight: 700, fontSize: '0.82rem' }}
            >
              <Plus size={16} /> Create eFile · ಹೊಸ ಕಡತ
            </button>
          </div>

          <div className="eoffice-nav-group">
            <div className="eoffice-nav-heading">eFile · ಕಡತ ನಿರ್ವಹಣೆ</div>
            <button
              type="button"
              onClick={() => goView('inbox')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'inbox' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Inbox size={15} />
                <span>Inbox <small>ಒಳಬರುವ</small></span>
              </span>
              {counts.inbox > 0 && <span className="eoffice-nav-badge is-alert">{counts.inbox}</span>}
            </button>

            <button
              type="button"
              onClick={() => goView('sent')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'sent' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Send size={15} />
                <span>Sent <small>ಕಳುಹಿಸಿದ</small></span>
              </span>
              {counts.sent > 0 && <span className="eoffice-nav-badge">{counts.sent}</span>}
            </button>

            <button
              type="button"
              onClick={() => goView('created')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'created' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <FolderPlus size={15} />
                <span>Created <small>ರಚಿಸಿದ</small></span>
              </span>
              {counts.created > 0 && <span className="eoffice-nav-badge">{counts.created}</span>}
            </button>

            <button
              type="button"
              onClick={() => goView('parked')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'parked' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <PauseCircle size={15} />
                <span>Parked <small>ಸ್ಥಗಿತ</small></span>
              </span>
              {counts.parked > 0 && <span className="eoffice-nav-badge">{counts.parked}</span>}
            </button>

            <button
              type="button"
              onClick={() => goView('closed')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'closed' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Archive size={15} />
                <span>Closed <small>ಮುಕ್ತಾಯ</small></span>
              </span>
              {counts.closed > 0 && <span className="eoffice-nav-badge">{counts.closed}</span>}
            </button>

            <button
              type="button"
              onClick={() => goView('all')}
              className={`eoffice-nav-item ${onFilesList && currentView === 'all' ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Layers size={15} />
                <span>All Files <small>ಎಲ್ಲಾ ಕಡತಗಳು</small></span>
              </span>
              <span className="eoffice-nav-badge">{counts.all || 0}</span>
            </button>
          </div>

          <div className="eoffice-nav-group">
            <div className="eoffice-nav-heading">Receipt / Dak · ಟಪಾಲು</div>
            <button
              type="button"
              onClick={() => navigate('/receipts')}
              className={`eoffice-nav-item ${onReceipts ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Mail size={15} />
                <span>Dak Register <small>ಟಪಾಲು ವಹಿ</small></span>
              </span>
            </button>
          </div>
        </>
      )}

      {(adminUser || canViewAudit) && (
        <div className="eoffice-nav-group">
          <div className="eoffice-nav-heading">System · ಆಡಳಿತ</div>
          {adminUser && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className={`eoffice-nav-item ${onAdmin ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Settings size={15} />
                <span>Administration <small>ಆಡಳಿತ</small></span>
              </span>
            </button>
          )}
          {canViewAudit && (
            <button
              type="button"
              onClick={() => navigate('/audit')}
              className={`eoffice-nav-item ${onAudit ? 'is-active' : ''}`}
            >
              <span className="eoffice-nav-label">
                <Shield size={15} />
                <span>Audit Log <small>ಲೆಕ್ಕಪರಿಶೋಧನೆ</small></span>
              </span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
