import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  Shield,
  ShieldCheck,
  Check,
  X,
  Paperclip,
  Send,
  Trash2,
  ChevronRight,
  ChevronLeft,
  RefreshCw,
  Loader2,
  PenLine,
  UserCog,
  MoreHorizontal,
  FileText,
  Clock,
  Printer,
  Undo2,
  PauseCircle,
  PlayCircle,
  Upload,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import { api, fetchAttachment } from '../lib/api';
import { EVENT_NAMES } from '../lib/events';
import { connectSocket, getSocket } from '../lib/socket';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { useFiles } from '../context/FilesContext';
import StatusBadge from '../components/StatusBadge';
import Modal from '../components/Modal';
import Spinner from '../components/Spinner';
import DocumentPreview from '../components/DocumentPreview';
import AttachmentChip from '../components/AttachmentChip';
import ErrorBoundary from '../components/ErrorBoundary';
import { formatDate, formatBytes, roleLabel, getDueMeta } from '../utils/format';
import { wrapLocalFiles, toUploadFiles, removePendingFile } from '../utils/pendingFiles';
import { canDeleteSubjectFile } from '../utils/files';

function nestNoteTree(notes = []) {
  if (!notes.length) return [];
  if (!notes.some((n) => n.parentId)) return notes;
  const nodes = notes.map((n) => ({ ...n, replies: [] }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const roots = [];
  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId)) byId.get(node.parentId).replies.push(node);
    else roots.push(node);
  }
  return roots;
}

function parseNoteContent(rawContent = '') {
  const str = String(rawContent || '');
  const titleMatch = str.match(/^Title:\s*(.+?)(?:\r?\n\r?\n|$)/i);
  if (titleMatch) {
    const title = titleMatch[1].trim();
    const body = str.slice(titleMatch[0].length).trim();
    return { title, body: body || title };
  }
  return { title: null, body: str };
}

const DOC_TYPE_LABELS = {
  PUC: 'PUC',
  CORRESPONDENCE: 'CORR',
  ANNEXURE: 'ANNX',
  DFA: 'DFA',
};

