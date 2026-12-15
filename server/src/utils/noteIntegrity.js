import { createHash } from 'crypto';

export function hashNoteContent({ content, authorId, confirmedAt }) {
  return createHash('sha256')
    .update(JSON.stringify({ content, authorId, confirmedAt: confirmedAt.toISOString() }))
    .digest('hex');
}