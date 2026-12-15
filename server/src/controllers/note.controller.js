import { prisma } from '../lib/prisma.js';
import { createAuditLog } from '../utils/audit.js';
import { emitToFileParticipants } from '../utils/fileAudience.js';
import { emitToUser } from '../sockets/index.js';
import { ACTIONS } from '../constants.js';
import { canAccessFile, fileAccessSelect } from '../utils/fileView.js';
import { parseIdList, ensureConfirmationDepts } from '../utils/confirmDepts.js';
import { areAttachmentsLocked, canDeleteAttachment } from '../utils/attachmentPolicy.js';
import fs from 'fs';
import path from 'path';
import { UPLOAD_DIR } from '../middleware/upload.js';
import { recordFileMovement } from '../utils/fileMovement.js';
import { hashNoteContent } from '../utils/noteIntegrity.js';
import { httpError } from '../utils/httpError.js';

const noteInclude = {
  author: true,
  attachments: true,
};

function currentHolderId(file) {
  return file.holderId || file.assignedOfficerId || file.creatorId;
}

function publicNote(note) {
  return {
    id: note.id,
    version: note.version,
    content: note.content,
    sentTo: note.sentTo,
    status: note.status,
    isLocked: note.isLocked,
    contentHash: note.contentHash,
    confirmedAt: note.confirmedAt,
    recipientId: note.recipientId,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    author: { id: note.author?.id, name: note.author?.name, role: note.author?.role },
  };
}

export async function addNote(req, res, next) {
  try {
    const { content = '', action = 'confirm' } = req.body || {};
    if (!['draft', 'confirm'].includes(action)) {
      return res.status(400).json({ error: 'action must be "draft" or "confirm"' });
    }
    let sentTo = req.body?.sentTo || '';
    let recipientId = req.body?.recipientId || '';
    const fileId = req.params.id;
    const confirmDeptIds = action === 'confirm' ? parseIdList(req.body?.confirmDeptIds) : [];
    const file = await prisma.subjectFile.findUnique({
      where: { id: fileId },
      include: {
        assignedOfficer: { select: { id: true, name: true } },
        targetDepts: { select: { deptId: true } },
        approvalMatrix: { select: { status: true, gate: true } },
      },
    });
    if (!file) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (currentHolderId(file) !== req.user.id) {
      return res.status(403).json({ error: 'Only the current file holder can create a note' });
    }
    if (action === 'draft' && !String(content).trim() && !(req.files?.length > 0)) {
      return res.status(400).json({ error: 'Draft note content or an attachment is required' });
    }

    if (!recipientId && req.user.role === 'STAFF' && req.user.deptId) {
      const deptHead = await prisma.user.findFirst({
        where: { role: 'DEPT_HEAD', deptId: req.user.deptId },
      });
      recipientId = deptHead?.id || '';
      if (deptHead && !sentTo) sentTo = `${deptHead.name} (DEPT HEAD)`;
    }

    let recipient = null;
    if (recipientId) {
      recipient = await prisma.user.findUnique({ where: { id: recipientId } });
      if (!recipient || recipient.role === 'SUPERADMIN') {
        return res.status(400).json({ error: 'Invalid file recipient' });
      }
    }

    const confirm = action === 'confirm'
      ? await ensureConfirmationDepts(prisma, { fileId, deptIds: confirmDeptIds, currentStatus: file.status })
      : { departments: [], addedDeptIds: [] };
    if (confirm.departments?.length) {
      const names = confirm.departments.map((d) => d.name).join(', ');
      sentTo = sentTo ? `${sentTo} · Confirm: ${names}` : `Confirm: ${names}`;
    }

    const lastNote = await prisma.note.findFirst({
      where: { fileId },
      orderBy: { order: 'desc' },
    });
    const order = (lastNote?.order || 0) + 1;
    const version = (lastNote?.version || 0) + 1;
    const confirmedAt = action === 'confirm' ? new Date() : null;

    const note = await prisma.note.create({
      data: {
        fileId,
        authorId: req.user.id,
        content,
        sentTo,
        version,
        order,
        status: action === 'draft' ? 'YELLOW' : 'GREEN',
        isLocked: action !== 'draft',
        contentHash: confirmedAt ? hashNoteContent({ content, authorId: req.user.id, confirmedAt }) : null,
        confirmedAt,
        recipientId: recipient?.id || null,
        confirmDeptIds: JSON.stringify(confirmDeptIds),
      },
      include: noteInclude,
    });

    if (req.files && req.files.length > 0) {
      await prisma.attachment.createMany({
        data: req.files.map((f) => ({
          fileId,
          noteId: note.id,
          filename: f.originalname,
          fileUrl: `/uploads/${f.filename}`,
          mimeType: f.mimetype,
          sizeBytes: f.size,
        })),
      });
    }

    if (action === 'draft') {
      await createAuditLog({
        userId: req.user.id,
        userName: req.user.name,
        action: 'NOTE_DRAFT_SAVED',
        details: { refNo: file.refNo, noteId: note.id },
        ipAddress: req.ipAddress,
      });
      emitToUser(req.user.id, 'note:draft_saved', { fileId, noteId: note.id });
      return res.status(201).json({ note: publicNote(note) });
    }

    if (recipient && recipient.id !== currentHolderId(file)) {
      await prisma.subjectFile.update({
        where: { id: fileId },
        data: { assignedOfficerId: recipient.id, holderId: recipient.id },
      });
      await recordFileMovement(prisma, {
        fileId,
        actor: req.user,
        fromUser: req.user,
        toUser: recipient,
        action: 'FORWARDED',
        details: `Forwarded with note: ${note.content.slice(0, 180)}`,
      });
      emitToUser(recipient.id, 'file:forwarded', {
        fileId: file.id,
        refNo: file.refNo,
        subject: file.subject,
      });
    }

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.NOTE_ADDED,
      details: { refNo: file.refNo, version: note.version, confirmDepts: confirmDeptIds },
      ipAddress: req.ipAddress,
    });

    const audienceFile = { ...file, targetDepts: [...(file.targetDepts || []), ...confirmDeptIds.map((deptId) => ({ deptId }))] };
    await emitToFileParticipants(audienceFile, 'note:added', {
      fileId: file.id,
      refNo: file.refNo,
      noteId: note.id,
      version: note.version,
      author: req.user.name,
    });

    for (const deptId of confirm.addedDeptIds || []) {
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

    res.status(201).json({ note: publicNote(note) });
  } catch (err) {
    next(err);
  }
}

