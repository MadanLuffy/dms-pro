import { prisma } from '../lib/prisma.js';
import { createAuditLog } from '../utils/audit.js';
import { emitToFileParticipants } from '../utils/fileAudience.js';
import { canAccessFile, toPublicFile, fileInclude } from '../utils/fileView.js';
import { areAttachmentsLocked, canDeleteAttachment } from '../utils/attachmentPolicy.js';
import { unlinkUploadByUrl } from '../utils/diskFile.js';
import { recordFileMovement } from '../utils/fileMovement.js';
import { ACTIONS, DOC_TYPES, FILE_STATUS } from '../constants.js';

export async function uploadFileAttachments(req, res, next) {
  try {
    const { id: fileId } = req.params;
    const rawDocType = req.body?.docType || 'CORRESPONDENCE';
    const docType = DOC_TYPES.includes(rawDocType) ? rawDocType : 'CORRESPONDENCE';
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'Select at least one file to upload' });

    const existing = await prisma.subjectFile.findUnique({
      where: { id: fileId },
      include: {
        targetDepts: { select: { deptId: true } },
        attachments: { select: { pageOrder: true } },
      },
    });
    if (!existing) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, existing)) return res.status(403).json({ error: 'Forbidden' });
    if (existing.status === FILE_STATUS.APPROVED) {
      return res.status(409).json({ error: 'Approved/Closed files cannot receive new documents' });
    }

    const maxPage = (existing.attachments || []).reduce((max, a) => Math.max(max, a.pageOrder || 0), 0);

    await prisma.attachment.createMany({
      data: files.map((f, idx) => ({
        fileId,
        noteId: null,
        docType,
        dfaStatus: docType === 'DFA' ? 'DRAFT' : null,
        pageOrder: maxPage + idx + 1,
        filename: f.originalname,
        fileUrl: `/uploads/${f.filename}`,
        mimeType: f.mimetype,
        sizeBytes: f.size,
      })),
    });

    await recordFileMovement(prisma, {
      fileId,
      actor: req.user,
      action: docType === 'DFA' ? 'DFA_ADDED' : 'DOC_UPLOADED',
      details: `${docType}: ${files.map((f) => f.originalname).join(', ')}`,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.ATTACHMENT_ADDED,
      details: { refNo: existing.refNo, docType, files: files.map((f) => f.originalname) },
      ipAddress: req.ipAddress,
    });

    const updated = await prisma.subjectFile.findUnique({ where: { id: fileId }, include: fileInclude });
    await emitToFileParticipants(updated, 'note:added', { fileId, refNo: updated.refNo });
    res.status(201).json({ file: toPublicFile(updated, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function decideDfa(req, res, next) {
  try {
    const { id: fileId, attachmentId } = req.params;
    const { decision } = req.body || {};
    if (!['approve', 'return'].includes(decision)) {
      return res.status(400).json({ error: 'decision must be "approve" or "return"' });
    }
    if (!['DEPT_HEAD', 'CEO'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Only Department Heads or MD/CEO can approve or return a DFA' });
    }

    const attachment = await prisma.attachment.findFirst({
      where: { id: attachmentId, fileId },
      include: { file: { include: { targetDepts: true } } },
    });
    if (!attachment) return res.status(404).json({ error: 'DFA document not found' });
    if (!canAccessFile(req.user, attachment.file)) return res.status(403).json({ error: 'Forbidden' });
    if (attachment.docType !== 'DFA') {
      return res.status(400).json({ error: 'Only Draft for Approval (DFA) documents can be approved here' });
    }

    const dfaStatus = decision === 'approve' ? 'APPROVED' : 'RETURNED';
    await prisma.attachment.update({
      where: { id: attachment.id },
      data: {
        dfaStatus,
        dfaApprovedBy: req.user.name,
        dfaApprovedAt: new Date(),
      },
    });

    await recordFileMovement(prisma, {
      fileId,
      actor: req.user,
      action: decision === 'approve' ? 'DFA_APPROVED' : 'DFA_RETURNED',
      details: `${attachment.filename} — ${dfaStatus} by ${req.user.name}`,
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: decision === 'approve' ? ACTIONS.DFA_APPROVED : ACTIONS.DFA_RETURNED,
      details: { refNo: attachment.file.refNo, filename: attachment.filename, dfaStatus },
      ipAddress: req.ipAddress,
    });

    const updated = await prisma.subjectFile.findUnique({ where: { id: fileId }, include: fileInclude });
    await emitToFileParticipants(updated, 'note:added', { fileId, refNo: updated.refNo });
    res.json({ file: toPublicFile(updated, req.user.id) });
  } catch (err) {
    next(err);
  }
}

export async function deleteAttachment(req, res, next) {
  try {
    const { id: fileId, attachmentId } = req.params;
    const attachment = await prisma.attachment.findFirst({
      where: { id: attachmentId, fileId },
      include: {
        note: { select: { id: true, authorId: true, status: true, isLocked: true } },
        file: {
          include: {
            targetDepts: { select: { deptId: true } },
            approvalMatrix: { select: { status: true, gate: true } },
          },
        },
      },
    });

    if (!attachment) return res.status(404).json({ error: 'Attachment not found' });
    if (!canAccessFile(req.user, attachment.file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (attachment.note && (attachment.note.isLocked || attachment.note.status !== 'YELLOW')) {
      return res.status(409).json({ error: 'Attachments on confirmed notes are immutable' });
    }
    if (areAttachmentsLocked(attachment.file)) {
      return res.status(409).json({
        error: 'Cannot remove attachments after a department head or CEO has approved. If the file is returned, you can remove extras before resubmitting.',
      });
    }
    if (!canDeleteAttachment(req.user, attachment.file, attachment)) {
      return res.status(403).json({ error: 'Only the file creator or the person who attached this file can remove it' });
    }

    await prisma.attachment.delete({ where: { id: attachment.id } });
    unlinkUploadByUrl(attachment.fileUrl);

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.ATTACHMENT_REMOVED,
      details: { refNo: attachment.file.refNo, filename: attachment.filename, attachmentId: attachment.id },
      ipAddress: req.ipAddress,
    });

    await emitToFileParticipants(attachment.file, 'attachment:removed', {
      fileId,
      attachmentId: attachment.id,
      noteId: attachment.noteId,
      filename: attachment.filename,
    });

    res.json({ ok: true, attachmentId: attachment.id });
  } catch (err) {
    next(err);
  }
}
