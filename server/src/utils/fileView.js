export const fileInclude = {
  creator: { include: { department: true } },
  assignedOfficer: { include: { department: true } },
  targetDepts: { include: { department: true } },
  approvalMatrix: { include: { department: true, reviewer: true } },
  movements: { orderBy: { createdAt: 'desc' } },
  receipts: { orderBy: { createdAt: 'desc' } },
  notes: {
    include: {
      author: true,
      attachments: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  attachments: { orderBy: [{ pageOrder: 'asc' }, { uploadedAt: 'asc' }] },
};

export const listFileInclude = {
  creator: { include: { department: true } },
  assignedOfficer: { include: { department: true } },
  targetDepts: { include: { department: true } },
  movements: { orderBy: { createdAt: 'desc' }, take: 1 },
};

export const fileAccessSelect = {
  id: true,
  refNo: true,
  subject: true,
  creatorId: true,
  assignedOfficerId: true,
  holderId: true,
  targetDepts: { select: { deptId: true } },
};

function mapAttachment(att) {
  return {
    id: att.id,
    noteId: att.noteId || null,
    docType: att.docType || 'CORRESPONDENCE',
    dfaStatus: att.dfaStatus || null,
    dfaApprovedBy: att.dfaApprovedBy || null,
    dfaApprovedAt: att.dfaApprovedAt || null,
    pageOrder: att.pageOrder || 1,
    filename: att.filename,
    fileUrl: att.fileUrl,
    mimeType: att.mimeType,
    sizeBytes: att.sizeBytes,
    uploadedAt: att.uploadedAt,
  };
}

function toPublicNote(n) {
  return {
    id: n.id,
    parentId: n.parentId || null,
    version: n.version,
    content: n.content,
    sentTo: n.sentTo,
    status: n.status,
    isLocked: n.isLocked,
    contentHash: n.contentHash,
    confirmedAt: n.confirmedAt,
    recipientId: n.recipientId,
    updatedAt: n.updatedAt,
    createdAt: n.createdAt,
    author: { id: n.author?.id, name: n.author?.name, role: n.author?.role },
    attachments: (n.attachments || []).map(mapAttachment),
    seenByHead: Boolean(n.seenByHead),
    seenAt: n.seenAt || null,
    replies: [],
  };
}

function nestNotes(notes = [], viewerId) {
  const visibleNotes = notes.filter((note) => note.status !== 'YELLOW' || note.authorId === viewerId);
  const nodes = visibleNotes.map(toPublicNote);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const roots = [];
  for (const node of nodes) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId).replies.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function toPublicFile(file, viewerId) {
  if (!file) return null;
  return {
    id: file.id,
    refNo: file.refNo,
    eFileNo: file.eFileNo || null,
    subject: file.subject,
    category: file.category || 'GENERAL',
    priority: file.priority,
    secrecy: file.secrecy,
    status: file.status,
    dueDate: file.dueDate || null,
    isParked: Boolean(file.isParked),
    parkedReason: file.parkedReason || null,
    holderId: file.holderId || file.assignedOfficerId || file.creatorId,
    creator: {
      id: file.creator?.id,
      name: file.creator?.name,
      email: file.creator?.email,
      departmentName: file.creator?.department?.name,
    },
    assignedOfficer: file.assignedOfficer
      ? {
          id: file.assignedOfficer.id,
          name: file.assignedOfficer.name,
          departmentName: file.assignedOfficer.department?.name,
        }
      : null,
    targetDepts: file.targetDepts.map((t) => ({ id: t.department.id, name: t.department.name })),
    approvalMatrix: file.approvalMatrix.map((a) => ({
      id: a.id,
      deptId: a.deptId,
      gate: a.gate,
      status: a.status,
      departmentName: a.department?.name,
      reviewedBy: a.reviewer?.name || null,
      comments: a.comments,
      timestamp: a.timestamp,
    })),
    movements: (file.movements || []).map((movement) => ({
      id: movement.id,
      actorId: movement.actorId,
      actorName: movement.actorName,
      fromUserId: movement.fromUserId,
      fromUserName: movement.fromUserName,
      toUserId: movement.toUserId,
      toUserName: movement.toUserName,
      action: movement.action,
      details: movement.details,
      createdAt: movement.createdAt,
    })),
    receipts: (file.receipts || []).map((r) => ({
      id: r.id,
      diaryNo: r.diaryNo,
      subject: r.subject,
      senderName: r.senderName,
      senderOrg: r.senderOrg,
      receivedDate: r.receivedDate,
    })),
    notes: nestNotes(file.notes, viewerId),
    attachments: file.attachments.filter((attachment) => !attachment.noteId).map(mapAttachment),
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
  };
}

export function toPublicListFile(file) {
  const latestMovement = file.movements?.[0] || null;
  return {
    id: file.id,
    refNo: file.refNo,
    eFileNo: file.eFileNo || null,
    subject: file.subject,
    category: file.category || 'GENERAL',
    priority: file.priority,
    secrecy: file.secrecy,
    status: file.status,
    dueDate: file.dueDate || null,
    isParked: Boolean(file.isParked),
    holderId: file.holderId || file.assignedOfficerId || file.creatorId,
    creator: {
      id: file.creator?.id,
      name: file.creator?.name,
      deptId: file.creator?.deptId,
      departmentName: file.creator?.department?.name,
    },
    assignedOfficer: file.assignedOfficer
      ? {
          id: file.assignedOfficer.id,
          name: file.assignedOfficer.name,
          departmentName: file.assignedOfficer.department?.name,
        }
      : null,
    targetDepts: file.targetDepts.map((t) => ({ id: t.department.id, name: t.department.name })),
    lastMovement: latestMovement
      ? {
          action: latestMovement.action,
          actorName: latestMovement.actorName,
          fromUserName: latestMovement.fromUserName,
          toUserName: latestMovement.toUserName,
          createdAt: latestMovement.createdAt,
        }
      : null,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
  };
}

export function canAccessFile(user, file) {
  if (!user || !file) return false;
  if (user.role === 'CEO') return true;
  if (file.creatorId && user.id === file.creatorId) return true;
  if (file.assignedOfficerId && user.id === file.assignedOfficerId) return true;
  if (file.holderId && user.id === file.holderId) return true;
  if (user.role === 'DEPT_HEAD' && Array.isArray(file.targetDepts)) {
    return file.targetDepts.some((t) => t.deptId === user.deptId);
  }
  return false;
}
