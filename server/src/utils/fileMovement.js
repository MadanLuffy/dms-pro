export async function recordFileMovement(db, {
  fileId,
  actor,
  fromUser = null,
  toUser = null,
  action,
  details = null,
}) {
  return db.fileMovement.create({
    data: {
      fileId,
      actorId: actor.id,
      actorName: actor.name,
      fromUserId: fromUser?.id || null,
      fromUserName: fromUser?.name || null,
      toUserId: toUser?.id || null,
      toUserName: toUser?.name || null,
      action,
      details: details || null,
    },
  });
}