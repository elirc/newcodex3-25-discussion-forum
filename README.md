# 25. Discussion Forum

A Reddit-lite learning scaffold: communities, posts, threaded comments, up/down votes on posts and comments, hot/top/new feeds, user karma, and a Redis-backed post rate limit.

## What is actually in the code

- **Communities and posts** with a 50-post feed sorted by `hotScore`, `score`, or `createdAt`, each backed by a composite index: [posts/service.ts](server/src/posts/service.ts), [schema.prisma](server/prisma/schema.prisma).
- **Materialized-path comments**: each comment stores `path` (ancestor ids joined by `.`) and `depth`, and a post's thread is read in one query ordered by `path`: [comments/service.ts](server/src/comments/service.ts).
- **One vote per user per target** enforced by `@@unique([postId, userId])` and `@@unique([commentId, userId])`, with a delta calculation that handles switching from up to down: [votes/service.ts](server/src/votes/service.ts).
- **Hot ranking** with the classic Reddit-style formula (log of score plus age divided by 45,000 seconds), stored on the post and recomputed on each post vote: [ranking/hot.ts](server/src/ranking/hot.ts).
- **Karma** as a counter on `User`, incremented by each vote's delta.
- **Fixed-window rate limit** of 5 posts per user per 60 seconds using Redis `INCR` and `EXPIRE`: [rate-limit/redis.ts](server/src/rate-limit/redis.ts).
- **Feed UI mock** with sort tabs and vote buttons that do nothing yet: [client/src/App.tsx](client/src/App.tsx).

## Before you run anything

This repo is a standalone copy of `apps/25-discussion-forum` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). Every server file imports `@learning/shared`, and both `tsconfig.json` files extend `../../../tsconfig.base.json`; those only resolve inside the monorepo. The server also needs PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`, default `redis://localhost:6379`). There are no tests and no migrations.

## Where to go next

[docs/upskill.md](docs/upskill.md) traces every endpoint with line references, teaches materialized paths, vote deltas, hot ranking, and rate limiting from this code, lists 14 verified review findings (including a lost-update bug in post voting that comment voting does not have), and gives an exercise ladder whose Checks run with `grep` or `node --test`. The .NET twin is [elirc/newcodex3-25-discussion-forum-net](https://github.com/elirc/newcodex3-25-discussion-forum-net).