export default function FileDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const { refreshFile, loadFiles } = useFiles();

  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Inline Note Editor state
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteAttachments, setNewNoteAttachments] = useState([]);
  const [editingDraft, setEditingDraft] = useState(null);
  const [forwardRecipient, setForwardRecipient] = useState('');
  const [noteModal, setNoteModal] = useState(false);
  const [noteMode, setNoteMode] = useState('green');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteSearch, setNoteSearch] = useState('');

  // Approval / Return modal
  const [commentModal, setCommentModal] = useState(null);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);

  // Forward File modal (e-Office Send)
  const [sendOpen, setSendOpen] = useState(false);
  const [sendToId, setSendToId] = useState('');
  const [sendRemarks, setSendRemarks] = useState('');
  const [sendPriority, setSendPriority] = useState('NORMAL');
  const [sendAsNote, setSendAsNote] = useState(true);
  const [sendBusy, setSendBusy] = useState(false);

  // Pull back & Park
  const [pullBackBusy, setPullBackBusy] = useState(false);
  const [parkBusy, setParkBusy] = useState(false);

  // Right pane tabs: 'correspondence' | 'dfa' | 'movements'
  const [rightTab, setRightTab] = useState('correspondence');
  const [corrFilter, setCorrFilter] = useState('ALL');
  const [uploadDocType, setUploadDocType] = useState('CORRESPONDENCE');
  const [uploadingDocs, setUploadingDocs] = useState(false);
  const [dfaBusyId, setDfaBusyId] = useState('');

  // Other modals
  const [users, setUsers] = useState([]);
  const [confirmDeptIds, setConfirmDeptIds] = useState([]);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignId, setReassignId] = useState('');
  const [reassignBusy, setReassignBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState('');
  const [activeAttachment, setActiveAttachment] = useState(null);

  const fileInputRef = useRef(null);
  const corrUploadRef = useRef(null);
  const menuRef = useRef(null);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const { file: f } = await api.files.get(id);
      setFile(f);
    } catch (err) {
      if (!silent) setError(err.message || 'Failed to load file');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    api.meta.users().then(({ users: u }) => setUsers(u || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  useEffect(() => {
    const socket = getSocket() || connectSocket();
    if (!socket) return;
    const reload = (payload) => {
      if (payload?.fileId && payload.fileId !== id) return;
      load({ silent: true });
    };
    socket.on(EVENT_NAMES.NOTE_ADDED, reload);
    socket.on(EVENT_NAMES.NOTE_REPLY, reload);
    socket.on(EVENT_NAMES.ATTACHMENT_REMOVED, reload);
    socket.on(EVENT_NAMES.FILE_FORWARDED, reload);
    socket.on(EVENT_NAMES.APPROVAL_GRANTED, reload);
    socket.on(EVENT_NAMES.FILE_APPROVED, reload);
    socket.on(EVENT_NAMES.FILE_RETURNED, reload);
    return () => {
      socket.off(EVENT_NAMES.NOTE_ADDED, reload);
      socket.off(EVENT_NAMES.NOTE_REPLY, reload);
      socket.off(EVENT_NAMES.ATTACHMENT_REMOVED, reload);
      socket.off(EVENT_NAMES.FILE_FORWARDED, reload);
      socket.off(EVENT_NAMES.APPROVAL_GRANTED, reload);
      socket.off(EVENT_NAMES.FILE_APPROVED, reload);
      socket.off(EVENT_NAMES.FILE_RETURNED, reload);
    };
  }, [load, id]);

  const notesTree = useMemo(() => nestNoteTree(file?.notes || []), [file]);
  const rootNotes = useMemo(() => notesTree.filter((n) => !n.parentId), [notesTree]);
  const noteEntries = useMemo(() => {
    const entries = [];
    const append = (notes, depth = 0) => {
      for (const note of notes) {
        entries.push({ note, depth });
        append(note.replies || [], depth + 1);
      }
    };
    append(notesTree);
    return entries.sort((a, b) => new Date(a.note.createdAt) - new Date(b.note.createdAt));
  }, [notesTree]);

  const allAttachments = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const a of file?.attachments || []) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        list.push(a);
      }
    }
    for (const { note } of noteEntries) {
      for (const a of note.attachments || []) {
        if (!seen.has(a.id)) {
          seen.add(a.id);
          list.push(a);
        }
      }
    }
    return list;
  }, [file?.attachments, noteEntries]);
  const correspondenceDocs = useMemo(
    () => allAttachments.filter((a) => (a.docType || 'CORRESPONDENCE') !== 'DFA'),
    [allAttachments]
  );
  const dfaDocs = useMemo(
    () => allAttachments.filter((a) => a.docType === 'DFA'),
    [allAttachments]
  );

  const visibleRightDocs = useMemo(() => {
    if (rightTab === 'dfa') return dfaDocs;
    if (corrFilter === 'ALL') return correspondenceDocs;
    return correspondenceDocs.filter((a) => (a.docType || 'CORRESPONDENCE') === corrFilter);
  }, [rightTab, corrFilter, correspondenceDocs, dfaDocs]);

  useEffect(() => {
    if (!activeAttachment && allAttachments.length > 0) {
      setActiveAttachment(allAttachments[0]);
    } else if (activeAttachment && !allAttachments.some((a) => a.id === activeAttachment.id)) {
      setActiveAttachment(allAttachments[0] || null);
    }
  }, [allAttachments, activeAttachment]);

  const filteredNotes = useMemo(() => {
    if (!noteSearch.trim()) return noteEntries;
    const q = noteSearch.toLowerCase();
    return noteEntries.filter(({ note }) =>
      `${note.content || ''} ${note.author?.name || ''} ${note.sentTo || ''}`.toLowerCase().includes(q)
    );
  }, [noteEntries, noteSearch]);

  const myDeptApproval = useMemo(
    () =>
      file?.approvalMatrix?.find(
        (a) => a.gate === 'DEPT' && a.status === 'PENDING' && a.deptId === user?.deptId
      ),
    [file, user]
  );
  const ceoApproval = useMemo(
    () => file?.approvalMatrix?.find((a) => a.gate === 'CEO' && a.status === 'PENDING'),
    [file]
  );
  const canApproveDept = user?.role === 'DEPT_HEAD' && !!myDeptApproval && file?.status === 'DEPT_HEAD_REVIEW';
  const canApproveCeo = user?.role === 'CEO' && !!ceoApproval && file?.status === 'CEO_REVIEW';
  const isCreator = file?.creator?.id === user?.id;
  const canResubmit = isCreator && file?.status === 'RETURNED';
  const canManageFile = isCreator;
  const canDeleteFile = canDeleteSubjectFile(user, file);
  const currentHolderId = file?.holderId || file?.assignedOfficer?.id || file?.creator?.id;
  const isCurrentHolder = currentHolderId === user?.id;
  const higherOfficers = users.filter((u) => ['DEPT_HEAD', 'CEO'].includes(u.role));
  const allOfficers = users.filter((u) => u.role !== 'SUPERADMIN' && u.id !== user?.id);

  // Pull Back eligibility: latest movement was FORWARDED by current user and nobody acted since
  const latestMovement = file?.movements?.[0] || null;
  const canPullBack = useMemo(() => {
    if (!file || !user || file.status === 'APPROVED') return false;
    if (!latestMovement || latestMovement.action !== 'FORWARDED') return false;
    if (latestMovement.fromUserId !== user.id) return false;
    if (currentHolderId === user.id) return false;
    const actedNote = (file.notes || []).some(
      (n) => n.author?.id !== user.id && new Date(n.createdAt) > new Date(latestMovement.createdAt)
    );
    const decidedGate = (file.approvalMatrix || []).some(
      (a) => a.timestamp && new Date(a.timestamp) > new Date(latestMovement.createdAt)
    );
    return !actedNote && !decidedGate;
  }, [file, user, latestMovement, currentHolderId]);

  const recipientValue = (o) => `${o.name} (${roleLabel(o.role)} - ${o.departmentName || o.deptId})`;

  const forwardRecipients = useMemo(() => {
    return users
      .filter((u) => u.id !== user?.id)
      .filter((u) => {
        if (user?.role === 'STAFF') {
          return u.role === 'DEPT_HEAD';
        }
        return true;
      });
  }, [users, user?.role, user?.id]);

  const handleRemoveNewAtt = (attId) => {
    setNewNoteAttachments((prev) => removePendingFile(prev, attId));
  };

  const canDeleteNote = (n) =>
    user?.id === n.author?.id &&
    n.status === 'YELLOW' &&
    !n.isLocked &&
    (!n.replies || n.replies.length === 0);

  const openDraftEditor = (note) => {
    const parsed = parseNoteContent(note.content);
    setEditingDraft(note);
    setNoteMode('yellow');
    setNewNoteTitle(parsed.title || '');
    setNewNoteText(parsed.body || '');
    const recipient = users.find((candidate) => candidate.id === note.recipientId);
    setForwardRecipient(recipient ? recipientValue(recipient) : '');
    setConfirmDeptIds([]);
    setNewNoteAttachments([]);
    setNoteModal(true);
  };

  const openNoteComposer = (mode = 'green') => {
    if (noteModal && !editingDraft && noteMode === mode) {
      setNoteModal(false);
      return;
    }
    setEditingDraft(null);
    setNoteMode(mode);
    setConfirmDeptIds([]);
    setNewNoteTitle('');
    setNewNoteText('');
    setNewNoteAttachments([]);
    setForwardRecipient('');
    setNoteModal(true);
  };

  const insertDocReference = (att, idx) => {
    const label = `[Ref: ${att.docType || 'CORR'} Pg.${att.pageOrder || idx + 1} - ${att.filename}]`;
    setNewNoteText((prev) => (prev ? `${prev.trimEnd()} ${label}` : label));
  };

  const handleReferNote = (noteNum) => {
    const phrase = `With reference to Note #${noteNum} above, `;
    if (!noteModal) {
      setEditingDraft(null);
      setNoteMode('green');
      setConfirmDeptIds([]);
      setNewNoteTitle('');
      setNewNoteText(phrase);
      setNewNoteAttachments([]);
      setForwardRecipient('');
      setNoteModal(true);
    } else {
      setNewNoteText((prev) => (prev ? `${prev.trimEnd()} (Ref: Note #${noteNum})` : phrase));
    }
  };

  const handleConfirmDraftQuick = async (note) => {
    if (!note?.id) return;
    if (!window.confirm('Confirm this Yellow Draft into an immutable Green Note?')) return;
    try {
      await api.files.confirmNoteDraft(id, note.id);
      toast('Yellow Note confirmed & locked as Green Note', 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not confirm draft note', 'error');
    }
  };

  const handleDeleteNote = async (note) => {
    if (!note?.id) return;
    if (!window.confirm('Delete this note? This action cannot be undone.')) return;
    try {
      await api.files.deleteNote(id, note.id);
      toast('Note deleted', 'success');
      await load();
    } catch (err) {
      toast(err.message || 'Could not delete note', 'error');
    }
  };

  const handleAddNoteSubmit = async (e) => {
    e.preventDefault();
    const action = e.nativeEvent.submitter?.value || 'confirm';
    if (!newNoteText.trim() && !newNoteTitle.trim() && newNoteAttachments.length === 0) return;
    setNoteBusy(true);
    try {
      let finalContent = newNoteText.trim();
      if (newNoteTitle.trim()) {
        finalContent = finalContent ? `Title: ${newNoteTitle.trim()}\n\n${finalContent}` : `Title: ${newNoteTitle.trim()}`;
      }
      const myDeptHead = users.find((u) => u.role === 'DEPT_HEAD' && u.deptId === user?.deptId);
      const selectedRecipient = user?.role === 'STAFF'
        ? myDeptHead
        : users.find((u) => recipientValue(u) === forwardRecipient);
      const effectiveSentTo = user?.role === 'STAFF'
        ? (myDeptHead ? `${myDeptHead.name} (${myDeptHead.role.replace(/_/g, ' ')})` : '')
        : (forwardRecipient || '');
      const payload = {
        content: finalContent || `${newNoteAttachments.length} file(s) attached`,
        sentTo: effectiveSentTo,
        recipientId: selectedRecipient?.id,
        confirmDeptIds,
        attachments: toUploadFiles(newNoteAttachments),
      };
      if (editingDraft) {
        await api.files.updateNoteDraft(id, editingDraft.id, payload);
        if (action === 'confirm') await api.files.confirmNoteDraft(id, editingDraft.id);
      } else {
        await api.files.addNote(id, { ...payload, action });
      }
      toast(action === 'draft' ? 'Yellow Draft Note saved' : 'Green Note confirmed & locked', 'success');
      setNewNoteTitle('');
      setNewNoteText('');
      setNewNoteAttachments([]);
      setForwardRecipient('');
      setEditingDraft(null);
      setConfirmDeptIds([]);
      setNoteModal(false);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setNoteBusy(false);
    }
  };

  const handleSendFile = async (e) => {
    e.preventDefault();
    if (!sendToId) return;
    setSendBusy(true);
    try {
      const { file: updated } = await api.files.forward(id, {
        toUserId: sendToId,
        remarks: sendRemarks.trim(),
        priority: sendPriority,
        addAsNote: sendAsNote,
      });
      setFile(updated);
      setSendOpen(false);
      setSendRemarks('');
      toast('eFile forwarded successfully', 'success');
      await loadFiles({}, { silent: true });
    } catch (err) {
      toast(err.message || 'Could not forward file', 'error');
    } finally {
      setSendBusy(false);
    }
  };

  const handlePullBack = async () => {
    if (!window.confirm('Pull back this eFile to your desk before the recipient acts on it?')) return;
    setPullBackBusy(true);
    try {
      const { file: updated } = await api.files.pullBack(id, 'Pulled back by sender for review');
      setFile(updated);
      toast('eFile pulled back to your Inbox', 'success');
      await loadFiles({}, { silent: true });
    } catch (err) {
      toast(err.message || 'Could not pull back file', 'error');
    } finally {
      setPullBackBusy(false);
    }
  };

  const handleTogglePark = async () => {
    const nextPark = !file?.isParked;
    const reason = nextPark ? window.prompt('Reason for parking this file (optional):', 'Awaiting external response') : '';
    if (nextPark && reason === null) return;
    setParkBusy(true);
    try {
      const { file: updated } = await api.files.park(id, { park: nextPark, reason: reason || '' });
      setFile(updated);
      toast(nextPark ? 'File parked' : 'File restored to active desk', 'success');
    } catch (err) {
      toast(err.message || 'Could not update park status', 'error');
    } finally {
      setParkBusy(false);
    }
  };

  const handleUploadCorrespondence = async (e) => {
    const picked = [...(e.target.files || [])];
    e.target.value = '';
    if (!picked.length) return;
    setUploadingDocs(true);
    try {
      const docType = rightTab === 'dfa' ? 'DFA' : uploadDocType;
      const { file: updated } = await api.files.uploadAttachments(id, { docType, attachments: picked });
      setFile(updated);
      toast(`${docType} document uploaded`, 'success');
    } catch (err) {
      toast(err.message || 'Upload failed', 'error');
    } finally {
      setUploadingDocs(false);
    }
  };

  const handleDfaDecision = async (attId, decision) => {
    setDfaBusyId(attId);
    try {
      const { file: updated } = await api.files.decideDfa(id, attId, decision);
      setFile(updated);
      toast(decision === 'approve' ? 'Draft for Approval (DFA) approved' : 'DFA returned for revision', 'success');
    } catch (err) {
      toast(err.message || 'Could not update DFA', 'error');
    } finally {
      setDfaBusyId('');
    }
  };

  const handleDecide = async () => {
    if (!commentModal) return;
    setCommentBusy(true);
    try {
      const isCeoAction = commentModal === 'CEO_APPROVE' || commentModal === 'CEO_RETURN';
      const approval = isCeoAction ? ceoApproval : myDeptApproval;
      if (!approval) {
        toast('No pending approval available to decide', 'error');
        setCommentModal(null);
        return;
      }
      const decision = commentModal === 'CEO_APPROVE' || commentModal === 'APPROVE' ? 'approve' : 'return';
      await api.files.decide(id, { decision, approvalId: approval.id, comments: commentText.trim() });
      toast(decision === 'approve' ? 'Approval recorded' : 'File returned', 'success');
      setCommentModal(null);
      setCommentText('');
      await load();
      await refreshFile(id);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCommentBusy(false);
    }
  };

  const handleResubmit = async () => {
    try {
      await api.files.update(id, { resubmit: true });
      toast('File resubmitted for review', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const handleReassign = async () => {
    if (!reassignId) return;
    setReassignBusy(true);
    try {
      await api.files.update(id, { assignedOfficerId: reassignId });
      toast('Officer reassigned', 'success');
      setReassignOpen(false);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setReassignBusy(false);
    }
  };

  const handleDelete = async () => {
    setDeleteBusy(true);
    try {
      await api.files.remove(id);
      toast('File deleted', 'success');
      await loadFiles();
      navigate('/files', { replace: true });
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleExport = async () => {
    setExportBusy('archival');
    try {
      const { generateFilePDFReport } = await import('../utils/pdfExport');
      await generateFilePDFReport(file);
      toast('PDF downloaded', 'success');
    } catch (err) {
      toast('PDF export failed: ' + err.message, 'error');
    } finally {
      setExportBusy('');
    }
  };

  const handleNotesExport = async () => {
    setExportBusy('notes');
    try {
      const { generateNotesSheetPDF } = await import('../utils/pdfExport');
      await generateNotesSheetPDF(file);
      toast('Notes PDF downloaded', 'success');
    } catch (err) {
      toast('Notes PDF export failed: ' + err.message, 'error');
    } finally {
      setExportBusy('');
    }
  };

  const handleDownloadAttachment = async (att) => {
    if (!att?.fileUrl) return;
    try {
      const res = await fetchAttachment(att.fileUrl);
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href;
      link.download = att.filename || 'document';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(href);
    } catch (err) {
      toast(err.message || 'Could not download attachment', 'error');
    }
  };

  const activeDocIndex = visibleRightDocs.findIndex((d) => d.id === activeAttachment?.id);
  const stepPreviewDoc = (delta) => {
    if (!visibleRightDocs.length) return;
    const nextIdx = Math.max(0, Math.min(visibleRightDocs.length - 1, (activeDocIndex < 0 ? 0 : activeDocIndex) + delta));
    setActiveAttachment(visibleRightDocs[nextIdx]);
  };

  if (loading) return <Spinner label="Loading eFile workspace..." />;
  if (error) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-light)' }}>
        <div style={{ margin: '0.5rem 0' }}>{error}</div>
        <button className="btn btn-primary" onClick={() => navigate('/files')}>Back to Files</button>
      </div>
    );
  }
  if (!file) return null;

  return (
    <div className="page" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* 1. e-Office File Cover / Action Toolbar */}
      <div className="glass-panel file-hero">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.85rem', minWidth: 0, flex: '1 1 360px' }}>
          <button onClick={() => navigate('/files')} className="btn btn-secondary btn-sm">
            <ArrowLeft size={16} /> Back
          </button>
          <div style={{ minWidth: 0 }}>
            <div className="crumb" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
              <span>{file.creator?.departmentName || 'Section'}</span>
              <ChevronRight size={13} />
              {file.eFileNo && (
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: '#0b4f8a', background: '#e0f2fe', padding: '0.08rem 0.45rem', borderRadius: 4, fontSize: '0.72rem' }}>
                  {file.eFileNo}
                </span>
              )}
              <span className="ref-no">{file.refNo}</span>
              <span className={`priority-tag priority-${file.priority?.toLowerCase()}`}>{file.priority}</span>
              <span className={`secrecy-pill secrecy-${file.secrecy?.toLowerCase()}`}>{file.secrecy}</span>
              {file.isParked && (
                <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.1rem 0.45rem', borderRadius: 4, background: '#fef3c7', color: '#92400e' }}>
                  PARKED
                </span>
              )}
            </div>
            <h1 style={{ fontSize: '1.08rem', fontWeight: 800, margin: '0.25rem 0 0' }}>{file.subject}</h1>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-light)', marginTop: '0.2rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span>Initiated by: <strong>{file.creator?.name}</strong></span>
              {(() => {
                const due = getDueMeta(file.dueDate, file.status);
                if (!due) return null;
                return (
                  <span style={{
                    fontSize: '0.66rem',
                    fontWeight: 800,
                    padding: '0.06rem 0.4rem',
                    borderRadius: 4,
                    background: due.tone === 'overdue' ? '#fee2e2' : due.tone === 'today' ? '#fef3c7' : '#e0f2fe',
                    color: due.tone === 'overdue' ? '#b91c1c' : due.tone === 'today' ? '#92400e' : '#0369a1',
                  }}>
                    {due.label}
                  </span>
                );
              })()}
              {file.receipts?.length > 0 && (
                <span>Linked Dak: <strong>{file.receipts.map((r) => r.diaryNo).join(', ')}</strong></span>
              )}
              {latestMovement && (
                <span>
                  Last Trail: <strong>{latestMovement.action.replace(/_/g, ' ')}</strong>
                  {latestMovement.toUserName ? ` → ${latestMovement.toUserName}` : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <div style={{ textAlign: 'right', paddingRight: '0.25rem' }}>
            <div style={{ fontSize: '0.68rem', color: 'var(--text-light)', fontWeight: 600 }}>Currently With · ಪ್ರಸ್ತುತ ಹಂತ</div>
            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--primary-deep)' }}>{file.assignedOfficer?.name || file.creator?.name || 'Not assigned'}</div>
          </div>
          <StatusBadge status={file.status} size="lg" />

          {isCurrentHolder && file.status !== 'APPROVED' && (
            <button
              type="button"
              onClick={() => {
                setSendPriority(file.priority || 'NORMAL');
                setSendToId(allOfficers[0]?.id || '');
                setSendOpen(true);
              }}
              className="btn btn-primary btn-sm"
              title="Send / Forward eFile to another officer"
            >
              <Send size={14} /> Send · ಕಳುಹಿಸಿ
            </button>
          )}

          {canPullBack && (
            <button
              type="button"
              onClick={handlePullBack}
              disabled={pullBackBusy}
              className="btn btn-secondary btn-sm"
              title="Pull back eFile before recipient acts on it"
              style={{ borderColor: '#f59e0b', color: '#b45309' }}
            >
              {pullBackBusy ? <Loader2 size={14} className="spin" /> : <Undo2 size={14} />}
              Pull Back
            </button>
          )}

          {canResubmit && (
            <button
              type="button"
              onClick={handleResubmit}
              className="btn btn-primary btn-sm"
            >
              <RefreshCw size={14} /> Resubmit
            </button>
          )}

          <button onClick={handleExport} className="btn btn-secondary btn-sm" disabled={!!exportBusy} title="Export full PDF docket">
            {exportBusy === 'archival' ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
            PDF
          </button>
          <button onClick={handleNotesExport} className="btn btn-secondary btn-sm" disabled={!!exportBusy} title="Export Green Note Sheet PDF">
            {exportBusy === 'notes' ? <Loader2 size={14} className="spin" /> : <FileText size={14} />}
            Notes PDF
          </button>
          <button onClick={() => window.print()} className="btn btn-secondary btn-sm" title="Print File Docket">
            <Printer size={14} /> Print
          </button>
          {canDeleteFile && (
            <button type="button" onClick={() => setDeleteOpen(true)} className="btn btn-danger btn-sm">
              <Trash2 size={14} /> Delete
            </button>
          )}
          {(canManageFile || isCurrentHolder) && (
            <div style={{ position: 'relative' }} ref={menuRef}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMenuOpen((o) => !o)} aria-label="File actions">
                <MoreHorizontal size={16} />
              </button>
              {menuOpen && (
                <div className="profile-menu" style={{ width: 220 }}>
                  {canManageFile && (
                    <button type="button" className="btn btn-ghost btn-sm" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => { setMenuOpen(false); setReassignId(file.assignedOfficer?.id || ''); setReassignOpen(true); }}>
                      <UserCog size={14} /> Reassign Officer
                    </button>
                  )}
                  {(isCurrentHolder || user?.role === 'CEO') && file.status !== 'APPROVED' && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={parkBusy} style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => { setMenuOpen(false); handleTogglePark(); }}>
                      {file.isParked ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
                      {file.isParked ? 'Unpark / Resume File' : 'Park File (Pause)'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. Pending Approval Banner */}
      {(canApproveDept || canApproveCeo) && (
        <div className="signoff-banner" style={{ border: '2px solid #16a34a', background: 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)', boxShadow: '0 4px 14px rgba(22, 163, 74, 0.18)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Shield size={18} style={{ color: '#15803d' }} />
              <strong style={{ fontSize: '0.92rem', color: '#166534' }}>
                Approval Pending · ಅನುಮೋದನೆ ಬಾಕಿ ಇದೆ
              </strong>
            </div>
            <div style={{ fontSize: '0.78rem', color: '#334155', marginTop: '0.2rem', fontWeight: 600 }}>
              Authorized Reviewer: <strong>{user.name}</strong> ({roleLabel(user.role)})
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" onClick={() => setCommentModal(canApproveCeo ? 'CEO_APPROVE' : 'APPROVE')} className="btn btn-success" style={{ padding: '0.5rem 1.15rem', fontSize: '0.84rem' }}>
              <Check size={16} /> Approve &amp; Sign
            </button>
            <button type="button" onClick={() => setCommentModal(canApproveCeo ? 'CEO_RETURN' : 'RETURN')} className="btn btn-danger" style={{ padding: '0.5rem 1.05rem', fontSize: '0.84rem' }}>
              <X size={16} /> Return Note
            </button>
          </div>
        </div>
      )}

      {/* 3. Classic NIC e-Office Split-Screen Workspace */}
      <div className="file-detail-grid efile-workspace">
        {/* LEFT PANE: GREEN NOTE SHEET (ಹಸಿರು ಟಿಪ್ಪಣಿ ಹಾಳೆ) */}
        <section className="efile-notes-pane" aria-labelledby="efile-notes-heading">
          <div className="efile-pane-head">
            <div className="efile-pane-title-row">
              <h2 id="efile-notes-heading">
                <BookOpen size={17} /> Green Note Sheet · ಹಸಿರು ಟಿಪ್ಪಣಿ ಹಾಳೆ
              </h2>
              <span className="note-sheet-count">{noteEntries.length}</span>
            </div>
            <div className="efile-notes-tools" style={{ flexWrap: 'wrap' }}>
              {noteEntries.length > 2 && (
                <input
                  type="search"
                  aria-label="Search notes"
                  placeholder="Search Green Notes..."
                  value={noteSearch}
                  onChange={(e) => setNoteSearch(e.target.value)}
                  style={{ flex: '1 1 140px' }}
                />
              )}
              <div style={{ display: 'inline-flex', gap: '0.35rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
                <button
                  type="button"
                  disabled={!isCurrentHolder}
                  title={!isCurrentHolder ? 'Only the current file holder can write a note' : 'Add a confirmed Green Note to the Note Sheet'}
                  onClick={() => openNoteComposer('green')}
                  className="btn btn-success btn-sm"
                >
                  <PenLine size={13} /> Add Green Note
                </button>
                <button
                  type="button"
                  disabled={!isCurrentHolder}
                  title={!isCurrentHolder ? 'Only the current file holder can write a note' : 'Add a private Yellow Draft Note'}
                  onClick={() => openNoteComposer('yellow')}
                  className="btn btn-sm"
                  style={{
                    background: '#fef9c3',
                    border: '1px solid #eab308',
                    color: '#854d0e',
                    fontWeight: 700,
                  }}
                >
                  <FileText size={13} /> Add Yellow Note
                </button>
              </div>
            </div>
          </div>

          {/* Inline e-Office Note Composer (view PDF on right while writing on left!) */}
          {noteModal && (
            <form
              onSubmit={handleAddNoteSubmit}
              style={{
                margin: '0.75rem 1rem 0',
                padding: '0.9rem',
                borderRadius: 8,
                background: noteMode === 'yellow' ? '#fefce8' : '#f0fdf4',
                border: noteMode === 'yellow' ? '1.5px solid #eab308' : '1.5px solid #16a34a',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                boxShadow: noteMode === 'yellow' ? '0 4px 12px rgba(202, 138, 4, 0.12)' : '0 4px 12px rgba(22, 163, 74, 0.12)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '0.82rem', color: noteMode === 'yellow' ? '#854d0e' : '#166534' }}>
                  {editingDraft
                    ? 'Edit Yellow Note Draft · ಹಳದಿ ಟಿಪ್ಪಣಿ ತಿದ್ದುಪಡಿ'
                    : noteMode === 'yellow'
                      ? 'Add Yellow Note (Private Draft) · ಹಳದಿ ಟಿಪ್ಪಣಿ'
                      : 'Add Green Note · ಹಸಿರು ಟಿಪ್ಪಣಿ'}
                </strong>
                <button
                  type="button"
                  onClick={() => { setNoteModal(false); setConfirmDeptIds([]); setEditingDraft(null); }}
                  className="btn btn-ghost btn-sm"
                  aria-label="Close note editor"
                  style={{ padding: '0.15rem 0.35rem' }}
                >
                  <X size={15} />
                </button>
              </div>

              {user?.role !== 'STAFF' ? (
                <div>
                  <label htmlFor="fwd-recipient" className="field-label" style={{ fontSize: '0.74rem' }}>
                    Forward / Mark to Officer (optional)
                  </label>
                  <select
                    id="fwd-recipient"
                    className="field-control"
                    value={forwardRecipient}
                    onChange={(e) => {
                      const value = e.target.value;
                      setForwardRecipient(value);
                      const selected = users.find((u) => recipientValue(u) === value);
                      if (selected?.deptId) setConfirmDeptIds([selected.deptId]);
                      else setConfirmDeptIds([]);
                    }}
                    style={{ height: 34, fontSize: '0.8rem' }}
                  >
                    <option value="">— Keep on my desk / Select recipient —</option>
                    {forwardRecipients.map((o) => (
                      <option key={o.id} value={recipientValue(o)}>{recipientValue(o)}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div style={{ fontSize: '0.72rem', color: '#854d0e', fontWeight: 600 }}>
                  Confirming sends note to your Section / Department Head:{' '}
                  <strong>{users.find((u) => u.role === 'DEPT_HEAD' && u.deptId === user?.deptId)?.name || 'Department Head'}</strong>
                </div>
              )}

              <div>
                <input
                  id="note-title"
                  className="field-control"
                  type="text"
                  placeholder="Note Heading (optional)"
                  value={newNoteTitle}
                  onChange={(e) => setNewNoteTitle(e.target.value)}
                  style={{ fontWeight: 600, height: 34, fontSize: '0.82rem' }}
                />
              </div>

              <div>
                <textarea
                  id="note-text"
                  className="field-control"
                  rows={4}
                  placeholder="Type your note while reviewing the correspondence on the right..."
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  style={{ fontSize: '0.84rem', background: '#ffffff' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#166534' }}>Quick Phrase:</span>
                {[
                  'Put up for kind perusal & orders.',
                  'Submitted for approval.',
                  'Approved as proposed.',
                  'Forwarded for necessary action.',
                ].map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    className="nic-phrase-chip"
                    onClick={() => setNewNoteText((prev) => (prev ? `${prev.trimEnd()} ${phrase}` : phrase))}
                  >
                    + {phrase}
                  </button>
                ))}
              </div>

              {allAttachments.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#713f12' }}>Cite Doc:</span>
                  {allAttachments.slice(0, 6).map((att, idx) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => insertDocReference(att, idx)}
                      style={{
                        fontSize: '0.68rem',
                        padding: '0.12rem 0.45rem',
                        borderRadius: 4,
                        border: '1px solid #d97706',
                        background: '#fffbeb',
                        color: '#92400e',
                        cursor: 'pointer',
                        fontWeight: 600,
                      }}
                    >
                      + {att.docType || 'CORR'} Pg.{att.pageOrder || idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {newNoteAttachments.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  {newNoteAttachments.map((a) => (
                    <div key={a.id} className="pending-file">
                      <span style={{ fontWeight: 600, color: 'var(--primary-deep)', fontSize: '0.76rem' }}>{a.name}</span>
                      <button type="button" onClick={() => handleRemoveNewAtt(a.id)} aria-label={`Remove ${a.name}`} style={{ border: 'none', background: 'transparent', color: 'var(--danger)', cursor: 'pointer' }}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', paddingTop: '0.35rem', borderTop: '1px dashed #eab308' }}>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,application/pdf,.docx,.xlsx,.csv,image/*"
                    onChange={(e) => {
                      const wrapped = wrapLocalFiles(e.target.files);
                      setNewNoteAttachments((prev) => [...prev, ...wrapped]);
                      e.target.value = '';
                    }}
                    style={{ display: 'none' }}
                  />
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-secondary btn-sm">
                    <Paperclip size={13} /> Attach
                  </button>
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <button
                    type="submit"
                    name="note-action"
                    value="draft"
                    disabled={noteBusy || (!newNoteText.trim() && !newNoteTitle.trim() && newNoteAttachments.length === 0)}
                    className="btn btn-secondary btn-sm"
                  >
                    {noteBusy ? <Loader2 size={14} className="spin" /> : <FileText size={14} />} Save Draft
                  </button>
                  <button
                    type="submit"
                    name="note-action"
                    value="confirm"
                    disabled={noteBusy || (!newNoteText.trim() && !newNoteTitle.trim() && newNoteAttachments.length === 0)}
                    className="btn btn-success btn-sm"
                  >
                    {noteBusy ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />} Confirm Note &amp; Send
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Note List */}
          <div className="efile-note-list">
            {filteredNotes.length === 0 && (
              <p className="note-empty">
                {rootNotes.length === 0 ? <>No notes on the Green Sheet yet. Click <strong>Add Green Note</strong> or <strong>Add Yellow Note</strong> to begin.</> : 'No notes match your search.'}
              </p>
            )}
            {filteredNotes.map(({ note, depth }, noteIdx) => {
              const parsed = parseNoteContent(note.content);
              const noteTitle = parsed.title || (note.content || '').split('\n')[0]?.trim() || `Note #${noteIdx + 1}`;
              const isYellow = note.status === 'YELLOW';
              return (
                <article
                  key={note.id}
                  data-testid="note-card"
                  data-note-id={note.id}
                  data-depth={depth}
                  className={`note-item efile-note-entry${isYellow ? ' is-yellow-draft' : ''}`}
                  style={{
                    background: isYellow ? '#fefce8' : undefined,
                    borderRadius: isYellow ? 8 : undefined,
                    padding: isYellow ? '0.75rem' : undefined,
                    border: isYellow ? '1px solid #fde047' : undefined,
                  }}
                >
                  <span className="efile-note-margin-num" aria-hidden="true">#{noteIdx + 1}</span>
                  <div className="efile-note-meta">
                    <span className="note-num-badge">Note #{noteIdx + 1}</span>
                    {isYellow && <span className="efile-note-draft-badge">YELLOW · DRAFT</span>}
                    {note.status === 'GREEN' && <span className="efile-note-locked-badge">GREEN · LOCKED</span>}
                    <time dateTime={note.createdAt}>{formatDate(note.createdAt)}</time>
                  </div>
                  {parsed.title && <h3 className="note-title-heading">{noteTitle}</h3>}
                  <p className="note-item-body">{parsed.body || noteTitle}</p>
                  {note.sentTo && <div className="efile-note-recipient">Marked to: {note.sentTo}</div>}
                  {note.attachments?.length > 0 && (
                    <div className="chip-group efile-note-attachments">
                      {note.attachments.map((attachment) => (
                        <AttachmentChip
                          key={attachment.id}
                          attachment={attachment}
                          active={activeAttachment?.id === attachment.id}
                          onSelect={(att) => {
                            setRightTab('correspondence');
                            setCorrFilter('ALL');
                            setActiveAttachment(att);
                          }}
                        />
                      ))}
                    </div>
                  )}
                  <div className="efile-note-actions">
                    {isYellow && note.author?.id === user?.id ? (
                      <span className="efile-note-draft-hint">Private Yellow Note · only you can see this</span>
                    ) : note.author?.id === user?.id && (
                      note.seenByHead
                        ? <span className="office-seen-badge"><Check size={11} /> Seen by Head</span>
                        : <span className="office-unseen-badge">Unseen by Head</span>
                    )}
                    <div className="office-note-side">
                      {isYellow && note.author?.id === user?.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => openDraftEditor(note)}
                            className="btn btn-secondary btn-sm"
                          >
                            <PenLine size={12} /> Edit / Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmDraftQuick(note)}
                            className="btn btn-success btn-sm"
                            title="Lock as immutable Green Note"
                          >
                            <ShieldCheck size={12} /> Confirm → Green
                          </button>
                        </>
                      )}
                      {!isYellow && isCurrentHolder && file.status !== 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => handleReferNote(noteIdx + 1)}
                          className="btn btn-secondary btn-sm"
                          title={`Add a follow-up Green Note referencing Note #${noteIdx + 1}`}
                          style={{ padding: '0.16rem 0.5rem', fontSize: '0.7rem', height: 'auto' }}
                        >
                          <PenLine size={11} /> Refer Note #{noteIdx + 1}
                        </button>
                      )}
                      {canDeleteNote(note) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteNote(note)}
                          className="btn btn-secondary btn-sm office-note-del-btn"
                          title="Delete draft note"
                        >
                          <Trash2 size={12} /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="efile-note-signature" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {note.contentHash ? (
                      <span style={{ fontSize: '0.64rem', color: '#15803d', fontFamily: 'var(--font-mono)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <ShieldCheck size={11} /> e-Sign #{note.contentHash.slice(0, 8)}
                      </span>
                    ) : <span />}
                    <span>
                      <strong>{note.author?.name}</strong> ({roleLabel(note.author?.role)})
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* RIGHT PANE: CORRESPONDENCE (PUC), DFA & MOVEMENT HISTORY */}
        <section className="efile-documents-pane" aria-labelledby="efile-documents-heading">
          <div className="efile-pane-head efile-documents-head">
            <div className="efile-pane-title-row" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setRightTab('correspondence')}
                  className={`filter-chip ${rightTab === 'correspondence' ? 'is-active' : ''}`}
                >
                  <Paperclip size={13} /> Correspondence / PUC ({correspondenceDocs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('dfa')}
                  className={`filter-chip ${rightTab === 'dfa' ? 'is-active' : ''}`}
                >
                  <FileText size={13} /> DFA ({dfaDocs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab('movements')}
                  className={`filter-chip ${rightTab === 'movements' ? 'is-active' : ''}`}
                >
                  <Clock size={13} /> Movement ({file.movements?.length || 0})
                </button>
              </div>

              {rightTab !== 'movements' && file.status !== 'APPROVED' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  {rightTab === 'correspondence' && (
                    <select
                      aria-label="Document Type"
                      value={uploadDocType}
                      onChange={(e) => setUploadDocType(e.target.value)}
                      className="field-control"
                      style={{ height: 28, fontSize: '0.72rem', padding: '0.1rem 0.4rem', width: 'auto' }}
                    >
                      <option value="PUC">PUC</option>
                      <option value="CORRESPONDENCE">Correspondence</option>
                      <option value="ANNEXURE">Annexure</option>
                    </select>
                  )}
                  <input
                    ref={corrUploadRef}
                    type="file"
                    multiple
                    accept=".pdf,application/pdf,.docx,.xlsx,.csv,image/*"
                    onChange={handleUploadCorrespondence}
                    style={{ display: 'none' }}
                  />
                  <button
                    type="button"
                    onClick={() => corrUploadRef.current?.click()}
                    disabled={uploadingDocs}
                    className="btn btn-primary btn-sm"
                  >
                    {uploadingDocs ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
                    {rightTab === 'dfa' ? 'Upload DFA' : 'Add Doc'}
                  </button>
                </div>
              )}
            </div>

            {rightTab === 'correspondence' && correspondenceDocs.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                  {['ALL', 'PUC', 'CORRESPONDENCE', 'ANNEXURE'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setCorrFilter(t)}
                      style={{
                        fontSize: '0.68rem',
                        padding: '0.15rem 0.45rem',
                        borderRadius: 4,
                        border: '1px solid var(--border-color)',
                        background: corrFilter === t ? 'var(--primary)' : 'var(--bg-subtle)',
                        color: corrFilter === t ? '#ffffff' : 'var(--text-muted)',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t === 'ALL' ? 'All' : DOC_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
                {visibleRightDocs.length > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem' }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => stepPreviewDoc(-1)} disabled={activeDocIndex <= 0} style={{ padding: '0.15rem 0.35rem' }}>
                      <ChevronLeft size={13} />
                    </button>
                    <span>Pg {activeDocIndex >= 0 ? activeDocIndex + 1 : 1} / {visibleRightDocs.length}</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => stepPreviewDoc(1)} disabled={activeDocIndex >= visibleRightDocs.length - 1} style={{ padding: '0.15rem 0.35rem' }}>
                      <ChevronRight size={13} />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {rightTab === 'movements' ? (
            <div style={{ padding: '0.85rem', overflowY: 'auto', maxHeight: 'min(76vh, 840px)' }}>
              <h3 style={{ margin: '0 0 0.65rem', fontSize: '0.9rem', fontWeight: 800 }}>
                File Movement History · ಕಡತ ಚಲನವಲನ ವಹಿ
              </h3>
              {file.movements?.length ? (
                <table className="data-table" style={{ fontSize: '0.78rem' }}>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Action</th>
                      <th>From → To</th>
                      <th>Remarks</th>
                      <th>Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {file.movements.map((m, idx) => (
                      <tr key={m.id}>
                        <td>{file.movements.length - idx}</td>
                        <td><strong>{m.action.replace(/_/g, ' ')}</strong></td>
                        <td>
                          {m.fromUserName || m.actorName}
                          {m.toUserName ? ` → ${m.toUserName}` : ''}
                        </td>
                        <td style={{ color: 'var(--text-muted)' }}>{m.details || '—'}</td>
                        <td style={{ whiteSpace: 'nowrap', color: 'var(--text-light)' }}>{formatDate(m.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ color: 'var(--text-light)', fontSize: '0.82rem' }}>No movements recorded yet.</p>
              )}
            </div>
          ) : (
            <>
              <div className="nic-toc-wrap">
                {visibleRightDocs.length === 0 ? (
                  <div style={{ padding: '0.85rem 1rem', fontSize: '0.78rem', color: 'var(--text-light)' }}>
                    {rightTab === 'dfa'
                      ? 'No Draft for Approval (DFA) uploaded yet. Click "Upload DFA" to add a draft letter/order.'
                      : 'No correspondence or PUC documents attached yet.'}
                  </div>
                ) : (
                  <table className="nic-toc-table">
                    <thead>
                      <tr>
                        <th style={{ width: 38 }}>Sl.</th>
                        <th style={{ width: 52 }}>Pg</th>
                        <th style={{ width: 64 }}>Type</th>
                        <th>Table of Contents · ಪತ್ರಗಳ ಪಟ್ಟಿ</th>
                        <th style={{ width: 64 }}>Size</th>
                        <th style={{ width: rightTab === 'dfa' ? 175 : 44, textAlign: 'right' }}>
                          {rightTab === 'dfa' ? 'DFA / Save' : 'Save'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRightDocs.map((attachment, idx) => {
                        const isActive = activeAttachment?.id === attachment.id;
                        return (
                          <tr
                            key={attachment.id}
                            className={`nic-toc-row ${isActive ? 'is-active' : ''}`}
                            onClick={() => setActiveAttachment(attachment)}
                          >
                            <td style={{ fontWeight: 700, color: 'var(--text-light)' }}>{idx + 1}.</td>
                            <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                              Pg.{attachment.pageOrder || idx + 1}
                            </td>
                            <td>
                              <span style={{
                                fontSize: '0.62rem',
                                fontWeight: 800,
                                padding: '0.1rem 0.35rem',
                                borderRadius: 3,
                                background: attachment.docType === 'PUC' ? '#fef3c7' : attachment.docType === 'DFA' ? '#ede9fe' : '#e0f2fe',
                                color: attachment.docType === 'PUC' ? '#92400e' : attachment.docType === 'DFA' ? '#5b21b6' : '#0369a1',
                              }}>
                                {DOC_TYPE_LABELS[attachment.docType] || 'CORR'}
                              </span>
                            </td>
                            <td>
                              <div style={{ fontWeight: isActive ? 800 : 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }} title={attachment.filename}>
                                {attachment.filename}
                              </div>
                              {attachment.docType === 'DFA' && attachment.dfaStatus && (
                                <span style={{
                                  fontSize: '0.6rem',
                                  fontWeight: 800,
                                  padding: '0.05rem 0.3rem',
                                  borderRadius: 3,
                                  background: attachment.dfaStatus === 'APPROVED' ? '#dcfce7' : attachment.dfaStatus === 'RETURNED' ? '#fee2e2' : '#f3f4f6',
                                  color: attachment.dfaStatus === 'APPROVED' ? '#166534' : attachment.dfaStatus === 'RETURNED' ? '#991b1b' : '#374151',
                                }}>
                                  {attachment.dfaStatus}
                                </span>
                              )}
                            </td>
                            <td style={{ color: 'var(--text-light)', whiteSpace: 'nowrap' }}>{formatBytes(attachment.sizeBytes)}</td>
                            <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                {rightTab === 'dfa' && (
                                  ['DEPT_HEAD', 'CEO'].includes(user?.role) && attachment.dfaStatus !== 'APPROVED' ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={dfaBusyId === attachment.id}
                                        onClick={() => handleDfaDecision(attachment.id, 'approve')}
                                        className="btn btn-success btn-sm"
                                        style={{ padding: '0.12rem 0.4rem', fontSize: '0.64rem', height: 'auto' }}
                                      >
                                        <CheckCircle2 size={10} /> Approve DFA
                                      </button>
                                      <button
                                        type="button"
                                        disabled={dfaBusyId === attachment.id}
                                        onClick={() => handleDfaDecision(attachment.id, 'return')}
                                        className="btn btn-danger btn-sm"
                                        style={{ padding: '0.12rem 0.35rem', fontSize: '0.64rem', height: 'auto' }}
                                      >
                                        Return
                                      </button>
                                    </>
                                  ) : (
                                    <span style={{ fontSize: '0.68rem', color: 'var(--text-light)' }}>{attachment.dfaApprovedBy || '—'}</span>
                                  )
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAttachment(attachment)}
                                  className="btn btn-ghost btn-sm"
                                  title={`Download ${attachment.filename}`}
                                  style={{ padding: '0.15rem 0.3rem', height: 'auto' }}
                                >
                                  <Download size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              <div className="preview-shell efile-document-preview">
                <ErrorBoundary>
                  <DocumentPreview attachment={activeAttachment} />
                </ErrorBoundary>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modal: Send / Forward eFile */}
      <Modal open={sendOpen} onClose={() => setSendOpen(false)} title="Send / Forward eFile · ಕಡತ ಕಳುಹಿಸಿ" width={500}>
        <form onSubmit={handleSendFile} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div>
            <label htmlFor="send-officer" className="field-label">To Officer / Desk *</label>
            <select id="send-officer" className="field-control" required value={sendToId} onChange={(e) => setSendToId(e.target.value)}>
              <option value="">— Select recipient officer —</option>
              {allOfficers.map((o) => (
                <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)} - {o.departmentName || o.deptId})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="send-priority" className="field-label">Priority</label>
            <select id="send-priority" className="field-control" value={sendPriority} onChange={(e) => setSendPriority(e.target.value)}>
              <option value="NORMAL">Normal</option>
              <option value="HIGH">High / Immediate</option>
              <option value="URGENT">Most Urgent / Out Today</option>
              <option value="LOW">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor="send-remarks" className="field-label">Forwarding Remarks</label>
            <textarea id="send-remarks" className="field-control" rows={3} placeholder="Put up for necessary action / approval..." value={sendRemarks} onChange={(e) => setSendRemarks(e.target.value)} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={sendAsNote} onChange={(e) => setSendAsNote(e.target.checked)} />
            <span>Also record remarks on the Green Note Sheet</span>
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setSendOpen(false)}>Cancel</button>
            <button type="submit" disabled={sendBusy || !sendToId} className="btn btn-primary">
              {sendBusy ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Send File
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Approve / Return Gate */}
      <Modal
        open={!!commentModal}
        onClose={() => setCommentModal(null)}
        title={commentModal === 'RETURN' || commentModal === 'CEO_RETURN' ? 'Return file' : 'Confirm Authorization & Sign'}
        width={460}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingBottom: '1.25rem' }}>
            <button onClick={() => setCommentModal(null)} className="btn btn-secondary">Cancel</button>
            <button onClick={handleDecide} disabled={commentBusy} className={`btn ${commentModal === 'RETURN' || commentModal === 'CEO_RETURN' ? 'btn-danger' : 'btn-success'}`}>
              {commentBusy ? <Loader2 size={16} className="spin" /> : <Check size={16} />} Confirm {commentModal === 'RETURN' || commentModal === 'CEO_RETURN' ? 'Return' : 'Approval'}
            </button>
          </div>
        }
      >
        <p style={{ fontSize: '0.85rem', color: 'var(--text-light)', marginBottom: '1rem' }}>
          Signing as <strong>{user?.name} ({roleLabel(user?.role)})</strong>.
        </p>
        <textarea rows={3} className="field-control" placeholder="Comment (optional)" value={commentText} onChange={(e) => setCommentText(e.target.value)} />
      </Modal>

      {/* Modal: Reassign Officer */}
      <Modal
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title="Reassign Officer"
        width={460}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingBottom: '1.25rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setReassignOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={reassignBusy || !reassignId} onClick={handleReassign}>
              {reassignBusy ? <Loader2 size={16} className="spin" /> : <UserCog size={16} />} Save Assignment
            </button>
          </div>
        }
      >
        <label htmlFor="reassign-officer" className="field-label">Assigned officer</label>
        <select id="reassign-officer" className="field-control" value={reassignId} onChange={(e) => setReassignId(e.target.value)}>
          <option value="">— Select officer —</option>
          {higherOfficers.map((o) => (
            <option key={o.id} value={o.id}>{o.name} ({roleLabel(o.role)} - {o.departmentName || o.deptId})</option>
          ))}
        </select>
      </Modal>

      {/* Modal: Delete File */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete File"
        width={440}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingBottom: '1.25rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" disabled={deleteBusy} onClick={handleDelete}>
              {deleteBusy ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />} Delete File
            </button>
          </div>
        }
      >
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
          This will permanently remove <strong>{file.refNo}</strong> and its notes and attachments. Approved files cannot be deleted. This cannot be undone.
        </p>
      </Modal>
    </div>
  );
}