export async function updateDraftNote(req, res, next) {
  try {
    const { id: fileId, noteId } = req.params;
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        attachments: true,
        file: { include: { targetDepts: true, approvalMatrix: true } },
      },
    });
    if (!note || note.fileId !== fileId) return res.status(404).json({ error: 'Note not found' });
    if (!canAccessFile(req.user, note.file)) return res.status(403).json({ error: 'Forbidden' });
    if (note.authorId !== req.user.id) return res.status(403).json({ error: 'Only the draft author can edit it' });
    if (note.status !== 'YELLOW' || note.isLocked) return res.status(409).json({ error: 'Confirmed notes are immutable' });

    const recipientId = req.body?.recipientId === undefined ? note.recipientId : (req.body.recipientId || null);
    if (recipientId) {
      const recipient = await prisma.user.findUnique({ where: { id: recipientId } });
      if (!recipient || recipient.role === 'SUPERADMIN') return res.status(400).json({ error: 'Invalid file recipient' });
    }
    const confirmDeptIds = req.body?.confirmDeptIds === undefined
      ? parseIdList(note.confirmDeptIds)
      : parseIdList(req.body.confirmDeptIds);
    const updated = await prisma.note.update({
      where: { id: note.id },
      data: {
        content: req.body?.content === undefined ? note.content : String(req.body.content),
        sentTo: req.body?.sentTo === undefined ? note.sentTo : String(req.body.sentTo || ''),
        recipientId,
        confirmDeptIds: JSON.stringify(confirmDeptIds),
      },
      include: noteInclude,
    });
    if (req.files?.length) {
      await prisma.attachment.createMany({
        data: req.files.map((file) => ({
          fileId,
          noteId: note.id,
          filename: file.originalname,
          fileUrl: `/uploads/${file.filename}`,
          mimeType: file.mimetype,
          sizeBytes: file.size,
        })),
      });
    }
    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: 'NOTE_DRAFT_UPDATED',
      details: { refNo: note.file.refNo, noteId: note.id },
      ipAddress: req.ipAddress,
    });
    emitToUser(req.user.id, 'note:draft_saved', { fileId, noteId: note.id });
    res.json({ note: publicNote(updated) });
  } catch (err) {
    next(err);
  }
}

