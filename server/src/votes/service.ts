import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";
import { hotScore, voteDelta } from "../ranking/hot.js";

const prisma = new PrismaClient();

function previousDelta(previous?: "UP" | "DOWN" | null) {
  if (!previous) return 0;
  return voteDelta(previous);
}

export async function votePost(actor: SessionUser, postId: string, value: "UP" | "DOWN") {
  return prisma.$transaction(async (tx) => {
    const post = await tx.post.findUnique({ where: { id: postId } });
    if (!post) throw new NotFoundError("Post");
    const previous = await tx.postVote.findUnique({ where: { postId_userId: { postId, userId: actor.id } } });
    const delta = voteDelta(value) - previousDelta(previous?.value);

    await tx.postVote.upsert({
      where: { postId_userId: { postId, userId: actor.id } },
      create: { postId, userId: actor.id, value },
      update: { value }
    });

    const nextScore = post.score + delta;
    const updated = await tx.post.update({
      where: { id: postId },
      data: { score: nextScore, hotScore: hotScore(nextScore, post.createdAt) }
    });
    await tx.user.update({ where: { id: post.authorId }, data: { karma: { increment: delta } } });
    return updated;
  });
}

export async function voteComment(actor: SessionUser, commentId: string, value: "UP" | "DOWN") {
  return prisma.$transaction(async (tx) => {
    const comment = await tx.comment.findUnique({ where: { id: commentId } });
    if (!comment) throw new NotFoundError("Comment");
    const previous = await tx.commentVote.findUnique({ where: { commentId_userId: { commentId, userId: actor.id } } });
    const delta = voteDelta(value) - previousDelta(previous?.value);

    await tx.commentVote.upsert({
      where: { commentId_userId: { commentId, userId: actor.id } },
      create: { commentId, userId: actor.id, value },
      update: { value }
    });
    await tx.user.update({ where: { id: comment.authorId }, data: { karma: { increment: delta } } });
    return tx.comment.update({ where: { id: commentId }, data: { score: { increment: delta } } });
  });
}
