import { PrismaClient } from "@prisma/client";
import { hotScore } from "../src/ranking/hot.js";

const prisma = new PrismaClient();

async function main() {
  await prisma.commentVote.deleteMany();
  await prisma.postVote.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.post.deleteMany();
  await prisma.community.deleteMany();
  await prisma.user.deleteMany();

  const user = await prisma.user.create({ data: { id: "forum-user-1", email: "forum@example.com", name: "Forum User" } });
  const community = await prisma.community.create({ data: { slug: "typescript", name: "TypeScript", description: "Types, tooling, and production patterns." } });
  const createdAt = new Date("2026-07-01T12:00:00Z");
  await prisma.post.create({
    data: {
      communityId: community.id,
      authorId: user.id,
      title: "What finally made TypeScript click for you?",
      body: "For me it was discriminated unions in real domain models.",
      score: 12,
      hotScore: hotScore(12, createdAt),
      createdAt
    }
  });
}

main().finally(async () => prisma.$disconnect());