export async function confirmDraftNote(req, res, next) {
  try {
    const { id: fileId, noteId } = req.params;
    const result = await prisma.$transaction(async (tx) => {
      const note = await tx.note.findUnique({
        where: { id: noteId },
        include: {
          author: true,
          file: { include: { assignedOfficer: true, targetDepts: true, approvalMatrix: true } },
        },
      });
      if (!note || note.fileId !== fileId) throw httpError(404, 'Note not found');
      if (!canAccessFile(req.user, note.file)) throw httpError(403, 'Forbidden');
      if (note.authorId !== req.user.id) throw httpError(403, 'Only the draft author can confirm it');
      if (note.status !== 'YELLOW' || note.isLocked) throw httpError(409, 'This note is already confirmed');
      if (currentHolderId(note.file) !== req.user.id) throw httpError(403, 'Only the current file holder can confirm a note');

      const confirmDeptIds = parseIdList(note.confirmDeptIds);
      const confirmation = await ensureConfirmationDepts(tx, {
        fileId,
        deptIds: confirmDeptIds,
        currentStatus: note.file.status,
      });
      const recipient = note.recipientId
        ? await tx.user.findUnique({ where: { id: note.recipientId } })
        : null;
      if (note.recipientId && (!recipient || recipient.role === 'SUPERADMIN')) {
        throw httpError(400, 'Invalid file recipient');
      }

      const sentTo = confirmation.departments?.length
        ? `${note.sentTo ? `${note.sentTo} · ` : ''}Confirm: ${confirmation.departments.map((dept) => dept.name).join(', ')}`
        : note.sentTo;
      const confirmedAt = new Date();
      const update = await tx.note.updateMany({
        where: { id: note.id, status: 'YELLOW', isLocked: false },
        data: {
          status: 'GREEN',
          isLocked: true,
          sentTo,
          contentHash: hashNoteContent({ content: note.content, authorId: note.authorId, confirmedAt }),
          confirmedAt,
        },
      });
      if (update.count !== 1) throw httpError(409, 'This note was confirmed by another request');

      let updatedFile = note.file;
      if (recipient && recipient.id !== currentHolderId(note.file)) {
        updatedFile = await tx.subjectFile.update({
          where: { id: fileId },
          data: { assignedOfficerId: recipient.id, holderId: recipient.id },
          include: { targetDepts: true },
        });
        await recordFileMovement(tx, {
          fileId,
          actor: req.user,
          fromUser: req.user,
          toUser: recipient,
          action: 'FORWARDED',
          details: `Forwarded with confirmed note: ${note.content.slice(0, 180)}`,
        });
      }

      const confirmedNote = await tx.note.findUnique({ where: { id: note.id }, include: noteInclude });
      return { note: confirmedNote, file: updatedFile, recipient };
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: 'NOTE_CONFIRMED',
      details: { refNo: result.file.refNo, noteId },
      ipAddress: req.ipAddress,
    });
    if (result.recipient && result.recipient.id !== req.user.id) {
      emitToUser(result.recipient.id, 'file:forwarded', {
        fileId,
        refNo: result.file.refNo,
        subject: result.file.subject,
      });
    }
    await emitToFileParticipants(result.file, 'note:added', {
      fileId,
      refNo: result.file.refNo,
      noteId,
      author: req.user.name,
    });
    res.json({ note: publicNote(result.note) });
  } catch (err) {
    next(err);
  }
}

