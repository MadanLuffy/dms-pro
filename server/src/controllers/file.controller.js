import { webcrypto } from 'crypto';
import { prisma } from '../lib/prisma.js';
import { createAuditLog } from '../utils/audit.js';
import { emitToUser } from '../sockets/index.js';
import { emitToFileAudience, emitToFileParticipants } from '../utils/fileAudience.js';
import { contains, parsePagination } from '../utils/query.js';
import { unlinkUploadByUrl } from '../utils/diskFile.js';
import { canDeleteSubjectFile } from '../utils/filePolicy.js';
import { parseIdList } from '../utils/confirmDepts.js';
import { recordFileMovement } from '../utils/fileMovement.js';
import { hashNoteContent } from '../utils/noteIntegrity.js';
import {
  FILE_STATUS,
  APPROVAL_STATUS,
  GATE,
  PRIORITY,
  SECRECY,
  FILE_CATEGORIES,
  DOC_TYPES,
  ACTIONS,
} from '../constants.js';
import {
  fileInclude,
  listFileInclude,
  toPublicFile,
  toPublicListFile,
  canAccessFile,
} from '../utils/fileView.js';

function generateRefNo() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  const arr = new Uint32Array(6);
  webcrypto.getRandomValues(arr);
  for (let i = 0; i < 6; i++) rand += chars[arr[i] % chars.length];
  return `DMS-${rand}`;
}

export function buildEFileNo(deptId, refNo) {
  const dept = (deptId || 'GEN').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'GEN';
  const yr = new Date().getFullYear();
  const suffix = (refNo || '').replace(/^DMS-/, '');
  return `eFile/${dept}/${yr}/${suffix}`;
}

function getUserFileScope(user) {
  if (!user) return null;
  if (user.role === 'STAFF') {
    return {
      OR: [
        { creatorId: user.id },
        { assignedOfficerId: user.id },
        { holderId: user.id },
        { movements: { some: { OR: [{ fromUserId: user.id }, { toUserId: user.id }] } } },
      ],
    };
  }
  if (user.role === 'DEPT_HEAD') {
    return {
      OR: [
        { creatorId: user.id },
        { holderId: user.id },
        { assignedOfficerId: user.id },
        { targetDepts: { some: { deptId: user.deptId } } },
        { movements: { some: { OR: [{ fromUserId: user.id }, { toUserId: user.id }] } } },
      ],
    };
  }
  if (user.role === 'CEO') {
    return {};
  }
  return null;
}

function getInboxCondition(userId) {
  return {
    OR: [
      { holderId: userId },
      { AND: [{ holderId: null }, { assignedOfficerId: userId }] },
      { AND: [{ holderId: null }, { assignedOfficerId: null }, { creatorId: userId }] },
    ],
  };
}

function scopedWhere(scope, extra = {}) {
  const parts = [];
  if (scope && Object.keys(scope).length > 0) parts.push(scope);
  if (extra && Object.keys(extra).length > 0) parts.push(extra);
  if (parts.length === 0) return {};
  if (parts.length === 1) return parts[0];
  return { AND: parts };
}

