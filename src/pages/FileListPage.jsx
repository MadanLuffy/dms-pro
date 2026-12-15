import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Filter,
  Eye,
  Inbox,
  Printer,
  RefreshCw,
  FolderArchive,
  Clock,
  CheckCircle2,
  ShieldAlert,
  Send,
  UserCheck,
} from 'lucide-react';
import { useFiles } from '../context/FilesContext';
import StatusBadge from '../components/StatusBadge';
import Spinner from '../components/Spinner';
import EmptyState from '../components/EmptyState';
import PaginationBar from '../components/PaginationBar';
import { formatDate, getDueMeta } from '../utils/format';

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All · ಎಲ್ಲಾ' },
  { value: 'DEPT_HEAD_REVIEW', label: 'Dept Review · ವಿಭಾಗ ಪರಿಶೀಲನೆ' },
  { value: 'CEO_REVIEW', label: 'MD / CEO · ವ್ಯವಸ್ಥಾಪಕ ನಿರ್ದೇಶಕರು' },
  { value: 'APPROVED', label: 'Approved · ಅನುಮೋದಿತ' },
  { value: 'RETURNED', label: 'Returned · ಹಿಂತಿರುಗಿಸಿದ' },
];

const VIEW_LABELS = {
  all: { en: 'All Registered eFiles', kn: 'ಎಲ್ಲಾ ಇ-ಕಡತಗಳು' },
  inbox: { en: 'My Desk / Inbox', kn: 'ನನ್ನ ಮೇಜು / ಒಳಬರುವ ಕಡತಗಳು' },
  sent: { en: 'Sent Files', kn: 'ಕಳುಹಿಸಿದ ಕಡತಗಳು' },
  created: { en: 'Created by Me', kn: 'ನಾನು ರಚಿಸಿದ ಕಡತಗಳು' },
  parked: { en: 'Parked Files', kn: 'ಸ್ಥಗಿತಗೊಳಿಸಿದ ಕಡತಗಳು' },
  closed: { en: 'Closed / Record Room', kn: 'ಮುಕ್ತಾಯಗೊಂಡ ಕಡತಗಳು' },
};

