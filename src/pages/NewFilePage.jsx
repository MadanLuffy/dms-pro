import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Send, User, X, Loader2, Paperclip, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { wrapLocalFiles, toUploadFiles, removePendingFile } from '../utils/pendingFiles';
import { roleLabel } from '../utils/format';

const PRIORITIES = [
  { value: 'NORMAL', label: 'Normal (ಸಾಮಾನ್ಯ)' },
  { value: 'HIGH', label: 'High / Immediate (ತುರ್ತು)' },
  { value: 'URGENT', label: 'Most Urgent / Out Today (ಅತಿ ತುರ್ತು)' },
  { value: 'LOW', label: 'Low (ಕಡಿಮೆ)' },
];

const SECRECY_LEVELS = [
  { value: 'INTERNAL', label: 'Internal (ಆಂತರಿಕ)' },
  { value: 'OPEN', label: 'Open (ಸಾರ್ವಜನಿಕ)' },
  { value: 'CONFIDENTIAL', label: 'Confidential (ಗೌಪ್ಯ)' },
  { value: 'SECRET', label: 'Secret (ಅತಿ ಗೌಪ್ಯ)' },
];

const CATEGORIES = [
  { value: 'GENERAL', label: 'General (ಸಾಮಾನ್ಯ)' },
  { value: 'HR', label: 'Human Resources (ಮಾನವ ಸಂಪನ್ಮೂಲ)' },
  { value: 'FINANCE', label: 'Finance & Accounts (ಹಣಕಾಸು)' },
  { value: 'POLICY', label: 'Policy & Administration (ನೀತಿ)' },
  { value: 'PROCUREMENT', label: 'Procurement & Stores (ಖರೀದಿ)' },
  { value: 'LEGAL', label: 'Legal (ಕಾನೂನು)' },
];

const DOC_TYPES = [
  { value: 'PUC', label: 'PUC — Paper Under Consideration' },
  { value: 'CORRESPONDENCE', label: 'Correspondence / Letter' },
  { value: 'DFA', label: 'DFA — Draft for Approval' },
  { value: 'ANNEXURE', label: 'Annexure / Supporting' },
];