export async function listFiles(req, res, next) {
  try {
    const userScope = getUserFileScope(req.user);
    if (!userScope) {
      return res.json({
        files: [],
        total: 0,
        page: 1,
        pageSize: 50,
        counts: { all: 0, dept: 0, ceo: 0, approved: 0, returned: 0, inbox: 0, sent: 0, created: 0, parked: 0, closed: 0 },
      });
    }

    const { status, department, q, view } = req.query || {};
    const { page, pageSize, skip, take } = parsePagination(req.query);
    const inboxCond = getInboxCondition(req.user.id);

    const filterConditions = [];
    if (Object.keys(userScope).length > 0) {
      filterConditions.push(userScope);
    }
    if (view === 'inbox') {
      filterConditions.push(inboxCond);
      filterConditions.push({ status: { not: FILE_STATUS.APPROVED } });
      filterConditions.push({ isParked: false });
    } else if (view === 'sent') {
      filterConditions.push({ NOT: inboxCond });
      filterConditions.push({ status: { not: FILE_STATUS.APPROVED } });
      filterConditions.push({ isParked: false });
      filterConditions.push({
        OR: [
          { creatorId: req.user.id },
          { movements: { some: { fromUserId: req.user.id } } },
        ],
      });
    } else if (view === 'created') {
      filterConditions.push({ creatorId: req.user.id });
    } else if (view === 'parked') {
      filterConditions.push({ isParked: true });
    } else if (view === 'closed') {
      filterConditions.push({ status: FILE_STATUS.APPROVED });
    }

    if (status && status !== 'ALL') {
      filterConditions.push({ status });
    }
    if (department && department !== 'ALL') {
      filterConditions.push({ targetDepts: { some: { deptId: department } } });
    }
    if (q) {
      filterConditions.push({
        OR: [
          { subject: contains(q) },
          { refNo: contains(q) },
          { eFileNo: contains(q) },
          { creator: { name: contains(q) } },
        ],
      });
    }

    const where = filterConditions.length === 0
      ? {}
      : filterConditions.length === 1
        ? filterConditions[0]
        : { AND: filterConditions };

    const [
      total,
      files,
      allCount,
      deptCount,
      ceoCount,
      approvedCount,
      returnedCount,
      inboxCount,
      sentCount,
      createdCount,
      parkedCount,
    ] = await Promise.all([
      prisma.subjectFile.count({ where }),
      prisma.subjectFile.findMany({
        where,
        include: listFileInclude,
        orderBy: { updatedAt: 'desc' },
        skip,
        take,
      }),
      prisma.subjectFile.count({ where: scopedWhere(userScope) }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { status: 'DEPT_HEAD_REVIEW' }) }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { status: 'CEO_REVIEW' }) }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { status: 'APPROVED' }) }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { status: 'RETURNED' }) }),
      prisma.subjectFile.count({
        where: scopedWhere(userScope, {
          AND: [inboxCond, { status: { not: FILE_STATUS.APPROVED } }, { isParked: false }],
        }),
      }),
      prisma.subjectFile.count({
        where: scopedWhere(userScope, {
          AND: [
            { NOT: inboxCond },
            { status: { not: FILE_STATUS.APPROVED } },
            { isParked: false },
            { OR: [{ creatorId: req.user.id }, { movements: { some: { fromUserId: req.user.id } } }] },
          ],
        }),
      }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { creatorId: req.user.id }) }),
      prisma.subjectFile.count({ where: scopedWhere(userScope, { isParked: true }) }),
    ]);

    res.json({
      files: files.map(toPublicListFile),
      total,
      page,
      pageSize,
      counts: {
        all: allCount,
        dept: deptCount,
        ceo: ceoCount,
        approved: approvedCount,
        returned: returnedCount,
        inbox: inboxCount,
        sent: sentCount,
        created: createdCount,
        parked: parkedCount,
        closed: approvedCount,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getFile(req, res, next) {
  try {
    let file = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: fileInclude,
    });
    if (!file) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (['DEPT_HEAD', 'CEO'].includes(req.user.role)) {
      const unseen = await prisma.note.count({
        where: {
          fileId: file.id,
          status: 'GREEN',
          seenByHead: false,
          authorId: { not: req.user.id },
        },
      });
      if (unseen > 0) {
        await prisma.note.updateMany({
          where: {
            fileId: file.id,
            status: 'GREEN',
            seenByHead: false,
            authorId: { not: req.user.id },
          },
          data: {
            seenByHead: true,
            seenAt: new Date(),
          },
        });
        file = await prisma.subjectFile.findUnique({
          where: { id: req.params.id },
          include: fileInclude,
        });
        await emitToFileParticipants(file, 'notes:seen', { fileId: file.id, seenBy: req.user.name });
      }
    }

    res.json({ file: toPublicFile(file, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function createFile(req, res, next) {
  try {
    if (req.user.role === 'SUPERADMIN') {
      return res.status(403).json({ error: 'Administrators manage users and departments, not file workflows' });
    }
    const {
      subject,
      priority: rawPriority = 'NORMAL',
      secrecy: rawSecrecy = 'INTERNAL',
      category: rawCategory = 'GENERAL',
      docType: rawDocType = 'PUC',
      dueDate: rawDueDate = null,
      initialNote = '',
      assignedOfficerId: rawOfficerId = null,
      targetDeptIds,
    } = req.body || {};
    let assignedOfficerId = rawOfficerId;
    if (assignedOfficerId === 'null' || assignedOfficerId === 'undefined' || assignedOfficerId === '') {
      assignedOfficerId = null;
    }
    let deptHead = null;
    if (req.user.role === 'STAFF' && req.user.deptId) {
      deptHead = await prisma.user.findFirst({
        where: { role: 'DEPT_HEAD', deptId: req.user.deptId },
      });
      if (deptHead && !assignedOfficerId) {
        assignedOfficerId = deptHead.id;
      }
    }
    const deptIds = parseIdList(targetDeptIds);
    if (!deptIds.length && req.user.deptId) {
      deptIds.push(req.user.deptId);
    }
    if (!subject || typeof subject !== 'string') {
      return res.status(400).json({ error: 'Subject is required' });
    }
    const subjectTitle = subject.trim().toUpperCase();
    if (!subjectTitle) {
      return res.status(400).json({ error: 'Subject is required' });
    }
    const priority = PRIORITY.includes(rawPriority) ? rawPriority : 'NORMAL';
    const secrecy = SECRECY.includes(rawSecrecy) ? rawSecrecy : 'INTERNAL';
    const category = FILE_CATEGORIES.includes(rawCategory) ? rawCategory : 'GENERAL';
    const docType = DOC_TYPES.includes(rawDocType) ? rawDocType : 'PUC';
    const dueDate = rawDueDate ? new Date(rawDueDate) : null;
    const validDueDate = dueDate && !Number.isNaN(dueDate.getTime()) ? dueDate : null;

    if (deptIds.length) {
      const depts = await prisma.department.findMany({ where: { id: { in: deptIds } } });
      if (depts.length !== new Set(deptIds).size) {
        return res.status(400).json({ error: 'Invalid target department' });
      }
    }

    if (assignedOfficerId) {
      const officer = await prisma.user.findUnique({ where: { id: assignedOfficerId } });
      if (!officer) return res.status(400).json({ error: 'Invalid officer' });
      if (officer.role === 'SUPERADMIN') return res.status(400).json({ error: 'Administrators cannot be assigned as file officers' });
    }

    const departments = deptIds.length ? await prisma.department.findMany() : [];
    const isCeoOnly = Boolean(deptIds.length && departments.length && deptIds.length >= Math.max(departments.length - 1, 1));

    let refNo;
    for (let i = 0; i < 5; i++) {
      const candidate = generateRefNo();
      const existing = await prisma.subjectFile.findUnique({ where: { refNo: candidate } });
      if (!existing) {
        refNo = candidate;
        break;
      }
    }
    if (!refNo) return res.status(500).json({ error: 'Could not allocate a reference number' });

    const eFileNo = buildEFileNo(deptIds[0] || req.user.deptId, refNo);
    const initialNoteContent = String(initialNote || '');
    const initialNoteConfirmedAt = new Date();
    const file = await prisma.subjectFile.create({
      data: {
        refNo,
        eFileNo,
        subject: subjectTitle,
        category,
        priority,
        secrecy,
        dueDate: validDueDate,
        status: FILE_STATUS.DEPT_HEAD_REVIEW,
        creatorId: req.user.id,
        assignedOfficerId,
        holderId: (initialNoteContent.trim() || (req.files && req.files.length > 0))
          ? (assignedOfficerId || req.user.id)
          : req.user.id,
        ...(deptIds.length
          ? {
              targetDepts: { create: deptIds.map((deptId) => ({ deptId })) },
              approvalMatrix: {
                create: [
                  ...deptIds.map((deptId, idx) => ({
                    deptId,
                    gate: GATE.DEPT,
                    status: APPROVAL_STATUS.PENDING,
                    comments: idx === 0 ? 'New file awaiting department approval' : null,
                  })),
                  {
                    deptId: isCeoOnly ? departments[0].id : deptIds[0],
                    gate: GATE.CEO,
                    status: APPROVAL_STATUS.PENDING,
                  },
                ],
              },
            }
          : {}),
        notes: initialNoteContent.trim()
          ? {
              create: {
                version: 1,
                order: 1,
                content: initialNoteContent,
                sentTo: (req.user.role === 'STAFF' && deptHead) ? `${deptHead.name} (DEPT HEAD)` : (deptIds.join(', ') || ''),
                authorId: req.user.id,
                status: 'GREEN',
                isLocked: true,
                contentHash: hashNoteContent({ content: initialNoteContent, authorId: req.user.id, confirmedAt: initialNoteConfirmedAt }),
                confirmedAt: initialNoteConfirmedAt,
              },
            }
          : undefined,
      },
      include: fileInclude,
    });

    if (req.files && req.files.length > 0) {
      await prisma.attachment.createMany({
        data: req.files.map((f, idx) => ({
          fileId: file.id,
          noteId: null,
          docType,
          dfaStatus: docType === 'DFA' ? 'DRAFT' : null,
          pageOrder: idx + 1,
          filename: f.originalname,
          fileUrl: `/uploads/${f.filename}`,
          mimeType: f.mimetype,
          sizeBytes: f.size,
        })),
      });
    }

    const hydratedFile = await prisma.subjectFile.findUnique({
      where: { id: file.id },
      include: fileInclude,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.FILE_CREATED,
      details: { refNo: file.refNo, eFileNo: file.eFileNo, subject: file.subject, targetDepts: deptIds },
      ipAddress: req.ipAddress,
    });

    await recordFileMovement(prisma, {
      fileId: file.id,
      actor: req.user,
      toUser: file.assignedOfficer,
      action: 'FILE_CREATED',
      details: 'File initiated in e-Office and sent for review',
    });

    await emitToFileAudience(file, 'file:created', {
      fileId: file.id,
      refNo: file.refNo,
      subject: file.subject,
    });
    for (const deptId of deptIds) {
      const heads = await prisma.user.findMany({ where: { deptId, role: 'DEPT_HEAD' } });
      for (const u of heads) {
        if (u.id === req.user.id) continue;
        emitToUser(u.id, 'file:forwarded', {
          fileId: file.id,
          refNo: file.refNo,
          subject: file.subject,
        });
      }
    }
    if (assignedOfficerId && assignedOfficerId !== req.user.id) {
      emitToUser(assignedOfficerId, 'file:forwarded', {
        fileId: file.id,
        refNo: file.refNo,
        subject: file.subject,
      });
    }

    res.status(201).json({ file: toPublicFile(hydratedFile || file, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function updateFile(req, res, next) {
  try {
    const { assignedOfficerId, secrecy, resubmit } = req.body || {};
    const existing = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: { assignedOfficer: true },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (req.user.role === 'SUPERADMIN' || existing.creatorId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden: only the file creator can update this file' });
    }

    const data = {};
    let newOfficer = existing.assignedOfficer;
    if (resubmit && existing.status === FILE_STATUS.RETURNED) {
      const returnedGate = await prisma.approvalMatrix.findFirst({
        where: { fileId: existing.id, status: APPROVAL_STATUS.RETURNED },
      });
      if (!returnedGate) return res.status(400).json({ error: 'No returned approval found to resubmit' });
      await prisma.approvalMatrix.updateMany({
        where: { fileId: existing.id, status: APPROVAL_STATUS.RETURNED },
        data: { status: APPROVAL_STATUS.PENDING, reviewedBy: null, comments: null, timestamp: null },
      });
      data.status = returnedGate.gate === GATE.CEO ? FILE_STATUS.CEO_REVIEW : FILE_STATUS.DEPT_HEAD_REVIEW;
      await createAuditLog({
        userId: req.user.id,
        userName: req.user.name,
        action: 'FILE_RESUBMITTED',
        details: { refNo: existing.refNo },
        ipAddress: req.ipAddress,
      });
    }
    if (secrecy && SECRECY.includes(secrecy)) data.secrecy = secrecy;
    if (assignedOfficerId !== undefined) {
      const officer = await prisma.user.findUnique({ where: { id: assignedOfficerId } });
      if (assignedOfficerId && !officer) return res.status(400).json({ error: 'Invalid officer' });
      if (assignedOfficerId && officer.role === 'SUPERADMIN') {
        return res.status(400).json({ error: 'Administrators cannot be assigned as file officers' });
      }
      data.assignedOfficerId = assignedOfficerId || null;
      data.holderId = assignedOfficerId || existing.creatorId;
      newOfficer = officer;
    }

    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'Nothing to update' });
    const file = await prisma.subjectFile.update({
      where: { id: existing.id },
      data,
      include: fileInclude,
    });
    const previousHolderId = existing.holderId || existing.assignedOfficerId || existing.creatorId;
    const nextHolderId = assignedOfficerId || existing.creatorId;
    const assignedChanged = assignedOfficerId !== undefined && (
      previousHolderId !== nextHolderId ||
      (existing.assignedOfficerId || null) !== (assignedOfficerId || null)
    );
    if (assignedChanged) {
      const action = assignedOfficerId ? 'FORWARDED' : 'UNASSIGNED';
      const previousHolder = previousHolderId === req.user.id
        ? req.user
        : await prisma.user.findUnique({ where: { id: previousHolderId } });
      await recordFileMovement(prisma, {
        fileId: existing.id,
        actor: req.user,
        fromUser: previousHolder,
        toUser: newOfficer,
        action,
        details: assignedOfficerId ? 'Officer assignment changed' : 'Officer assignment cleared',
      });
      if (newOfficer && newOfficer.id !== req.user.id) {
        emitToUser(newOfficer.id, 'file:forwarded', {
          fileId: file.id,
          refNo: file.refNo,
          subject: file.subject,
        });
      }
    }
    if (resubmit && existing.status === FILE_STATUS.RETURNED) {
      await recordFileMovement(prisma, {
        fileId: existing.id,
        actor: req.user,
        fromUser: req.user,
        toUser: file.assignedOfficer,
        action: 'RESUBMITTED',
        details: 'File resubmitted for review',
      });
    }
    res.json({ file: toPublicFile(file, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function deleteFile(req, res, next) {
  try {
    const existing = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: { targetDepts: true },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (!canDeleteSubjectFile(req.user, existing)) {
      if (existing.status === FILE_STATUS.APPROVED) {
        return res.status(403).json({ error: 'Approved files cannot be deleted' });
      }
      return res.status(403).json({ error: 'Only the person who created this file can delete it' });
    }

    const attachments = await prisma.attachment.findMany({ where: { fileId: existing.id } });

    await prisma.$transaction([
      prisma.receipt.updateMany({ where: { putUpFileId: existing.id }, data: { putUpFileId: null, status: 'PENDING' } }),
      prisma.attachment.deleteMany({ where: { fileId: existing.id } }),
      prisma.note.deleteMany({ where: { fileId: existing.id } }),
      prisma.subjectFileDept.deleteMany({ where: { fileId: existing.id } }),
      prisma.approvalMatrix.deleteMany({ where: { fileId: existing.id } }),
      prisma.fileMovement.deleteMany({ where: { fileId: existing.id } }),
      prisma.subjectFile.delete({ where: { id: existing.id } }),
    ]);

    for (const att of attachments) {
      unlinkUploadByUrl(att.fileUrl);
    }

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: 'FILE_DELETED',
      details: { refNo: existing.refNo },
      ipAddress: req.ipAddress,
    });
    await emitToFileAudience(existing, 'file:deleted', { fileId: existing.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
}

export async function forwardFile(req, res, next) {
  try {
    if (req.user.role === 'SUPERADMIN') {
      return res.status(403).json({ error: 'Administrators cannot participate in file routing' });
    }
    const { toUserId, remarks = '', priority, dueDate, addAsNote = false } = req.body || {};
    if (!toUserId) return res.status(400).json({ error: 'Recipient officer (toUserId) is required' });

    const existing = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: { targetDepts: true, approvalMatrix: true },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, existing)) return res.status(403).json({ error: 'Forbidden' });
    if (existing.status === FILE_STATUS.APPROVED) {
      return res.status(409).json({ error: 'Approved/Closed files cannot be forwarded' });
    }

    const holderId = existing.holderId || existing.assignedOfficerId || existing.creatorId;
    if (holderId !== req.user.id && req.user.role !== 'CEO') {
      return res.status(403).json({ error: 'Only the current file holder can send/forward this file' });
    }

    const toUser = await prisma.user.findUnique({ where: { id: toUserId }, include: { department: true } });
    if (!toUser || toUser.role === 'SUPERADMIN') {
      return res.status(400).json({ error: 'Invalid recipient officer' });
    }

    const updateData = {
      assignedOfficerId: toUser.id,
      holderId: toUser.id,
      isParked: false,
      parkedReason: null,
    };
    if (priority && PRIORITY.includes(priority)) updateData.priority = priority;
    if (dueDate !== undefined) {
      const parsed = dueDate ? new Date(dueDate) : null;
      updateData.dueDate = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
    }

    // Ensure target dept approval row exists if forwarding to a new department head
    if (toUser.deptId) {
      await prisma.subjectFileDept.upsert({
        where: { fileId_deptId: { fileId: existing.id, deptId: toUser.deptId } },
        update: {},
        create: { fileId: existing.id, deptId: toUser.deptId },
      });
    }

    if (addAsNote && String(remarks).trim()) {
      const lastNote = await prisma.note.findFirst({ where: { fileId: existing.id }, orderBy: { order: 'desc' } });
      const confirmedAt = new Date();
      await prisma.note.create({
        data: {
          fileId: existing.id,
          authorId: req.user.id,
          content: String(remarks).trim(),
          sentTo: `${toUser.name} (${toUser.role.replace(/_/g, ' ')})`,
          recipientId: toUser.id,
          version: (lastNote?.version || 0) + 1,
          order: (lastNote?.order || 0) + 1,
          status: 'GREEN',
          isLocked: true,
          confirmedAt,
          contentHash: hashNoteContent({ content: String(remarks).trim(), authorId: req.user.id, confirmedAt }),
        },
      });
    }

    const file = await prisma.subjectFile.update({
      where: { id: existing.id },
      data: updateData,
      include: fileInclude,
    });

    await recordFileMovement(prisma, {
      fileId: existing.id,
      actor: req.user,
      fromUser: req.user,
      toUser,
      action: 'FORWARDED',
      details: String(remarks || '').trim() || `Forwarded to ${toUser.name}`,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.FILE_FORWARDED,
      details: { refNo: file.refNo, toUser: toUser.name, remarks: String(remarks || '').slice(0, 120) },
      ipAddress: req.ipAddress,
    });

    emitToUser(toUser.id, 'file:forwarded', { fileId: file.id, refNo: file.refNo, subject: file.subject });
    await emitToFileParticipants(file, 'file:forwarded', { fileId: file.id, refNo: file.refNo });

    res.json({ file: toPublicFile(file, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function pullBackFile(req, res, next) {
  try {
    const existing = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: {
        movements: { orderBy: { createdAt: 'desc' }, take: 5 },
        notes: { orderBy: { createdAt: 'desc' }, take: 5 },
        approvalMatrix: true,
        targetDepts: true,
      },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, existing)) return res.status(403).json({ error: 'Forbidden' });
    if (existing.status === FILE_STATUS.APPROVED) {
      return res.status(409).json({ error: 'Approved files cannot be pulled back' });
    }

    const latestMove = existing.movements?.[0];
    if (!latestMove || latestMove.action !== 'FORWARDED' || latestMove.fromUserId !== req.user.id) {
      return res.status(409).json({ error: 'Pull Back is only allowed by the sender immediately after forwarding' });
    }

    const holderId = existing.holderId || existing.assignedOfficerId;
    if (holderId === req.user.id) {
      return res.status(409).json({ error: 'This file is already on your desk' });
    }

    const actedAfterMove = (existing.notes || []).some(
      (n) => n.authorId !== req.user.id && n.createdAt > latestMove.createdAt
    );
    const decidedAfterMove = (existing.approvalMatrix || []).some(
      (a) => a.timestamp && a.timestamp > latestMove.createdAt
    );
    if (actedAfterMove || decidedAfterMove) {
      return res.status(409).json({ error: 'Cannot pull back: the recipient has already acted on this file' });
    }

    const previousHolder = holderId
      ? await prisma.user.findUnique({ where: { id: holderId } })
      : null;

    const file = await prisma.subjectFile.update({
      where: { id: existing.id },
      data: { holderId: req.user.id, assignedOfficerId: req.user.id },
      include: fileInclude,
    });

    await recordFileMovement(prisma, {
      fileId: existing.id,
      actor: req.user,
      fromUser: previousHolder,
      toUser: req.user,
      action: 'PULLED_BACK',
      details: String(req.body?.reason || '').trim() || 'Pulled back by sender before action',
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.FILE_PULLED_BACK,
      details: { refNo: file.refNo, fromHolder: previousHolder?.name || null },
      ipAddress: req.ipAddress,
    });

    await emitToFileParticipants(file, 'file:forwarded', { fileId: file.id, refNo: file.refNo });
    res.json({ file: toPublicFile(file, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function parkFile(req, res, next) {
  try {
    const { park = true, reason = '' } = req.body || {};
    const existing = await prisma.subjectFile.findUnique({
      where: { id: req.params.id },
      include: { targetDepts: true },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, existing)) return res.status(403).json({ error: 'Forbidden' });

    const holderId = existing.holderId || existing.assignedOfficerId || existing.creatorId;
    if (holderId !== req.user.id && req.user.role !== 'CEO') {
      return res.status(403).json({ error: 'Only the current file holder or MD can park/unpark this file' });
    }

    const isParked = Boolean(park);
    const file = await prisma.subjectFile.update({
      where: { id: existing.id },
      data: {
        isParked,
        parkedReason: isParked ? (String(reason).trim() || 'Parked for follow-up') : null,
      },
      include: fileInclude,
    });

    await recordFileMovement(prisma, {
      fileId: existing.id,
      actor: req.user,
      fromUser: req.user,
      toUser: req.user,
      action: isParked ? 'PARKED' : 'UNPARKED',
      details: isParked ? (String(reason).trim() || 'File parked') : 'File restored to active desk',
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.FILE_PARKED,
      details: { refNo: file.refNo, isParked, reason: String(reason).trim() },
      ipAddress: req.ipAddress,
    });

    res.json({ file: toPublicFile(file, req.user.id) });
  } catch (err) {
    next(err);
  }
}