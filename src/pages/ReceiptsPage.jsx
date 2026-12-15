import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Mail,
  Plus,
  Search,
  FilePlus,
  Send,
  FolderOpen,
  Paperclip,
  Eye,
  X,
  Loader2,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import Spinner from '../components/Spinner';
import EmptyState from '../components/EmptyState';
import Modal from '../components/Modal';
import DocumentPreview from '../components/DocumentPreview';
import ErrorBoundary from '../components/ErrorBoundary';
import { formatDate, roleLabel } from '../utils/format';

const MODES = [
  { value: 'POST', label: 'Speed Post / Registered Post (ಅಂಚೆ)' },
  { value: 'EMAIL', label: 'Official Email (ಇ-ಮೇಲ್)' },
  { value: 'HAND', label: 'By Hand / Counter (ಕೈಯಾರೆ)' },
  { value: 'COURIER', label: 'Courier (ಕೊರಿಯರ್)' },
];

const CATEGORIES = ['GENERAL', 'HR', 'FINANCE', 'POLICY', 'LEGAL', 'PROCUREMENT'];
const PRIORITIES = ['NORMAL', 'HIGH', 'URGENT', 'LOW'];

export default function ReceiptsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [receipts, setReceipts] = useState([]);
  const [counts, setCounts] = useState({ all: 0, pending: 0, putUp: 0, inbox: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState([]);
  const [files, setFiles] = useState([]);

  // Diarise modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderOrg, setSenderOrg] = useState('');
  const [mode, setMode] = useState('POST');
  const [category, setCategory] = useState('GENERAL');
  const [priority, setPriority] = useState('NORMAL');
  const [remarks, setRemarks] = useState('');
  const [holderId, setHolderId] = useState('');
  const [scanFile, setScanFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const scanInputRef = useRef(null);

  // Preview state
  const [activeReceipt, setActiveReceipt] = useState(null);

  // Put up modal state
  const [putUpTarget, setPutUpTarget] = useState(null);
  const [putUpMode, setPutUpMode] = useState('new');
  const [putUpSubject, setPutUpSubject] = useState('');
  const [putUpOfficerId, setPutUpOfficerId] = useState('');
  const [putUpExistingFileId, setPutUpExistingFileId] = useState('');
  const [putUpNote, setPutUpNote] = useState('');
  const [putUpBusy, setPutUpBusy] = useState(false);

  // Forward modal state
  const [forwardTarget, setForwardTarget] = useState(null);
  const [forwardUserId, setForwardUserId] = useState('');
  const [forwardRemarks, setForwardRemarks] = useState('');
  const [forwardBusy, setForwardBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.receipts.list({ status: statusFilter, q: search });
      setReceipts(data.receipts || []);
      if (data.counts) setCounts(data.counts);
    } catch (err) {
      toast(err.message || 'Failed to load Dak receipts', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, toast]);

  useEffect(() => {
    const t = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  useEffect(() => {
    api.meta.users().then(({ users: u }) => setUsers(u || [])).catch(() => {});
    api.files.list({ pageSize: 100 }).then((d) => setFiles(d.files || [])).catch(() => {});
  }, []);

  const officers = users.filter((u) => u.role !== 'SUPERADMIN');

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!subject.trim() || !senderName.trim()) {
      toast('Subject and Sender Name are required', 'error');
      return;
    }
    setBusy(true);
    try {
      const { receipt } = await api.receipts.create({
        subject: subject.trim(),
        senderName: senderName.trim(),
        senderOrg: senderOrg.trim(),
        mode,
        category,
        priority,
        remarks: remarks.trim(),
        holderId: holderId || user?.id,
        attachment: scanFile,
      });
      toast(`Dak ${receipt.diaryNo} diarised`, 'success');
      setCreateOpen(false);
      setSubject('');
      setSenderName('');
      setSenderOrg('');
      setRemarks('');
      setScanFile(null);
      setActiveReceipt(receipt);
      await load();
    } catch (err) {
      toast(err.message || 'Could not diarise receipt', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openPutUp = (receipt) => {
    setPutUpTarget(receipt);
    setPutUpMode('new');
    setPutUpSubject(receipt.subject);
    const defaultHead = officers.find((o) => o.role === 'DEPT_HEAD' && o.deptId === user?.deptId);
    setPutUpOfficerId(defaultHead?.id || '');
    setPutUpExistingFileId(files[0]?.id || '');
    setPutUpNote(
      `Put up Dak Receipt ${receipt.diaryNo} received from ${receipt.senderName}${receipt.senderOrg ? ` (${receipt.senderOrg})` : ''} as Paper Under Consideration (PUC) for kind perusal and orders.`
    );
  };

  const handlePutUpSubmit = async (e) => {
    e.preventDefault();
    if (!putUpTarget) return;
    setPutUpBusy(true);
    try {
      const res = await api.receipts.putUp(putUpTarget.id, {
        mode: putUpMode,
        fileId: putUpMode === 'existing' ? putUpExistingFileId : undefined,
        subject: putUpSubject.trim(),
        assignedOfficerId: putUpOfficerId || undefined,
        initialNote: putUpNote.trim(),
      });
      toast(`Dak ${putUpTarget.diaryNo} put up as PUC in ${res.file.refNo}`, 'success');
      setPutUpTarget(null);
      navigate(`/files/${res.file.id}`);
    } catch (err) {
      toast(err.message || 'Could not put up Dak in file', 'error');
    } finally {
      setPutUpBusy(false);
    }
  };

  const handleForwardSubmit = async (e) => {
    e.preventDefault();
    if (!forwardTarget || !forwardUserId) return;
    setForwardBusy(true);
    try {
      await api.receipts.forward(forwardTarget.id, {
        toUserId: forwardUserId,
        remarks: forwardRemarks.trim(),
      });
      toast(`Dak ${forwardTarget.diaryNo} forwarded`, 'success');
      setForwardTarget(null);
      setForwardRemarks('');
      await load();
    } catch (err) {
      toast(err.message || 'Could not forward Dak', 'error');
    } finally {
      setForwardBusy(false);
    }
  };

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
      {/* Header Banner */}
      <div className="glass-panel" style={{ padding: '1rem 1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.8rem' }}>
        <div>
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--primary)' }}>
            Central Receipt Unit (CRU) · ಕೇಂದ್ರ ಸ್ವೀಕೃತಿ ಘಟಕ
          </div>
          <h1 style={{ margin: '0.1rem 0 0', fontSize: '1.15rem', fontWeight: 800 }}>
            Receipt / Dak Register <span style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-light)' }}>· ಟಪಾಲು / ಸ್ವೀಕೃತಿ ವಹಿ</span>
          </h1>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
          <Plus size={16} /> Diarise New Dak · ಹೊಸ ಟಪಾಲು
        </button>
      </div>

      {/* KPI Strip */}
      <div className="gov-stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <button type="button" className={`gov-stat-card theme-navy ${statusFilter === 'ALL' ? 'is-active' : ''}`} onClick={() => setStatusFilter('ALL')}>
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.76rem', fontWeight: 700 }}>Total Receipts · ಒಟ್ಟು ಟಪಾಲು</span>
            <span className="gov-stat-num">{counts.all}</span>
          </div>
          <div className="gov-stat-icon-wrap"><Mail size={20} /></div>
        </button>
        <button type="button" className={`gov-stat-card theme-amber ${statusFilter === 'PENDING' ? 'is-active' : ''}`} onClick={() => setStatusFilter('PENDING')}>
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.76rem', fontWeight: 700 }}>Pending Action · ಬಾಕಿ ಇರುವುದು</span>
            <span className="gov-stat-num">{counts.pending}</span>
          </div>
          <div className="gov-stat-icon-wrap"><Clock size={20} /></div>
        </button>
        <button type="button" className={`gov-stat-card theme-green ${statusFilter === 'PUT_UP' ? 'is-active' : ''}`} onClick={() => setStatusFilter('PUT_UP')}>
          <div className="gov-stat-content">
            <span className="gov-stat-label-en" style={{ fontSize: '0.76rem', fontWeight: 700 }}>Put Up in eFile · ಕಡತಕ್ಕೆ ಸೇರಿಸಿದ</span>
            <span className="gov-stat-num">{counts.putUp}</span>
          </div>
          <div className="gov-stat-icon-wrap"><CheckCircle2 size={20} /></div>
        </button>
      </div>

      {/* Search & Register */}
      <div className="file-detail-grid" style={{ gridTemplateColumns: activeReceipt ? 'minmax(0, 1.2fr) minmax(0, 1fr)' : '1fr', gap: '1rem' }}>
        <div className="surface-card" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', background: 'var(--bg-muted)' }}>
            <span style={{ fontWeight: 800, fontSize: '0.86rem' }}>Dak Diary Entries</span>
            <div style={{ position: 'relative', width: 250, maxWidth: '100%' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
              <input
                type="search"
                className="field-control"
                placeholder="Search Diary No / Sender / Subject..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ paddingLeft: '2rem', height: 34, fontSize: '0.8rem' }}
              />
            </div>
          </div>

          {loading ? (
            <Spinner label="Loading Dak register..." />
          ) : receipts.length === 0 ? (
            <div style={{ padding: '2.5rem' }}>
              <EmptyState icon={Mail} title="No Dak receipts found" hint="Click 'Diarise New Dak' to register incoming correspondence or letters." />
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Diary No · ದಿನಚರಿ ಸಂಖ್ಯೆ</th>
                    <th>Subject &amp; Sender · ವಿಷಯ ಮತ್ತು ಕಳುಹಿಸಿದವರು</th>
                    <th>Desk / Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((r) => (
                    <tr key={r.id} onClick={() => setActiveReceipt(r)} style={{ cursor: 'pointer', background: activeReceipt?.id === r.id ? 'var(--primary-light)' : undefined }}>
                      <td>
                        <div className="ref-no" style={{ fontWeight: 800 }}>{r.diaryNo}</div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-light)', marginTop: 2 }}>
                          {r.mode} · {formatDate(r.receivedDate)}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>{r.subject}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          From: <strong>{r.senderName}</strong>{r.senderOrg ? ` (${r.senderOrg})` : ''}
                        </div>
                        {r.filename && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--primary)', marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Paperclip size={11} /> {r.filename}
                          </div>
                        )}
                      </td>
                      <td>
                        <div>
                          <span className={`badge ${r.status === 'PUT_UP' ? 'badge-approved' : 'badge-submitted'}`}>
                            {r.status === 'PUT_UP' ? 'PUT UP IN FILE' : 'PENDING'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-light)', marginTop: 3 }}>
                          Desk: {r.holder?.name || '—'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {r.putUpFile ? (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate(`/files/${r.putUpFile.id}`)}>
                              <FolderOpen size={13} /> {r.putUpFile.refNo}
                            </button>
                          ) : (
                            <>
                              <button type="button" className="btn btn-primary btn-sm" onClick={() => openPutUp(r)} title="Put Up in eFile as PUC">
                                <FilePlus size={13} /> Put Up (PUC)
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  setForwardTarget(r);
                                  setForwardUserId(officers[0]?.id || '');
                                }}
                                title="Forward Dak to Officer"
                              >
                                <Send size={13} />
                              </button>
                            </>
                          )}
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveReceipt(r)} title="Preview Scan">
                            <Eye size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Scan Preview Pane */}
        {activeReceipt && (
          <div className="surface-card" style={{ padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--primary)' }}>{activeReceipt.diaryNo}</div>
                <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>{activeReceipt.subject}</div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setActiveReceipt(null)} aria-label="Close preview">
                <X size={16} />
              </button>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <div><strong>Sender:</strong> {activeReceipt.senderName}{activeReceipt.senderOrg ? ` · ${activeReceipt.senderOrg}` : ''}</div>
              <div><strong>Mode:</strong> {activeReceipt.mode} · <strong>Priority:</strong> {activeReceipt.priority} · <strong>Received:</strong> {formatDate(activeReceipt.receivedDate)}</div>
              {activeReceipt.remarks && <div><strong>Remarks:</strong> {activeReceipt.remarks}</div>}
            </div>
            <div className="preview-shell" style={{ minHeight: 460, height: 500 }}>
              <ErrorBoundary>
                <DocumentPreview
                  attachment={
                    activeReceipt.fileUrl
                      ? {
                          id: activeReceipt.id,
                          filename: activeReceipt.filename || activeReceipt.diaryNo,
                          fileUrl: activeReceipt.fileUrl,
                          mimeType: activeReceipt.mimeType || 'application/pdf',
                        }
                      : null
                  }
                />
              </ErrorBoundary>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Diarise New Dak */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Diarise Incoming Receipt / Dak · ಹೊಸ ಟಪಾಲು ದಾಖಲೆ" width={580}>
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label htmlFor="dak-subject" className="field-label">Subject / ವಿಷಯ *</label>
            <input id="dak-subject" className="field-control" required value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Grant sanction letter from Directorate" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label htmlFor="dak-sender" className="field-label">Sender Name / ಕಳುಹಿಸಿದವರು *</label>
              <input id="dak-sender" className="field-control" required value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="Officer / Citizen Name" />
            </div>
            <div>
              <label htmlFor="dak-org" className="field-label">Organization / Office</label>
              <input id="dak-org" className="field-control" value={senderOrg} onChange={(e) => setSenderOrg(e.target.value)} placeholder="Dept / External Org" />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label htmlFor="dak-mode" className="field-label">Delivery Mode</label>
              <select id="dak-mode" className="field-control" value={mode} onChange={(e) => setMode(e.target.value)}>
                {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="dak-cat" className="field-label">Category</label>
              <select id="dak-cat" className="field-control" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="dak-prio" className="field-label">Priority</label>
              <select id="dak-prio" className="field-control" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="dak-holder" className="field-label">Assign to Desk (optional)</label>
            <select id="dak-holder" className="field-control" value={holderId} onChange={(e) => setHolderId(e.target.value)}>
              <option value="">My Desk ({user?.name})</option>
              {officers.map((o) => <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="dak-remarks" className="field-label">Remarks</label>
            <textarea id="dak-remarks" className="field-control" rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Brief summary or letter reference no..." />
          </div>
          <div>
            <label className="field-label">Scanned Letter / Document (PDF / Image)</label>
            <input ref={scanInputRef} type="file" accept=".pdf,application/pdf,image/*,.docx" onChange={(e) => setScanFile(e.target.files?.[0] || null)} style={{ display: 'none' }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => scanInputRef.current?.click()}>
                <Paperclip size={14} /> {scanFile ? 'Change Scan' : 'Upload Scanned Dak'}
              </button>
              {scanFile && <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--primary)' }}>{scanFile.name}</span>}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} Diarise Dak
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Put Up in File (PUC) */}
      <Modal open={!!putUpTarget} onClose={() => setPutUpTarget(null)} title={`Put Up Dak ${putUpTarget?.diaryNo || ''} as PUC`} width={560}>
        <form onSubmit={handlePutUpSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" className={`filter-chip ${putUpMode === 'new' ? 'is-active' : ''}`} onClick={() => setPutUpMode('new')}>
              Create New eFile (PUC)
            </button>
            <button type="button" className={`filter-chip ${putUpMode === 'existing' ? 'is-active' : ''}`} onClick={() => setPutUpMode('existing')}>
              Attach to Existing eFile
            </button>
          </div>

          {putUpMode === 'new' ? (
            <>
              <div>
                <label className="field-label">New eFile Subject *</label>
                <input className="field-control" required value={putUpSubject} onChange={(e) => setPutUpSubject(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Forward File To</label>
                <select className="field-control" value={putUpOfficerId} onChange={(e) => setPutUpOfficerId(e.target.value)}>
                  <option value="">Keep on my desk / default Dept Head</option>
                  {officers.filter((o) => o.id !== user?.id).map((o) => (
                    <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">Opening Green Note</label>
                <textarea className="field-control" rows={3} value={putUpNote} onChange={(e) => setPutUpNote(e.target.value)} />
              </div>
            </>
          ) : (
            <div>
              <label className="field-label">Select Existing eFile *</label>
              <select className="field-control" required value={putUpExistingFileId} onChange={(e) => setPutUpExistingFileId(e.target.value)}>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>{f.refNo} — {f.subject}</option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setPutUpTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-success" disabled={putUpBusy}>
              {putUpBusy ? <Loader2 size={15} className="spin" /> : <FilePlus size={15} />} Put Up as PUC
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Forward Dak */}
      <Modal open={!!forwardTarget} onClose={() => setForwardTarget(null)} title={`Forward Dak ${forwardTarget?.diaryNo || ''}`} width={460}>
        <form onSubmit={handleForwardSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label className="field-label">Send To Officer *</label>
            <select className="field-control" required value={forwardUserId} onChange={(e) => setForwardUserId(e.target.value)}>
              {officers.filter((o) => o.id !== user?.id).map((o) => (
                <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label">Remarks</label>
            <textarea className="field-control" rows={2} value={forwardRemarks} onChange={(e) => setForwardRemarks(e.target.value)} placeholder="For necessary action..." />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setForwardTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={forwardBusy}>
              {forwardBusy ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Forward Dak
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
