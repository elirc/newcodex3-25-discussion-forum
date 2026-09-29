import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import communityRoutes from "./communities/routes.js";
import postRoutes from "./posts/routes.js";

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(express.json());
app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "forum-user-1", email: req.header("x-user-email") ?? "forum@example.com", roles: ["member"] };
  next();
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "discussion-forum" }));
app.use("/api/communities", communityRoutes);
app.use("/api/posts", postRoutes);
app.use(errorHandler);

app.listen(process.env.PORT ?? 4025, () => {
  console.log("Discussion forum API listening");
});
