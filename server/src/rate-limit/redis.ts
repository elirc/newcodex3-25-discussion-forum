import Redis from "ioredis";
import { ConflictError, type SessionUser } from "@learning/shared";

const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");

export async function assertPostRateLimit(user: SessionUser, windowSeconds = 60, maxPosts = 5) {
  const key = `rate:posts:${user.id}:${Math.floor(Date.now() / 1000 / windowSeconds)}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, windowSeconds);
  if (count > maxPosts) throw new ConflictError("Post rate limit exceeded", { retryAfterSeconds: windowSeconds });
}
