# Discussion Forum Upskill Lab

This guide turns the Reddit-lite app into a training lab for nested comments, materialized paths, vote deduplication, ranking algorithms, Redis rate limiting, karma, and interview-ready forum-system design.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/discussion-forum-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/discussion-forum-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/discussion-forum-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - communities, posts, comments, votes.
2. [hot.ts](../server/src/ranking/hot.ts) - ranking math.
3. [redis.ts](../server/src/rate-limit/redis.ts) - Redis post rate limit.
4. [posts/service.ts](../server/src/posts/service.ts) - post creation and sorting.
5. [comments/service.ts](../server/src/comments/service.ts) - materialized-path comments.
6. [votes/service.ts](../server/src/votes/service.ts) - vote upsert and karma.
7. [App.tsx](../client/src/App.tsx) - feed UI.

Fast win: add a comment count badge in the post card. Teach-back: explain why vote uniqueness belongs in the database schema.

## System Map

```text
React feed
  -> post/comment/vote routes
    -> rate limiter + ranking utility
      -> Prisma transactions
        -> unique vote constraints + materialized comment paths
```

| Layer | Owns | Anchors |
| --- | --- | --- |
| UI | Feed sort tabs and vote intent | [App.tsx](../client/src/App.tsx) |
| Rate limit | Post throttling in Redis | [redis.ts](../server/src/rate-limit/redis.ts) |
| Ranking | Hot score calculation | [hot.ts](../server/src/ranking/hot.ts) |
| Services | Community/post/comment/vote rules | [posts/service.ts](../server/src/posts/service.ts), [comments/service.ts](../server/src/comments/service.ts), [votes/service.ts](../server/src/votes/service.ts) |
| Persistence | Thread paths, score, karma, unique votes | [schema.prisma](../server/prisma/schema.prisma) |

## Key Flows

### Flow: Create Post With Rate Limit

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Limit | Redis | [redis.ts](../server/src/rate-limit/redis.ts) | Increments per-user window key | Redis outage policy |
| Community | Service | [posts/service.ts](../server/src/posts/service.ts) | Verifies target community | Bad slug |
| Ranking | Utility | [hot.ts](../server/src/ranking/hot.ts) | Initializes hot score | Ranking constants encode product taste |
| Persist | DB | [schema.prisma](../server/prisma/schema.prisma) | Creates post | Spam if limit bypassed |

### Flow: Nested Comment

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Parent check | Service | [comments/service.ts](../server/src/comments/service.ts) | Parent must belong to same post | Cross-post nesting |
| Create | Transaction | [comments/service.ts](../server/src/comments/service.ts) | Creates pending path then updates materialized path | Two-step write |
| Read | Post service | [posts/service.ts](../server/src/posts/service.ts) | Orders comments by path | Deep paths grow |

### Flow: Vote And Karma

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Previous vote | Service | [votes/service.ts](../server/src/votes/service.ts) | Loads existing vote | Unique constraint dedupes |
| Delta | Utility | [hot.ts](../server/src/ranking/hot.ts) | Converts up/down to score delta | Switching vote should be +/-2 |
| Upsert | DB | [votes/service.ts](../server/src/votes/service.ts) | Creates or updates vote | Race under concurrent votes |
| Score/karma | DB | [votes/service.ts](../server/src/votes/service.ts) | Updates target score and author karma | Self-vote policy absent |

## Stack Mastery

**Threading models:** This app uses materialized paths in [comments/service.ts](../server/src/comments/service.ts). Junior answer: "comments have parent ids." Mid-level: "path enables sorted tree reads." Senior: "paths grow, moves are expensive, and adjacency lists/closure tables are alternatives."

**Vote deduplication:** [schema.prisma](../server/prisma/schema.prisma) unique constraints on post/user and comment/user prevent duplicate votes at the persistence layer.

**Ranking algorithms:** [hot.ts](../server/src/ranking/hot.ts) balances score and age. Senior answer includes abuse resistance and recalculation strategy.

**Redis rate limiting:** [redis.ts](../server/src/rate-limit/redis.ts) uses a fixed window. Senior answer contrasts sliding window/token bucket.

## Pattern Cards

### Pattern: Materialized Path Threading

**Problem:** Efficiently render nested comments in order.
**Real example:** [comments/service.ts](../server/src/comments/service.ts).
**Failure modes:** path growth, difficult moves, temporary path value if transaction fails before update.

### Pattern: Vote Upsert With Delta

**Problem:** One user gets one vote per target.
**Real example:** [votes/service.ts](../server/src/votes/service.ts).
**Failure modes:** incorrect delta when changing vote, missing unique constraint.

### Pattern: Hot Ranking

**Problem:** Mix popularity and freshness.
**Real example:** [hot.ts](../server/src/ranking/hot.ts).
**Failure modes:** manipulation, stale hot scores.

## Code Reading Gym

Annotation drills:

1. Annotate [comments/service.ts](../server/src/comments/service.ts): parent check, depth, path.
2. Annotate [votes/service.ts](../server/src/votes/service.ts): previous vote and delta.
3. Annotate [hot.ts](../server/src/ranking/hot.ts): score/time tradeoff.
4. Annotate [redis.ts](../server/src/rate-limit/redis.ts): fixed-window behavior.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
await prisma.post.update({ where: { id }, data: { score: score + 1 } });
```

Better shape: upsert a user vote and compute delta through [votes/service.ts](../server/src/votes/service.ts).

## Quality Engineering

Testing recipes:

- Vote same post twice does not double count.
- Switching downvote to upvote changes score by +2.
- Comment parent must belong to same post.
- Hot sorting orders by hotScore.
- Rate limiter rejects after max posts.

Debug scenarios:

1. Karma wrong: inspect vote delta and author update.
2. Comments render out of order: inspect materialized path.
3. User can spam posts: inspect Redis rate limit.
4. Hot feed stale: inspect hotScore recalculation.

Security checklist:

- Rate limit public write paths.
- Deduplicate votes at DB level.
- Sanitize post/comment body if rendering rich content.
- Add community moderation before production.
- Decide self-vote and brigading policies.

## Contribution Practice

Good first tickets:

1. Add self-vote prevention.
2. Add top/new/hot UI sort wiring.
3. Add comment tree renderer indentation.
4. Add vote unit tests for delta math.
5. Add rate limit headers.

Mid-level tickets:

1. Add cursor pagination for posts.
2. Add comment collapse state and nested rendering.
3. Add moderator removal status.
4. Add ranking recalculation job.

Senior projects:

1. Design anti-abuse and moderation queues.
2. Design large-thread pagination.
3. Design ranking experimentation framework.

## Interview Prep From This App

System design: Design Reddit-lite. Junior: posts/comments/votes. Mid-level: nested comments, vote constraints, sorting. Senior: abuse, ranking, rate limiting, pagination, moderation, consistency.

Code review: Block a PR that increments score without writing a vote row.

Behavioral: "Tell me about data integrity." Use vote uniqueness and delta updates.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Concurrent votes can race score | [votes/service.ts](../server/src/votes/service.ts) | Score drift | Medium | Recompute from votes or row locks |
| Materialized path uses id padding | [comments/service.ts](../server/src/comments/service.ts) | Ordering assumptions | Medium | Use sortable sequence IDs |
| Fixed-window rate limit bursts | [redis.ts](../server/src/rate-limit/redis.ts) | Spam at boundary | High | Sliding window/token bucket |

## Verification Notes

Created on 2026-07-04. Commands were limited to filesystem writes/reads; Redis, builds, DB, and tests were not run.
