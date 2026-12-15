import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { uploadRateLimit } from '../middleware/rateLimit.js';
import { listReceipts, createReceipt, forwardReceipt, putUpReceipt } from '../controllers/receipt.controller.js';

const router = Router();
router.use(requireAuth);

router.get('/', listReceipts);
router.post('/', uploadRateLimit, upload.single('attachment'), createReceipt);
router.patch('/:id/forward', forwardReceipt);
router.post('/:id/put-up', putUpReceipt);

export default router;