export async function addNoteReply(req, res, next) {
  try {
    const { content = '', sentTo = '' } = req.body || {};
    const { id: fileId, noteId } = req.params;
    const parentNote = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        file: { select: fileAccessSelect },
      },
    });
    if (!parentNote || parentNote.fileId !== fileId) {
      return res.status(404).json({ error: 'Note not found' });
    }
    if (parentNote.status === 'YELLOW') {
      return res.status(409).json({ error: 'Draft notes cannot receive replies before confirmation' });
    }
    if (!canAccessFile(req.user, parentNote.file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    let finalSentTo = sentTo;
    if (!finalSentTo && req.user.role === 'STAFF' && req.user.deptId) {
      const deptHead = await prisma.user.findFirst({
        where: { role: 'DEPT_HEAD', deptId: req.user.deptId },
      });
      if (deptHead) {
        finalSentTo = `${deptHead.name} (DEPT HEAD)`;
      }
    }

    const confirmedAt = new Date();
    const reply = await prisma.note.create({
      data: {
        fileId,
        parentId: noteId,
        authorId: req.user.id,
        content,
        sentTo: finalSentTo,
        version: parentNote.version,
        order: parentNote.order,
        status: 'GREEN',
        isLocked: true,
        contentHash: hashNoteContent({ content, authorId: req.user.id, confirmedAt }),
        confirmedAt,
      },
      include: noteInclude,
    });

    if (req.files && req.files.length > 0) {
      await prisma.attachment.createMany({
        data: req.files.map((f) => ({
          fileId,
          noteId: reply.id,
          filename: f.originalname,
          fileUrl: `/uploads/${f.filename}`,
          mimeType: f.mimetype,
          sizeBytes: f.size,
        })),
      });
    }

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.NOTE_ADDED,
      details: { refNo: parentNote.file.refNo, version: reply.version, replyTo: noteId },
      ipAddress: req.ipAddress,
    });

    const replyPayload = {
      fileId,
      refNo: parentNote.file.refNo,
      noteId,
      replyId: reply.id,
      author: req.user.name,
    };
    await emitToFileParticipants(parentNote.file, 'note:reply', replyPayload);

    res.status(201).json({ note: { id: reply.id, version: reply.version, content: reply.content, sentTo: reply.sentTo, createdAt: reply.createdAt, author: { id: req.user.id, name: req.user.name, role: req.user.role } } });
  } catch (err) {
    next(err);
  }
}

export async function getNoteThread(req, res, next) {
  try {
    const { id: fileId, noteId } = req.params;
    const file = await prisma.subjectFile.findUnique({
      where: { id: fileId },
      select: {
        ...fileAccessSelect,
        status: true,
        creator: { select: { id: true, name: true } },
        approvalMatrix: { select: { status: true, gate: true } },
        attachments: {
          where: { noteId: null },
          select: { id: true, noteId: true, filename: true, fileUrl: true, mimeType: true, sizeBytes: true },
          orderBy: { uploadedAt: 'asc' },
        },
      },
    });
    if (!file) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (['DEPT_HEAD', 'CEO'].includes(req.user.role)) {
      await prisma.note.updateMany({
        where: {
          fileId,
          status: 'GREEN',
          seenByHead: false,
          authorId: { not: req.user.id },
        },
        data: {
          seenByHead: true,
          seenAt: new Date(),
        },
      });
    }

    const notes = await prisma.note.findMany({
      where: { fileId, OR: [{ status: 'GREEN' }, { authorId: req.user.id }] },
      include: noteInclude,
      orderBy: { createdAt: 'asc' },
    });
    const root = notes.find((n) => n.id === noteId);
    if (!root) return res.status(404).json({ error: 'Note not found' });

    const inSubtree = new Set([root.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const n of notes) {
        if (n.parentId && inSubtree.has(n.parentId) && !inSubtree.has(n.id)) {
          inSubtree.add(n.id);
          changed = true;
        }
      }
    }

    const mapNote = (n) => ({
      id: n.id,
      parentId: n.parentId,
      version: n.version,
      content: n.content,
      sentTo: n.sentTo,
      status: n.status,
      isLocked: n.isLocked,
      contentHash: n.contentHash,
      confirmedAt: n.confirmedAt,
      createdAt: n.createdAt,
      seenByHead: Boolean(n.seenByHead),
      seenAt: n.seenAt || null,
      author: { id: n.author?.id, name: n.author?.name, role: n.author?.role },
      attachments: (n.attachments || []).map((a) => ({
        id: a.id,
        noteId: n.id,
        filename: a.filename,
        fileUrl: a.fileUrl,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
      })),
    });

    const thread = notes
      .filter((n) => inSubtree.has(n.id))
      .map(mapNote)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

    res.json({ file, note: thread.find((t) => t.id === noteId), thread });
  } catch (err) {
    next(err);
  }
}