export default function NewFilePage({ onClose }) {
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [priority, setPriority] = useState('NORMAL');
  const [secrecy, setSecrecy] = useState('INTERNAL');
  const [dueDate, setDueDate] = useState('');
  const [docType, setDocType] = useState('PUC');
  const [assignedOfficerId, setAssignedOfficerId] = useState('');
  const [initialNoteTitle, setInitialNoteTitle] = useState('');
  const [initialNote, setInitialNote] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    api.meta.users().then(({ users: u }) => setUsers(u || [])).catch(() => {});
  }, []);

  const availableOfficers = users.filter((u) => {
    if (u.id === user?.id) return false;
    if (user?.role === 'STAFF') {
      return u.role === 'DEPT_HEAD';
    }
    return ['DEPT_HEAD', 'CEO'].includes(u.role);
  });

  const close = () => (onClose ? onClose() : navigate('/files'));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!subject.trim()) {
      setError('Subject title is required.');
      return;
    }
    setBusy(true);
    try {
      const fullInitialNote = initialNoteTitle.trim()
        ? (initialNote.trim() ? `Title: ${initialNoteTitle.trim()}\n\n${initialNote.trim()}` : `Title: ${initialNoteTitle.trim()}`)
        : initialNote.trim();

      const myDeptHead = users.find((u) => u.role === 'DEPT_HEAD' && u.deptId === user?.deptId);
      const targetOfficerId = user?.role === 'STAFF' ? (myDeptHead?.id || null) : (assignedOfficerId || null);

      const { file } = await api.files.create({
        subject: subject.trim().toUpperCase(),
        category,
        priority,
        secrecy,
        dueDate: dueDate || undefined,
        docType,
        assignedOfficerId: targetOfficerId,
        initialNote: fullInitialNote,
        attachments: toUploadFiles(attachments),
      });
      toast(`File ${file.refNo}${file.eFileNo ? ` (${file.eFileNo})` : ''} created`, 'success');
      if (onClose) onClose();
      navigate(`/files/${file.id}`, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ maxWidth: 760, maxHeight: '92vh', padding: 0, overflow: 'hidden', border: '1px solid var(--border-color)', borderRadius: 14, boxShadow: '0 16px 40px rgba(0, 0, 0, 0.15)' }}>
        <div className="modal-hero" style={{ background: 'linear-gradient(135deg, #1d4ed8 0%, #0b4f8a 100%)', padding: '1.1rem 1.4rem' }}>
          <div>
            <div style={{ fontSize: '0.74rem', color: '#93c5fd', fontWeight: 600 }}>e-Office File Cover · ಹೊಸ ಇ-ಕಡತ ರಚನೆ</div>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 800, margin: '0.15rem 0 0', color: '#ffffff' }}>
              Create New eFile
            </h3>
            <p style={{ fontSize: '0.8rem', color: '#e2e8f0', margin: '0.2rem 0 0 0' }}>
              Set file classification, priority, opening Green Note, and attach PUC / correspondence.
            </p>
          </div>
          <button onClick={close} aria-label="Close" className="btn btn-secondary btn-sm" style={{ padding: '0.35rem', background: 'rgba(255,255,255,0.18)', border: 'none', color: '#ffffff' }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '1.35rem 1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: 'calc(92vh - 90px)' }}>
          {error && <div role="alert" className="alert alert-error">{error}</div>}

          <div>
            <label htmlFor="subject" className="field-label" style={{ fontWeight: 800, fontSize: '0.78rem' }}>
              ಕಡತದ ವಿಷಯ / File Subject *
            </label>
            <input id="subject" className="field-control" type="text" required autoFocus placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value.toUpperCase())} style={{ fontWeight: 600, fontSize: '0.95rem' }} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.75rem' }}>
            <div>
              <label htmlFor="file-category" className="field-label">Category · ವರ್ಗ</label>
              <select id="file-category" className="field-control" value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="file-priority" className="field-label">Priority · ಆದ್ಯತೆ</label>
              <select id="file-priority" className="field-control" value={priority} onChange={(e) => setPriority(e.target.value)}>
                {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="file-secrecy" className="field-label">Secrecy · ಗೋಪ್ಯತೆ</label>
              <select id="file-secrecy" className="field-control" value={secrecy} onChange={(e) => setSecrecy(e.target.value)}>
                {SECRECY_LEVELS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="file-due-date" className="field-label">Due Date · ಕೊನೆಯ ದಿನಾಂಕ</label>
              <input id="file-due-date" type="date" className="field-control" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          {user?.role !== 'STAFF' && (
            <div>
              <label htmlFor="recipient" className="field-label">
                <User size={15} style={{ display: 'inline', marginRight: 4, verticalAlign: '-2px', color: 'var(--primary)' }} />
                Forward To Officer · ಮುಂದಿನ ಅಧಿಕಾರಿ (optional)
              </label>
              <select id="recipient" className="field-control" value={assignedOfficerId} onChange={(e) => setAssignedOfficerId(e.target.value)} style={{ fontWeight: 600 }}>
                <option value="">— Keep on my desk / Not assigned —</option>
                {availableOfficers.map((o) => (
                  <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)} - {o.departmentName || o.deptId})</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="initial-note-title" className="field-label">Opening Note Subject (optional)</label>
            <input
              id="initial-note-title"
              className="field-control"
              type="text"
              placeholder="e.g. Proposal for sanction / HR clearance note"
              value={initialNoteTitle}
              onChange={(e) => setInitialNoteTitle(e.target.value)}
              style={{ fontWeight: 600 }}
            />
          </div>

          <div>
            <label htmlFor="initial-note" className="field-label">Opening Green Note (ಹಸಿರು ಟಿಪ್ಪಣಿ - optional)</label>
            <textarea id="initial-note" className="field-control" rows={3} placeholder="Write the opening note for the Green Sheet..." value={initialNote} onChange={(e) => setInitialNote(e.target.value)} />
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
              <label className="field-label" style={{ margin: 0 }}>Attach Correspondence / PUC (ಪತ್ರಗಳು - optional)</label>
              <select className="field-control" value={docType} onChange={(e) => setDocType(e.target.value)} style={{ width: 'auto', height: 30, fontSize: '0.75rem', padding: '0.15rem 0.5rem' }}>
                {DOC_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            <input
              ref={fileInputRef}
              id="initial-attachments"
              type="file"
              multiple
              accept=".pdf,application/pdf,.docx,.xlsx,.csv,image/*"
              onChange={(e) => {
                const wrapped = wrapLocalFiles(e.target.files);
                setAttachments((prev) => [...prev, ...wrapped]);
                e.target.value = '';
              }}
              style={{ display: 'none' }}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileInputRef.current?.click()}>
              <Paperclip size={14} /> Attach Documents
            </button>
            {attachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.65rem' }}>
                {attachments.map((a) => (
                  <div key={a.id} className="pending-file">
                    <span style={{ fontWeight: 600, color: 'var(--primary-deep)' }}>{docType}: {a.name}</span>
                    <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setAttachments((prev) => removePendingFile(prev, a.id))} style={{ border: 'none', background: 'transparent', color: 'var(--danger)', cursor: 'pointer' }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.9rem' }}>
            <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
            <button type="submit" disabled={busy} className="btn btn-primary" style={{ padding: '0.55rem 1.2rem' }}>
              {busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Create eFile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
