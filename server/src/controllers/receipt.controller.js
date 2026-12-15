import { webcrypto } from 'crypto';
import { prisma } from '../lib/prisma.js';
import { createAuditLog } from '../utils/audit.js';
import { emitToUser } from '../sockets/index.js';
import { contains } from '../utils/query.js';
import { recordFileMovement } from '../utils/fileMovement.js';
import { hashNoteContent } from '../utils/noteIntegrity.js';
import {
  ACTIONS,
  APPROVAL_STATUS,
  FILE_CATEGORIES,
  FILE_STATUS,
  GATE,
  PRIORITY,
  RECEIPT_MODES,
  RECEIPT_STATUS,
  SECRECY,
} from '../constants.js';
import { fileInclude, toPublicFile } from '../utils/fileView.js';
import { buildEFileNo } from './file.controller.js';

function randomCode(len = 6) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  const arr = new Uint32Array(len);
  webcrypto.getRandomValues(arr);
  for (let i = 0; i < len; i++) rand += chars[arr[i] % chars.length];
  return rand;
}

function toPublicReceipt(r) {
  return {
    id: r.id,
    diaryNo: r.diaryNo,
    subject: r.subject,
    senderName: r.senderName,
    senderOrg: r.senderOrg || null,
    mode: r.mode,
    category: r.category,
    priority: r.priority,
    status: r.status,
    remarks: r.remarks || null,
    receivedDate: r.receivedDate,
    filename: r.filename || null,
    fileUrl: r.fileUrl || null,
    mimeType: r.mimeType || null,
    sizeBytes: r.sizeBytes || null,
    createdBy: r.createdBy
      ? { id: r.createdBy.id, name: r.createdBy.name, role: r.createdBy.role, deptId: r.createdBy.deptId }
      : null,
    holder: r.holder
      ? { id: r.holder.id, name: r.holder.name, role: r.holder.role, deptId: r.holder.deptId }
      : null,
    putUpFile: r.putUpFile
      ? { id: r.putUpFile.id, refNo: r.putUpFile.refNo, eFileNo: r.putUpFile.eFileNo, subject: r.putUpFile.subject }
      : null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

const receiptInclude = {
  createdBy: { select: { id: true, name: true, role: true, deptId: true } },
  holder: { select: { id: true, name: true, role: true, deptId: true } },
  putUpFile: { select: { id: true, refNo: true, eFileNo: true, subject: true } },
};

export async function listReceipts(req, res, next) {
  try {
    if (req.user.role === 'SUPERADMIN') {
      return res.json({ receipts: [], counts: { all: 0, pending: 0, putUp: 0, inbox: 0 } });
    }
    const { status = 'ALL', view = 'all', q = '' } = req.query || {};
    const scope = req.user.role === 'CEO'
      ? {}
      : req.user.role === 'DEPT_HEAD'
        ? {
            OR: [
              { createdById: req.user.id },
              { holderId: req.user.id },
              { holder: { deptId: req.user.deptId } },
              { createdBy: { deptId: req.user.deptId } },
            ],
          }
        : { OR: [{ createdById: req.user.id }, { holderId: req.user.id }] };

    const filters = [];
    if (Object.keys(scope).length) filters.push(scope);
    if (view === 'inbox') {
      filters.push({ holderId: req.user.id, status: RECEIPT_STATUS.PENDING });
    }
    if (status && status !== 'ALL') {
      filters.push({ status });
    }
    if (q) {
      filters.push({
        OR: [
          { diaryNo: contains(q) },
          { subject: contains(q) },
          { senderName: contains(q) },
          { senderOrg: contains(q) },
        ],
      });
    }

    const where = filters.length === 0 ? {} : filters.length === 1 ? filters[0] : { AND: filters };

    const [receipts, allCount, pendingCount, putUpCount, inboxCount] = await Promise.all([
      prisma.receipt.findMany({
        where,
        include: receiptInclude,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.receipt.count({ where: scope }),
      prisma.receipt.count({ where: Object.keys(scope).length ? { AND: [scope, { status: RECEIPT_STATUS.PENDING }] } : { status: RECEIPT_STATUS.PENDING } }),
      prisma.receipt.count({ where: Object.keys(scope).length ? { AND: [scope, { status: RECEIPT_STATUS.PUT_UP }] } : { status: RECEIPT_STATUS.PUT_UP } }),
      prisma.receipt.count({ where: Object.keys(scope).length ? { AND: [scope, { holderId: req.user.id, status: RECEIPT_STATUS.PENDING }] } : { holderId: req.user.id, status: RECEIPT_STATUS.PENDING } }),
    ]);

    res.json({
      receipts: receipts.map(toPublicReceipt),
      counts: { all: allCount, pending: pendingCount, putUp: putUpCount, inbox: inboxCount },
    });
  } catch (err) {
    next(err);
  }
}

export async function createReceipt(req, res, next) {
  try {
    if (req.user.role === 'SUPERADMIN') {
      return res.status(403).json({ error: 'Administrators do not diarise Dak receipts' });
    }
    const {
      subject,
      senderName,
      senderOrg = '',
      mode: rawMode = 'POST',
      category: rawCategory = 'GENERAL',
      priority: rawPriority = 'NORMAL',
      remarks = '',
      receivedDate: rawDate,
      holderId: rawHolderId,
    } = req.body || {};

    if (!subject || !String(subject).trim()) {
      return res.status(400).json({ error: 'Receipt subject is required' });
    }
    if (!senderName || !String(senderName).trim()) {
      return res.status(400).json({ error: 'Sender name is required' });
    }

    const mode = RECEIPT_MODES.includes(rawMode) ? rawMode : 'POST';
    const category = FILE_CATEGORIES.includes(rawCategory) ? rawCategory : 'GENERAL';
    const priority = PRIORITY.includes(rawPriority) ? rawPriority : 'NORMAL';
    const parsedDate = rawDate ? new Date(rawDate) : new Date();
    const receivedDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    let holderId = req.user.id;
    if (rawHolderId) {
      const target = await prisma.user.findUnique({ where: { id: rawHolderId } });
      if (target && target.role !== 'SUPERADMIN') holderId = target.id;
    }

    const year = new Date().getFullYear();
    const diaryNo = `DAK-${year}-${randomCode(5)}`;
    const uploaded = req.file || null;

    const receipt = await prisma.receipt.create({
      data: {
        diaryNo,
        subject: String(subject).trim().toUpperCase(),
        senderName: String(senderName).trim(),
        senderOrg: senderOrg ? String(senderOrg).trim() : null,
        mode,
        category,
        priority,
        status: RECEIPT_STATUS.PENDING,
        remarks: remarks ? String(remarks).trim() : null,
        receivedDate,
        filename: uploaded?.originalname || null,
        fileUrl: uploaded ? `/uploads/${uploaded.filename}` : null,
        mimeType: uploaded?.mimetype || null,
        sizeBytes: uploaded?.size || null,
        createdById: req.user.id,
        holderId,
      },
      include: receiptInclude,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.RECEIPT_CREATED,
      details: { diaryNo: receipt.diaryNo, subject: receipt.subject, sender: receipt.senderName },
      ipAddress: req.ipAddress,
    });

    if (holderId !== req.user.id) {
      emitToUser(holderId, 'file:forwarded', { refNo: receipt.diaryNo, subject: `New Dak: ${receipt.subject}` });
    }

    res.status(201).json({ receipt: toPublicReceipt(receipt) });
  } catch (err) {
    next(err);
  }
}

export async function forwardReceipt(req, res, next) {
  try {
    const { toUserId, remarks = '' } = req.body || {};
    if (!toUserId) return res.status(400).json({ error: 'Recipient officer is required' });

    const existing = await prisma.receipt.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Receipt not found' });

    const target = await prisma.user.findUnique({ where: { id: toUserId } });
    if (!target || target.role === 'SUPERADMIN') {
      return res.status(400).json({ error: 'Invalid recipient user' });
    }

    const updated = await prisma.receipt.update({
      where: { id: existing.id },
      data: {
        holderId: target.id,
        remarks: remarks ? String(remarks).trim() : existing.remarks,
      },
      include: receiptInclude,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.RECEIPT_FORWARDED,
      details: { diaryNo: updated.diaryNo, toUser: target.name },
      ipAddress: req.ipAddress,
    });

    emitToUser(target.id, 'file:forwarded', { refNo: updated.diaryNo, subject: `Dak forwarded: ${updated.subject}` });
    res.json({ receipt: toPublicReceipt(updated) });
  } catch (err) {
    next(err);
  }
}

export async function putUpReceipt(req, res, next) {
  try {
    if (req.user.role === 'SUPERADMIN') {
      return res.status(403).json({ error: 'Administrators cannot put up files' });
    }
    const {
      mode = 'new',
      fileId: existingFileId,
      subject,
      priority: rawPriority,
      secrecy: rawSecrecy = 'INTERNAL',
      category: rawCategory,
      assignedOfficerId: rawOfficerId,
      initialNote = '',
    } = req.body || {};

    const receipt = await prisma.receipt.findUnique({ where: { id: req.params.id } });
    if (!receipt) return res.status(404).json({ error: 'Receipt not found' });
    if (receipt.status === RECEIPT_STATUS.PUT_UP && receipt.putUpFileId) {
      return res.status(409).json({ error: 'This Dak receipt has already been put up in a file' });
    }

    let targetFile = null;

    if (mode === 'existing') {
      if (!existingFileId) return res.status(400).json({ error: 'Select a target file' });
      const found = await prisma.subjectFile.findUnique({
        where: { id: existingFileId },
        include: { attachments: { select: { pageOrder: true } } },
      });
      if (!found) return res.status(404).json({ error: 'Target file not found' });

      if (receipt.fileUrl && receipt.filename) {
        const maxPage = (found.attachments || []).reduce((m, a) => Math.max(m, a.pageOrder || 0), 0);
        await prisma.attachment.create({
          data: {
            fileId: found.id,
            noteId: null,
            docType: 'PUC',
            pageOrder: maxPage + 1,
            filename: `${receipt.diaryNo} - ${receipt.filename}`,
            fileUrl: receipt.fileUrl,
            mimeType: receipt.mimeType || 'application/pdf',
            sizeBytes: receipt.sizeBytes || 0,
          },
        });
      }

      await recordFileMovement(prisma, {
        fileId: found.id,
        actor: req.user,
        action: 'PUC_ATTACHED',
        details: `Receipt ${receipt.diaryNo} (${receipt.senderName}) put up as PUC`,
      });

      targetFile = await prisma.subjectFile.findUnique({ where: { id: found.id }, include: fileInclude });
    } else {
      const fileSubject = (subject && String(subject).trim()) ? String(subject).trim().toUpperCase() : receipt.subject;
      const priority = PRIORITY.includes(rawPriority) ? rawPriority : receipt.priority;
      const secrecy = SECRECY.includes(rawSecrecy) ? rawSecrecy : 'INTERNAL';
      const category = FILE_CATEGORIES.includes(rawCategory) ? rawCategory : receipt.category;

      let assignedOfficerId = rawOfficerId || null;
      if (req.user.role === 'STAFF' && !assignedOfficerId && req.user.deptId) {
        const deptHead = await prisma.user.findFirst({ where: { role: 'DEPT_HEAD', deptId: req.user.deptId } });
        assignedOfficerId = deptHead?.id || null;
      }

      const deptId = req.user.deptId || 'ADMIN';
      const refNo = `DMS-${randomCode(6)}`;
      const eFileNo = buildEFileNo(deptId, refNo);
      const noteText = String(initialNote || '').trim() ||
        `Put up Dak Receipt ${receipt.diaryNo} received from ${receipt.senderName}${receipt.senderOrg ? ` (${receipt.senderOrg})` : ''} as PUC for kind perusal and orders.`;
      const confirmedAt = new Date();

      const created = await prisma.subjectFile.create({
        data: {
          refNo,
          eFileNo,
          subject: fileSubject,
          category,
          priority,
          secrecy,
          status: FILE_STATUS.DEPT_HEAD_REVIEW,
          creatorId: req.user.id,
          assignedOfficerId,
          holderId: assignedOfficerId || req.user.id,
          targetDepts: { create: [{ deptId }] },
          approvalMatrix: {
            create: [
              { deptId, gate: GATE.DEPT, status: APPROVAL_STATUS.PENDING, comments: 'Put up from Dak receipt' },
              { deptId, gate: GATE.CEO, status: APPROVAL_STATUS.PENDING },
            ],
          },
          notes: {
            create: {
              version: 1,
              order: 1,
              content: noteText,
              sentTo: deptId,
              authorId: req.user.id,
              status: 'GREEN',
              isLocked: true,
              confirmedAt,
              contentHash: hashNoteContent({ content: noteText, authorId: req.user.id, confirmedAt }),
            },
          },
          ...(receipt.fileUrl && receipt.filename
            ? {
                attachments: {
                  create: {
                    docType: 'PUC',
                    pageOrder: 1,
                    filename: `${receipt.diaryNo} - ${receipt.filename}`,
                    fileUrl: receipt.fileUrl,
                    mimeType: receipt.mimeType || 'application/pdf',
                    sizeBytes: receipt.sizeBytes || 0,
                  },
                },
              }
            : {}),
        },
        include: fileInclude,
      });

      await recordFileMovement(prisma, {
        fileId: created.id,
        actor: req.user,
        toUser: created.assignedOfficer,
        action: 'FILE_CREATED',
        details: `Created from Dak ${receipt.diaryNo} (Put Up as PUC)`,
      });

      targetFile = created;
    }

    const updatedReceipt = await prisma.receipt.update({
      where: { id: receipt.id },
      data: {
        status: RECEIPT_STATUS.PUT_UP,
        putUpFileId: targetFile.id,
      },
      include: receiptInclude,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.RECEIPT_PUT_UP,
      details: { diaryNo: receipt.diaryNo, refNo: targetFile.refNo, mode },
      ipAddress: req.ipAddress,
    });

    res.json({
      receipt: toPublicReceipt(updatedReceipt),
      file: toPublicFile(targetFile, req.user.id),
    });
  } catch (err) {
    next(err);
  }
}
