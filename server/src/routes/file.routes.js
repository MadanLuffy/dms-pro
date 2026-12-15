import { Router } from 'express';
import {
  listFiles,
  getFile,
  createFile,
  updateFile,
  deleteFile,
  forwardFile,
  pullBackFile,
  parkFile,
} from '../controllers/file.controller.js';
import { addNote, addNoteReply, getNoteThread, addNoteAttachments, deleteNote, updateDraftNote, confirmDraftNote } from '../controllers/note.controller.js';
import { deleteAttachment, uploadFileAttachments, decideDfa } from '../controllers/attachment.controller.js';
import { decideApproval } from '../controllers/approval.controller.js';
import { upload } from '../middleware/upload.js';
import { requireAuth } from '../middleware/auth.js';
import { uploadRateLimit } from '../middleware/rateLimit.js';

const router = Router();

router.use(requireAuth);

router.get('/', listFiles);
router.get('/:id', getFile);
router.post('/', uploadRateLimit, upload.array('attachments', 10), createFile);
router.patch('/:id', updateFile);
router.post('/:id/forward', forwardFile);
router.post('/:id/pull-back', pullBackFile);
router.post('/:id/park', parkFile);
router.post('/:id/attachments', uploadRateLimit, upload.array('attachments', 10), uploadFileAttachments);
router.patch('/:id/attachments/:attachmentId/dfa', decideDfa);
router.delete('/:id/attachments/:attachmentId', deleteAttachment);
router.delete('/:id', deleteFile);

router.post('/:id/notes', uploadRateLimit, upload.array('attachments', 5), addNote);
router.patch('/:id/notes/:noteId', uploadRateLimit, upload.array('attachments', 5), updateDraftNote);
router.post('/:id/notes/:noteId/confirm', confirmDraftNote);
router.post('/:id/notes/:noteId/attachments', uploadRateLimit, upload.array('attachments', 5), addNoteAttachments);
router.post('/:id/notes/:noteId/replies', uploadRateLimit, upload.array('attachments', 5), addNoteReply);
router.delete('/:id/notes/:noteId', deleteNote);
router.get('/:id/notes/:noteId', getNoteThread);

router.post('/:id/approvals', decideApproval);

export default router;