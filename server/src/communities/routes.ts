import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createCommunity, listCommunities } from "./service.js";

const router = Router();

router.get("/", asyncRoute(async (_req, res) => {
  res.json({ communities: await listCommunities() });
}));

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ slug: z.string(), name: z.string(), description: z.string() }).parse(req.body);
  res.status(201).json({ community: await createCommunity(req.user!, input) });
}));

export default router;
