import { PrismaClient } from "@prisma/client";
import { NotFoundError, type SessionUser } from "@learning/shared";
import { hotScore } from "../ranking/hot.js";
import { assertPostRateLimit } from "../rate-limit/redis.js";

const prisma = new PrismaClient();

export async function createPost(actor: SessionUser, input: { communitySlug: string; title: string; body?: string; url?: string }) {
  await assertPostRateLimit(actor);
  const community = await prisma.community.findUnique({ where: { slug: input.communitySlug } });
  if (!community) throw new NotFoundError("Community");
  const createdAt = new Date();
  return prisma.post.create({
    data: {
      communityId: community.id,
      authorId: actor.id,
      title: input.title,
      body: input.body,
      url: input.url,
      hotScore: hotScore(0, createdAt),
      createdAt
    }
  });
}

export async function listPosts(communitySlug: string, sort: "hot" | "top" | "new") {
  const community = await prisma.community.findUnique({ where: { slug: communitySlug } });
  if (!community) throw new NotFoundError("Community");
  const orderBy = sort === "new" ? { createdAt: "desc" as const } : sort === "top" ? { score: "desc" as const } : { hotScore: "desc" as const };
  return prisma.post.findMany({
    where: { communityId: community.id },
    orderBy,
    include: { author: { select: { id: true, name: true, karma: true } }, community: true },
    take: 50
  });
}

export async function getPost(postId: string) {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: {
      author: { select: { id: true, name: true } },
      comments: { orderBy: { path: "asc" }, include: { author: { select: { id: true, name: true } } } }
    }
  });
  if (!post) throw new NotFoundError("Post");
  return post;
}
