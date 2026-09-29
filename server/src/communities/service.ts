import { PrismaClient } from "@prisma/client";
import type { SessionUser } from "@learning/shared";

const prisma = new PrismaClient();

export async function createCommunity(_actor: SessionUser, input: { slug: string; name: string; description: string }) {
  return prisma.community.create({ data: input });
}

export async function listCommunities() {
  return prisma.community.findMany({ orderBy: { name: "asc" } });
}