export default function FileListPage({ searchQuery = '' }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { files, loading, loadFiles, pagination, counts } = useFiles();
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const activeView = searchParams.get('view') || 'all';
  const setActiveView = (view) => {
    if (view === 'all') {
      searchParams.delete('view');
      setSearchParams(searchParams);
    } else {
      setSearchParams({ view });
    }
  };

  useEffect(() => {
    setPage(1);
  }, [selectedStatus, searchQuery, activeView]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadFiles({
        view: activeView,
        status: selectedStatus,
        q: searchQuery,
        page,
        pageSize: 50,
      });
    }, searchQuery ? 250 : 0);
    return () => clearTimeout(timer);
  }, [activeView, selectedStatus, searchQuery, page, loadFiles]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await loadFiles({
        view: activeView,
        status: selectedStatus,
        q: searchQuery,
        page,
        pageSize: 50,
      });
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // KPI Dashboard Counts
  const statCounts = useMemo(() => {
    if (counts && typeof counts.all === 'number') {
      return counts;
    }
    const c = { all: pagination.total || files.length, dept: 0, ceo: 0, approved: 0, inbox: 0, sent: 0 };
    for (const f of files) {
      if (f.status === 'DEPT_HEAD_REVIEW') c.dept++;
      else if (f.status === 'CEO_REVIEW') c.ceo++;
      else if (f.status === 'APPROVED') c.approved++;
    }
    return c;
  }, [counts, files, pagination.total]);

  const hasFilters = selectedStatus !== 'ALL' || searchQuery.trim() || activeView !== 'all';

  const emptyTitle = useMemo(() => {
    if (activeView === 'inbox') return 'Your eFile Inbox is clear.';
    if (activeView === 'sent') return 'No sent files currently in transit.';
    if (activeView === 'parked') return 'No parked files.';
    if (hasFilters) return 'No files match this filter.';
    return 'No files yet.';
  }, [hasFilters, activeView]);

  const viewMeta = VIEW_LABELS[activeView] || VIEW_LABELS.all;

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* 1. Executive KPI Dashboard */}
      <div className="gov-stat-grid">
        <button
          type="button"
          className={`gov-stat-card theme-navy ${activeView === 'inbox' ? 'is-active' : ''}`}
          onClick={() => { setSelectedStatus('ALL'); setActiveView(activeView === 'inbox' ? 'all' : 'inbox'); }}
          title="Files waiting on your desk (Inbox)"
        >
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
              My Inbox · ನನ್ನ ಮೇಜು
            </span>
            <span className="gov-stat-num">{statCounts.inbox ?? 0}</span>
          </div>
          <div className="gov-stat-icon-wrap">
            <Inbox size={22} />
          </div>
        </button>

        <button
          type="button"
          className={`gov-stat-card theme-amber ${selectedStatus === 'DEPT_HEAD_REVIEW' && activeView === 'all' ? 'is-active' : ''}`}
          onClick={() => { setActiveView('all'); setSelectedStatus('DEPT_HEAD_REVIEW'); }}
          title="Filter files pending Department Head review"
        >
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
              Dept Review · ವಿಭಾಗ ಹಂತ
            </span>
            <span className="gov-stat-num">{statCounts.dept ?? 0}</span>
          </div>
          <div className="gov-stat-icon-wrap">
            <Clock size={22} />
          </div>
        </button>

        <button
          type="button"
          className={`gov-stat-card theme-purple ${selectedStatus === 'CEO_REVIEW' && activeView === 'all' ? 'is-active' : ''}`}
          onClick={() => { setActiveView('all'); setSelectedStatus('CEO_REVIEW'); }}
          title="Filter files pending MD / CEO review"
        >
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
              MD / CEO · ಉನ್ನತ ಅನುಮೋದನೆ
            </span>
            <span className="gov-stat-num">{statCounts.ceo ?? 0}</span>
          </div>
          <div className="gov-stat-icon-wrap">
            <ShieldAlert size={22} />
          </div>
        </button>

        <button
          type="button"
          className={`gov-stat-card theme-green ${selectedStatus === 'APPROVED' || activeView === 'closed' ? 'is-active' : ''}`}
          onClick={() => { setActiveView('all'); setSelectedStatus('APPROVED'); }}
          title="Filter approved and closed files"
        >
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.78rem', fontWeight: 700 }}>
              Approved &amp; Closed · ಮುಕ್ತಾಯ
            </span>
            <span className="gov-stat-num">{statCounts.approved ?? 0}</span>
          </div>
          <div className="gov-stat-icon-wrap">
            <CheckCircle2 size={22} />
          </div>
        </button>
      </div>

      {/* 2. Enterprise Toolbar & Status Filter Strip */}
      <div className="glass-panel toolbar-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.8rem', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Filter size={14} style={{ color: '#0b4f8a' }} /> ಶೋಧಕ / Status:
          </span>
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`filter-chip ${selectedStatus === opt.value ? 'is-active' : ''}`}
              onClick={() => setSelectedStatus(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="btn btn-secondary btn-sm"
            title="Refresh Registry"
            disabled={refreshing}
          >
            <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
            ತಾಜಾಗೊಳಿಸಿ (Refresh)
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="btn btn-secondary btn-sm"
            title="Print File Movement Register"
          >
            <Printer size={13} />
            ವಹಿ ಮುದ್ರಿಸಿ (Print Register)
          </button>
        </div>
      </div>

      {/* 3. eFile Movement Register Card */}
      <div className="surface-card" style={{ overflow: 'hidden', borderTop: '2px solid var(--primary)' }}>
        <div style={{ padding: '0.75rem 1.1rem', background: 'var(--bg-muted)', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FolderArchive size={16} style={{ color: 'var(--primary)' }} />
            <span style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--text-main)' }}>
              {viewMeta.en} <span style={{ fontWeight: 600, color: 'var(--text-light)', fontSize: '0.78rem' }}>· {viewMeta.kn}</span>
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.76rem', color: 'var(--text-light)', fontWeight: 600 }}>
            <span>Showing: <strong style={{ color: 'var(--text-main)' }}>{pagination.total || files.length}</strong></span>
            <span>·</span>
            <span>All Files: <strong style={{ color: 'var(--text-main)' }}>{statCounts.all ?? files.length}</strong></span>
          </div>
        </div>

        {loading ? (
          <Spinner label="Loading eFiles..." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 165 }}>ಕಡತ ಸಂಖ್ಯೆ / File No</th>
                  <th>ವಿಷಯ / Subject</th>
                  <th style={{ minWidth: 165 }}>ಪ್ರಸ್ತುತ ಹಂತ / Desk Of</th>
                  <th style={{ minWidth: 150 }}>ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ / Status</th>
                  <th style={{ textAlign: 'right', minWidth: 120 }}>ಕ್ರಮ / Action</th>
                </tr>
              </thead>
              <tbody>
                {files.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '2.5rem', cursor: 'default' }}>
                      <EmptyState
                        icon={activeView === 'sent' ? Send : Inbox}
                        title={emptyTitle}
                        hint={hasFilters ? 'Try switching desk view or clearing filters.' : 'Use Create eFile to initiate a new file.'}
                      />
                    </td>
                  </tr>
                ) : (
                  files.map((file) => (
                    <tr
                      key={file.id}
                      onClick={() => navigate(`/files/${file.id}`)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/files/${file.id}`); } }}
                      tabIndex={0}
                    >
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                          {file.eFileNo && (
                            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0b4f8a', fontFamily: 'var(--font-mono)' }}>
                              {file.eFileNo}
                            </span>
                          )}
                          <span className="ref-no" style={{ fontWeight: 800 }}>{file.refNo}</span>
                          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                            {file.priority && (
                              <span className={`priority-tag priority-${file.priority?.toLowerCase()}`} style={{ fontSize: '0.62rem' }}>
                                {file.priority}
                              </span>
                            )}
                            {file.secrecy && file.secrecy !== 'INTERNAL' && (
                              <span className={`secrecy-pill secrecy-${file.secrecy?.toLowerCase()}`} style={{ fontSize: '0.62rem' }}>
                                {file.secrecy}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 800, color: 'var(--text-main)', fontSize: '0.88rem' }}>{file.subject}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-light)', marginTop: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span className="badge badge-submitted" style={{ fontSize: '0.66rem', padding: '0.1rem 0.45rem' }}>
                            {file.creator?.departmentName || file.creator?.deptId || 'Section'}
                          </span>
                          {file.category && file.category !== 'GENERAL' && (
                            <span style={{ fontSize: '0.66rem', fontWeight: 700, padding: '0.1rem 0.4rem', borderRadius: 4, background: 'var(--bg-muted)', color: 'var(--text-muted)' }}>
                              {file.category}
                            </span>
                          )}
                          <span>ಪ್ರಾರಂಭಿಸಿದವರು: <strong>{file.creator?.name}</strong></span>
                          {file.createdAt && <span>· {formatDate(file.createdAt)}</span>}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', fontSize: '0.78rem' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontWeight: 700, color: 'var(--text-main)' }}>
                            <UserCheck size={13} style={{ color: 'var(--primary)' }} />
                            {file.assignedOfficer?.name || file.creator?.name || 'Unassigned'}
                          </span>
                          {file.lastMovement && (
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-light)' }}>
                              {file.lastMovement.action.replace(/_/g, ' ')} · {formatDate(file.lastMovement.createdAt)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={file.status} />
                        {file.isParked && (
                          <div style={{ fontSize: '0.65rem', fontWeight: 700, color: '#b45309', marginTop: 3 }}>
                            PAUSED / PARKED
                          </div>
                        )}
                        {(() => {
                          const due = getDueMeta(file.dueDate, file.status);
                          if (!due) return null;
                          return (
                            <div style={{
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              marginTop: 3,
                              display: 'inline-block',
                              padding: '0.06rem 0.35rem',
                              borderRadius: 3,
                              background: due.tone === 'overdue' ? '#fee2e2' : due.tone === 'today' ? '#fef3c7' : '#e0f2fe',
                              color: due.tone === 'overdue' ? '#b91c1c' : due.tone === 'today' ? '#92400e' : '#0369a1',
                            }}>
                              {due.label}
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); navigate(`/files/${file.id}`); }}
                          className="btn btn-primary btn-sm"
                          style={{ padding: '0.4rem 0.85rem' }}
                        >
                          <Eye size={14} /> Open File
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar
              page={pagination.page}
              pageSize={pagination.pageSize}
              total={pagination.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>
    </div>
  );
}