export async function addNoteAttachments(req, res, next) {
  try {
    const { id: fileId, noteId } = req.params;
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        file: {
          include: {
            targetDepts: { select: { deptId: true } },
            approvalMatrix: { select: { status: true, gate: true } },
          },
        },
      },
    });
    if (!note || note.fileId !== fileId) {
      return res.status(404).json({ error: 'Note not found' });
    }
    if (!canAccessFile(req.user, note.file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    if (note.isLocked || note.status !== 'YELLOW') {
      return res.status(409).json({ error: 'Cannot add attachments to a confirmed note' });
    }
    if (areAttachmentsLocked(note.file)) {
      return res.status(409).json({
        error: 'Cannot add attachments after a department head or CEO has approved.',
      });
    }
    if (!canDeleteAttachment(req.user, note.file, { note: { authorId: note.authorId } })) {
      return res.status(403).json({ error: 'Only the file creator or the note author can attach files here' });
    }
    if (!req.files?.length) {
      return res.status(400).json({ error: 'Select at least one file to attach' });
    }

    await prisma.attachment.createMany({
      data: req.files.map((f) => ({
        fileId,
        noteId: note.id,
        filename: f.originalname,
        fileUrl: `/uploads/${f.filename}`,
        mimeType: f.mimetype,
        sizeBytes: f.size,
      })),
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.ATTACHMENT_ADDED,
      details: { refNo: note.file.refNo, noteId: note.id, count: req.files.length },
      ipAddress: req.ipAddress,
    });

    await emitToFileParticipants(note.file, 'note:added', {
      fileId,
      refNo: note.file.refNo,
      noteId: note.id,
      author: req.user.name,
    });

    res.status(201).json({ ok: true, noteId: note.id, added: req.files.length });
  } catch (err) {
    next(err);
  }
}

export async function deleteNote(req, res, next) {
  try {
    const { id: fileId, noteId } = req.params;
    const file = await prisma.subjectFile.findUnique({
      where: { id: fileId },
      include: {
        creator: true,
        assignedOfficer: true,
        targetDepts: true,
      },
    });
    if (!file) return res.status(404).json({ error: 'File not found' });
    if (!canAccessFile(req.user, file)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: { attachments: true, replies: true },
    });
    if (!note || note.fileId !== fileId) {
      return res.status(404).json({ error: 'Note not found' });
    }

    const isAuthor = note.authorId === req.user.id;
    if (!isAuthor) {
      return res.status(403).json({ error: 'You can only delete your own notes' });
    }

    if (note.status !== 'YELLOW' || note.isLocked) {
      return res.status(409).json({ error: 'Confirmed notes are immutable and cannot be deleted' });
    }

    if (note.seenByHead) {
      return res.status(400).json({ error: 'Cannot delete note: it has already been viewed by the Department Head' });
    }

    if (note.replies && note.replies.length > 0) {
      return res.status(400).json({ error: 'Cannot delete note: it already has replies' });
    }

    // Delete associated attachments
    if (note.attachments && note.attachments.length > 0) {
      for (const att of note.attachments) {
        const filename = path.basename(att.fileUrl || '');
        if (filename) {
          const diskPath = path.resolve(UPLOAD_DIR, filename);
          try {
            if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
          } catch {
            // best effort: attachment record removed regardless
          }
        }
      }
      await prisma.attachment.deleteMany({
        where: { noteId: note.id },
      });
    }

    // Delete the note
    await prisma.note.delete({
      where: { id: note.id },
    });

    await createAuditLog({
      userId: req.user.id,
      userName: req.user.name,
      action: ACTIONS.NOTE_DELETED,
      details: { refNo: file.refNo, noteId: note.id, order: note.order },
      ipAddress: req.ipAddress,
    });

    await emitToFileParticipants(file, 'note:deleted', {
      fileId,
      refNo: file.refNo,
      noteId: note.id,
    });

    res.json({ ok: true, message: 'Note deleted successfully', noteId: note.id });
  } catch (err) {
    next(err);
  }
}