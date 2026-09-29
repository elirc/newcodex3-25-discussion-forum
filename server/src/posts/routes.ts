import { Router } from "express";
import { z } from "zod";
import { asyncRoute, requireAuth, type AuthedRequest } from "@learning/shared";
import { createComment } from "../comments/service.js";
import { getPost, createPost, listPosts } from "./service.js";
import { voteComment, votePost } from "../votes/service.js";

const router = Router();

router.get("/c/:communitySlug", asyncRoute(async (req, res) => {
  const sort = z.enum(["hot", "top", "new"]).default("hot").parse(req.query.sort);
  res.json({ posts: await listPosts(req.params.communitySlug, sort) });
}));

router.post("/", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ communitySlug: z.string(), title: z.string().min(1), body: z.string().optional(), url: z.string().url().optional() }).parse(req.body);
  res.status(201).json({ post: await createPost(req.user!, input) });
}));

router.get("/:postId", asyncRoute(async (req, res) => {
  res.json({ post: await getPost(req.params.postId) });
}));

router.post("/:postId/comments", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const input = z.object({ parentId: z.string().optional(), body: z.string().min(1) }).parse(req.body);
  res.status(201).json({ comment: await createComment(req.user!, { postId: req.params.postId, ...input }) });
}));

router.post("/:postId/votes", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const value = z.enum(["UP", "DOWN"]).parse(req.body.value);
  res.json({ post: await votePost(req.user!, req.params.postId, value) });
}));

router.post("/comments/:commentId/votes", requireAuth, asyncRoute(async (req: AuthedRequest, res) => {
  const value = z.enum(["UP", "DOWN"]).parse(req.body.value);
  res.json({ comment: await voteComment(req.user!, req.params.commentId, value) });
}));

export default router;
