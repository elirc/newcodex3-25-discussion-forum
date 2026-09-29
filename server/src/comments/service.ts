import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";

const prisma = new PrismaClient();

function pathSegment(id: string) {
  return id.padStart(24, "0");
}

export async function createComment(actor: SessionUser, input: { postId: string; parentId?: string; body: string }) {
  return prisma.$transaction(async (tx) => {
    const post = await tx.post.findUnique({ where: { id: input.postId } });
    if (!post) throw new NotFoundError("Post");

    const parent = input.parentId ? await tx.comment.findFirst({ where: { id: input.parentId, postId: input.postId } }) : null;
    if (input.parentId && !parent) throw new NotFoundError("Parent comment");

    const comment = await tx.comment.create({
      data: {
        postId: input.postId,
        authorId: actor.id,
        parentId: input.parentId,
        body: input.body,
        depth: parent ? parent.depth + 1 : 0,
        path: "pending"
      }
    });

    const path = parent ? `${parent.path}.${pathSegment(comment.id)}` : pathSegment(comment.id);
    return tx.comment.update({ where: { id: comment.id }, data: { path } });
  });
}
