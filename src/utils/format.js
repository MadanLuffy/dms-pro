export function getInitials(name) {
  if (!name) return 'U';
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const STATUS_LABELS = {
  DRAFT: 'Draft',
  DEPT_HEAD_REVIEW: 'Department Review',
  CEO_REVIEW: 'MD / CEO Review',
  APPROVED: 'Approved & Closed',
  RETURNED: 'Returned',
};

const ROLE_LABELS = {
  CEO: 'Managing Director (MD)',
  DEPT_HEAD: 'Department Manager / Section Head',
  STAFF: 'Section Assistant / Staff',
  SUPERADMIN: 'System Administrator',
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || role?.replace(/_/g, ' ') || '—';
}

export function statusLabel(status) {
  return STATUS_LABELS[status] || status?.replace(/_/g, ' ') || '—';
}

export function cn(...args) {
  return args.filter(Boolean).join(' ');
}

export function getDueMeta(dueDate, status) {
  if (!dueDate || status === 'APPROVED') return null;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dueDay - today) / 86400000);
  if (diffDays < 0) return { label: `OVERDUE (${Math.abs(diffDays)}d)`, tone: 'overdue' };
  if (diffDays === 0) return { label: 'DUE TODAY', tone: 'today' };
  return { label: `Due ${due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, tone: 'upcoming' };
}