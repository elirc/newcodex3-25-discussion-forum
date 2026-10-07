# Discussion Forum Upskill Lab

This guide turns the Reddit-lite app into a training lab for threaded comments, vote deduplication, ranking, karma, and rate limiting. It is written for a junior engineer working toward mid-level ownership: every claim points at a line you can open, and every exercise has a **Check** you can run or grep.

## Contents

1. [Before You Start](#before-you-start)
2. [System Map](#system-map)
3. [The Request Lifecycle](#the-request-lifecycle)
4. [Endpoint Catalog](#endpoint-catalog)
5. [Feature Traces](#feature-traces)
6. [Concept Chapters](#concept-chapters)
7. [Senior Review Findings](#senior-review-findings)
8. [Debugging Scenarios](#debugging-scenarios)
9. [Exercise Ladder](#exercise-ladder)
10. [Compared With The .NET Twin](#compared-with-the-net-twin)
11. [Interview Prep From This Code](#interview-prep-from-this-code)
12. [Verification Notes](#verification-notes)

## Before You Start

This repo is a standalone copy of `apps/25-discussion-forum` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). It needs:

- `@learning/shared` ([packages/shared](https://github.com/elirc/newcodex3/tree/main/packages/shared)): `asyncRoute`, `errorHandler` ([http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts)), `requireAuth`, `SessionUser` ([rbac.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/rbac.ts)), `NotFoundError`, `ConflictError` ([errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts)).
- `../../../tsconfig.base.json` (extended by [server/tsconfig.json](../server/tsconfig.json) and [client/tsconfig.json](../client/tsconfig.json)) and the monorepo root `package.json`.
- PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`, [redis.ts L4](../server/src/rate-limit/redis.ts#L4)).

There are no tests and no `prisma/migrations` folder.

**Inferred commands (not run; from the newcodex3 root):**

| Goal | Command |
| --- | --- |
| Install | `npm install` |
| Run API (port 4025 unless `PORT`, [index.ts L23](../server/src/index.ts#L23)) | `npm run dev -w @learning/discussion-forum-server` |
| Run UI | `npm run dev -w @learning/discussion-forum-client` |
| Seed (destructive; deletes every table first) | `npm run seed -w @learning/discussion-forum-server` |

Every exercise below runs with `grep` or `node --test` on logic copied out of the source. `hot.ts` has no imports, so you can copy it almost verbatim.

## System Map

```text
client/src/App.tsx              static feed: 2 posts, sort tabs, inert vote buttons, no fetch

server/src/index.ts             helmet, cors, json(), header-based demo user, /health, errorHandler
  -> communities/routes.ts      GET list (public), POST create (requireAuth)
     -> communities/service.ts  create / list
  -> posts/routes.ts            feed, create post, get post, create comment, vote post, vote comment
     -> posts/service.ts        createPost (rate limit first), listPosts (sort), getPost (thread by path)
        -> rate-limit/redis.ts  fixed window INCR/EXPIRE
        -> ranking/hot.ts       voteDelta, hotScore
     -> comments/service.ts     createComment: parent check, depth, path
     -> votes/service.ts        votePost / voteComment: previous vote, delta, upsert, score, karma
```

File inventory (`wc -l`):

| File | Lines | Role |
| --- | --- | --- |
| [server/src/index.ts](../server/src/index.ts) | 25 | Wiring and demo identity |
| [server/src/communities/routes.ts](../server/src/communities/routes.ts) | 17 | Community routes |
| [server/src/communities/service.ts](../server/src/communities/service.ts) | 12 | Community persistence |
| [server/src/posts/routes.ts](../server/src/posts/routes.ts) | 39 | Post, comment, and vote routes |
| [server/src/posts/service.ts](../server/src/posts/service.ts) | 48 | Create, list, read posts |
| [server/src/comments/service.ts](../server/src/comments/service.ts) | 32 | Threaded comment creation |
| [server/src/votes/service.ts](../server/src/votes/service.ts) | 50 | Vote transactions |
| [server/src/ranking/hot.ts](../server/src/ranking/hot.ts) | 10 | Ranking math |
| [server/src/rate-limit/redis.ts](../server/src/rate-limit/redis.ts) | 11 | Post throttle |
| [server/prisma/schema.prisma](../server/prisma/schema.prisma) | 100 | Six models, one enum |
| [server/prisma/seed.ts](../server/prisma/seed.ts) | 30 | One user, one community, one post |
| [client/src/App.tsx](../client/src/App.tsx) | 48 | Feed mock |

## The Request Lifecycle

[index.ts](../server/src/index.ts): `helmet()` ([L10](../server/src/index.ts#L10)), CORS for one origin with credentials ([L11](../server/src/index.ts#L11)), `express.json()` with Express's default 100 kb limit ([L12](../server/src/index.ts#L12)), the demo-identity middleware ([L13-L16](../server/src/index.ts#L13-L16)) that sets `req.user.id` to `x-user-id` or `forum-user-1`, the two routers ([L19-L20](../server/src/index.ts#L19-L20)), and the shared `errorHandler` ([L21](../server/src/index.ts#L21)).

`requireAuth` never fires because `req.user` is always set; whoever sends `x-user-id` is that user, and that matters a lot for a voting system.

### Error to status mapping

| Error | Thrown at | Status |
| --- | --- | --- |
| Community slug not found | [posts/service.ts L11](../server/src/posts/service.ts#L11), [L28](../server/src/posts/service.ts#L28) | 404 |
| Post not found | [posts/service.ts L46](../server/src/posts/service.ts#L46), [comments/service.ts L13](../server/src/comments/service.ts#L13), [votes/service.ts L15](../server/src/votes/service.ts#L15) | 404 |
| Parent comment not on this post | [comments/service.ts L16](../server/src/comments/service.ts#L16) | 404 |
| Comment not found (vote) | [votes/service.ts L38](../server/src/votes/service.ts#L38) | 404 |
| Post rate limit | [redis.ts L10](../server/src/rate-limit/redis.ts#L10) | 409 with `retryAfterSeconds` (429 is the conventional code) |
| zod failure: bad `sort`, empty title, bad URL, bad vote value | route `.parse` calls | **500** |
| Duplicate community slug (`@unique`) | Prisma `P2002` | **500** |
| Redis unreachable | ioredis command error | **500** after ioredis gives up retrying **(verify timing)** |

## Endpoint Catalog

| Method + path | Lines | Auth | Validation | Service |
| --- | --- | --- | --- | --- |
| `GET /api/communities` | [communities/routes.ts L8-L10](../server/src/communities/routes.ts#L8-L10) | none | none | `listCommunities` |
| `POST /api/communities` | [L12-L15](../server/src/communities/routes.ts#L12-L15) | requireAuth | three plain strings (empty allowed) | `createCommunity` |
| `GET /api/posts/c/:communitySlug?sort=` | [posts/routes.ts L10-L13](../server/src/posts/routes.ts#L10-L13) | none | `hot`/`top`/`new`, default `hot` | `listPosts` |
| `POST /api/posts` | [L15-L18](../server/src/posts/routes.ts#L15-L18) | requireAuth | `communitySlug`, `title` min 1, optional `body`, optional `url` | `createPost` |
| `GET /api/posts/:postId` | [L20-L22](../server/src/posts/routes.ts#L20-L22) | none | none | `getPost` |
| `POST /api/posts/:postId/comments` | [L24-L27](../server/src/posts/routes.ts#L24-L27) | requireAuth | `body` min 1, optional `parentId` | `createComment` |
| `POST /api/posts/:postId/votes` | [L29-L32](../server/src/posts/routes.ts#L29-L32) | requireAuth | `value` is `UP` or `DOWN` | `votePost` |
| `POST /api/posts/comments/:commentId/votes` | [L34-L37](../server/src/posts/routes.ts#L34-L37) | requireAuth | `value` is `UP` or `DOWN` | `voteComment` |

Not present: edit or delete for anything, removing a vote, moderation, community membership, comment pagination, and any feed across communities.

Route matching note: `GET /c/:communitySlug` (two segments) and `GET /:postId` (one segment) cannot collide, and `POST /comments/:commentId/votes` (three segments) cannot be captured by `POST /:postId/votes` (two segments), so the declaration order in [posts/routes.ts](../server/src/posts/routes.ts) is safe as written. A post whose id is literally `c` would still be reachable at `GET /api/posts/c`.

## Feature Traces

### Trace 1: Create a post

`POST /api/posts` with `{ "communitySlug": "typescript", "title": "Strict mode tips", "url": "https://example.com" }`:

1. zod ([posts/routes.ts L16](../server/src/posts/routes.ts#L16)).
2. **Rate limit first** ([posts/service.ts L9](../server/src/posts/service.ts#L9)): `assertPostRateLimit` builds `rate:posts:{userId}:{windowNumber}` where the window number is `floor(nowSeconds / 60)` ([redis.ts L7](../server/src/rate-limit/redis.ts#L7)), `INCR`s it ([L8](../server/src/rate-limit/redis.ts#L8)), sets a 60-second TTL on the first hit ([L9](../server/src/rate-limit/redis.ts#L9)), and throws on the sixth post in a window ([L10](../server/src/rate-limit/redis.ts#L10)).
3. Community lookup by slug ([posts/service.ts L10-L11](../server/src/posts/service.ts#L10-L11)). Because the limiter ran first, a request for a missing community still consumes one of the five slots.
4. Insert ([L12-L23](../server/src/posts/service.ts#L12-L23)) with `hotScore(0, createdAt)` and `createdAt` taken from the same `Date`, so the stored score and timestamp agree.

### Trace 2: Read a feed

`GET /api/posts/c/typescript?sort=top`: [posts/routes.ts L11](../server/src/posts/routes.ts#L11) defaults to `hot`; [posts/service.ts L29](../server/src/posts/service.ts#L29) maps the sort to one `orderBy` column; [L30-L35](../server/src/posts/service.ts#L30-L35) returns at most 50 posts with the author's `id`, `name`, `karma` (email is not selected) and the community. Each sort has a matching composite index (`[communityId, createdAt]`, `[communityId, score]`, `[communityId, hotScore]`, [schema.prisma L51-L53](../server/prisma/schema.prisma#L51-L53)), so Postgres can read the first 50 rows of a community in index order. There is no secondary sort key and no cursor, so posts with equal scores can appear in any order and there is no page 2.

### Trace 3: Read a thread

`GET /api/posts/:postId` ([posts/service.ts L38-L48](../server/src/posts/service.ts#L38-L48)) loads the post, the author (`id`, `name`), and **every** comment ordered by `path` ascending, each with its author. The `[postId, path]` index ([schema.prisma L72](../server/prisma/schema.prisma#L72)) supports this read. Because a child's path starts with its parent's path, ordering by `path` returns a depth-first (pre-order) traversal: parent, then its whole subtree, then the next sibling. The client can indent by `depth` without building a tree. Siblings are ordered by their id segment, i.e. by creation order of cuids, not by score.

### Trace 4: Create a comment

`POST /api/posts/:postId/comments` with `{ "parentId": "<commentId>", "body": "Agreed" }`, all in one transaction ([comments/service.ts L11](../server/src/comments/service.ts#L11)):

1. Post must exist ([L12-L13](../server/src/comments/service.ts#L12-L13)).
2. If `parentId` is set, the parent must exist **on the same post** ([L15-L16](../server/src/comments/service.ts#L15-L16)). This prevents attaching a reply to a comment from another thread.
3. Insert with `depth = parent.depth + 1` (or 0) and a placeholder `path: "pending"` ([L18-L27](../server/src/comments/service.ts#L18-L27)). The placeholder exists because the path includes the comment's own id, which is not known until the row is created.
4. Compute `path = parent.path + "." + segment(id)` or just `segment(id)` ([L29](../server/src/comments/service.ts#L29)) and update the row ([L30](../server/src/comments/service.ts#L30)). Inside the transaction, no other session sees `"pending"`.

`pathSegment` pads ids to 24 characters with leading zeros ([L6-L8](../server/src/comments/service.ts#L6-L8)). Prisma's `cuid()` ids are 25 characters, so the padding never changes anything for ids this app generates; it would matter only for shorter ids (Concept 1).

### Trace 5: Vote on a post

`POST /api/posts/:postId/votes` with `{ "value": "UP" }`, in one transaction ([votes/service.ts L13](../server/src/votes/service.ts#L13)):

1. Load the post ([L14-L15](../server/src/votes/service.ts#L14-L15)) and this user's previous vote via the compound unique key ([L16](../server/src/votes/service.ts#L16)).
2. `delta = voteDelta(new) - previousDelta(old)` ([L17](../server/src/votes/service.ts#L17)). The full table is in Concept 2; repeating the same vote yields 0, which makes the call idempotent per user.
3. Upsert the vote row ([L19-L23](../server/src/votes/service.ts#L19-L23)).
4. Write `score: post.score + delta` and a fresh `hotScore` ([L25-L29](../server/src/votes/service.ts#L25-L29)). This is an **absolute** write based on the value read in step 1 (Finding 1).
5. `karma += delta` for the post's author ([L30](../server/src/votes/service.ts#L30)), atomically via `increment`.

### Trace 6: Vote on a comment

[votes/service.ts L35-L50](../server/src/votes/service.ts#L35-L50) is the same flow with one important difference: the score update uses `score: { increment: delta }` ([L48](../server/src/votes/service.ts#L48)), which the database applies atomically. Comments have no hot score, and their score is not used for ordering anywhere.

### Trace 7: The client mock

[App.tsx](../client/src/App.tsx) renders two hard-coded posts ([L6-L9](../client/src/App.tsx#L6-L9)), three hard-coded community buttons, sort tabs that only change local state ([L27](../client/src/App.tsx#L27)), and Up/Down buttons with no handlers ([L34-L36](../client/src/App.tsx#L34-L36)). The title input is not wired to any submit.

## Concept Chapters

### 1. Materialized paths

Three common ways to store a comment tree:

| Model | Read a whole thread | Insert | Move a subtree |
| --- | --- | --- | --- |
| Adjacency list (`parentId` only) | Recursive CTE or N queries | One row | One update |
| Materialized path (`path` string) | One `ORDER BY path` query | Need parent's path | Rewrite every descendant's path |
| Closure table (ancestor, descendant, depth) | One join | One row per ancestor | Delete and reinsert many rows |

This schema keeps **both** `parentId` ([schema.prisma L62-L64](../server/prisma/schema.prisma#L62-L64)) and `path` ([L65](../server/prisma/schema.prisma#L65)), a common hybrid: `parentId` for integrity and simple child lookups, `path` for ordered reads.

For `ORDER BY path` to produce a correct pre-order traversal, two rules must hold: every segment has the **same length**, and the separator sorts **before** every segment character. Here segments are 25-character cuids and `.` (0x2E) sorts before digits and lowercase letters, so both hold. Exercise 7 shows what happens with unequal segment lengths: `c10` sorts before `c9`, and a reply to `c10` lands between them. That is the problem `padStart` is meant to solve; it would need a pad length of at least the longest id to do so.

Subtree queries come for free: all descendants of comment X are `path LIKE 'X.path.%'`, which a B-tree index can serve as a prefix range when the column uses the `C` collation or a `text_pattern_ops` index (PostgreSQL detail; not set up in this schema).

Postgres also offers the `ltree` extension for exactly this pattern. Prisma has no native `ltree` type, which is one reason apps like this use a plain string.

### 2. Vote deltas and idempotency

`voteDelta` ([hot.ts L1-L3](../server/src/ranking/hot.ts#L1-L3)) and `previousDelta` ([votes/service.ts L7-L10](../server/src/votes/service.ts#L7-L10)) give this table, verified with `node --test`:

| Previous | New | Delta |
| --- | --- | --- |
| none | UP | +1 |
| none | DOWN | -1 |
| UP | UP | 0 |
| UP | DOWN | -2 |
| DOWN | UP | +2 |
| DOWN | DOWN | 0 |

Two design points: storing the vote row per user is what makes the delta computable at all (a counter alone cannot tell a repeat from a new vote), and the unique constraints ([schema.prisma L86](../server/prisma/schema.prisma#L86), [L99](../server/prisma/schema.prisma#L99)) make "one vote per user per target" a database invariant rather than an application convention. There is no "remove vote" value, so users can switch sides but never return to neutral.

### 3. Hot ranking

[hot.ts L5-L10](../server/src/ranking/hot.ts#L5-L10):

```ts
const order = Math.log10(Math.max(Math.abs(score), 1));
const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
const seconds = createdAt.getTime() / 1000 - 1_134_028_800;
return Number((sign * order + seconds / 45_000).toFixed(7));
```

- `log10` means the first 10 votes count as much as the next 90: scores of 1, 10, 100 add 0, 1, 2.
- `seconds / 45_000` means every 12.5 hours of recency is worth one order of magnitude of score. Verified: a post with score 10 ties a post with score 1 created 12.5 hours later.
- The epoch 1,134,028,800 is 2005-12-08T08:00:00Z. Only differences matter for ordering; the epoch just keeps numbers small.
- Scores of -1, 0, and 1 all produce `order = 0`, so they rank identically.
- The seed post (score 12, created 2026-07-01T12:00:00Z) gets 14420.5991812.

The key property: **the score depends on the post's creation time, not on the current time.** Old posts never need recomputing to "decay"; newer posts simply start higher. That is why storing `hotScore` and indexing it ([schema.prisma L53](../server/prisma/schema.prisma#L53)) works, and why it only needs updating when the score changes ([votes/service.ts L28](../server/src/votes/service.ts#L28)).

### 4. Fixed-window rate limiting

[redis.ts L6-L11](../server/src/rate-limit/redis.ts#L6-L11) is the textbook fixed window. Its properties:

- **Shared across API instances**, because the counter lives in Redis. An in-memory limiter (like the .NET twin's) is per process.
- **Boundary bursts:** five posts at second 59 of one window and five at second 0 of the next are ten posts in about one second, all allowed. Sliding windows (a sorted set of timestamps) or token buckets smooth this.
- **INCR then EXPIRE are two commands.** If the process dies between them, the key has no TTL. Because the window number is in the key, that key is never incremented again, so the cost is a leaked key, not a stuck user. `SET key 0 EX 60 NX` followed by `INCR`, or a small Lua script, makes it atomic.
- **Failure mode:** if Redis is down, the `INCR` rejects and post creation fails (fail closed). Whether that is right is a product decision worth stating explicitly.

### 5. Read-modify-write vs atomic increments

`votePost` reads `post.score` ([votes/service.ts L14](../server/src/votes/service.ts#L14)), adds a delta in JavaScript, and writes the result back ([L25-L28](../server/src/votes/service.ts#L25-L28)). `voteComment` sends `increment` to the database ([L48](../server/src/votes/service.ts#L48)). Under PostgreSQL's default READ COMMITTED isolation, two concurrent post votes from different users can both read 12, both write 13, and one vote is lost; the comment version produces 14. Prisma's interactive `$transaction` does not change the isolation level unless you pass `isolationLevel`. The increment form also has a cost here: `hotScore` is computed from the score, so the post path needs either a `SELECT ... FOR UPDATE` before the read, or a raw SQL update that computes `hotScore` from the new score in the same statement.

## Senior Review Findings

**1. Concurrent post votes lose updates.** [votes/service.ts L25-L28](../server/src/votes/service.ts#L25-L28) writes an absolute score computed from a read at [L14](../server/src/votes/service.ts#L14); `voteComment` correctly uses `increment` ([L48](../server/src/votes/service.ts#L48)). Simulated with `node --test`: two interleaved absolute writes from 12 end at 13, two increments end at 14. *Fix:* lock the post row first or update `score` and `hotScore` in one SQL statement. Karma uses `increment` and stays correct, so karma and post scores can drift apart.

**2. Same-user concurrent first votes double count or fail.** Two requests from one user can both see "no previous vote" ([L16](../server/src/votes/service.ts#L16)) and both compute `+1`. Depending on whether Prisma issues a native `INSERT ... ON CONFLICT` for this upsert or a select-then-insert, the second either succeeds and adds a second `+1` or fails on the unique constraint with a 500 **(verify which path Prisma takes)**. *Fix:* compute the delta from the result of an atomic upsert (e.g. `INSERT ... ON CONFLICT ... RETURNING` the old value via a CTE) or lock the vote row.

**3. Identity is a header, so votes are unlimited.** [index.ts L13-L16](../server/src/index.ts#L13-L16). The unique constraint stops one *user id* from voting twice, but any caller can send a fresh `x-user-id` per request. Scaffold behaviour, but in a voting system it nullifies the main invariant. *Fix:* real authentication; votes only from verified accounts.

**4. Self-votes earn karma.** Neither vote function compares `actor.id` with the author ([L12-L33](../server/src/votes/service.ts#L12-L33), [L35-L50](../server/src/votes/service.ts#L35-L50)). *Fix:* skip karma (or reject) when voter and author match.

**5. Validation failures are 500s.** zod `.parse` calls ([posts/routes.ts L11](../server/src/posts/routes.ts#L11), [L16](../server/src/posts/routes.ts#L16), [L25](../server/src/posts/routes.ts#L25), [L30](../server/src/posts/routes.ts#L30), [L35](../server/src/posts/routes.ts#L35), [communities/routes.ts L13](../server/src/communities/routes.ts#L13)) throw `ZodError`, which the shared handler maps to 500. `?sort=best` is a 500. *Fix:* map `ZodError` to 400.

**6. Anyone can create communities, and slugs are unvalidated.** [communities/routes.ts L13](../server/src/communities/routes.ts#L13) accepts any strings, including `""` and slugs with spaces or slashes; [communities/service.ts L6-L8](../server/src/communities/service.ts#L6-L8) ignores the actor entirely (no creator or moderator recorded). A duplicate slug is a 500. *Fix:* slug regex, a creator/moderator relation, 409 on duplicates.

**7. `url` accepts `javascript:` links.** [posts/routes.ts L16](../server/src/posts/routes.ts#L16) uses `z.string().url()`. zod's check is based on WHATWG URL parsing, and `new URL("javascript:alert(1)")` parses with protocol `javascript:` (verified in Node). If a client renders `post.url` as an `href`, that is stored XSS. *Fix:* `.refine(u => ["http:", "https:"].includes(new URL(u).protocol))`.

**8. The rate limit counts failed posts and returns 409.** The limiter runs before the community lookup ([posts/service.ts L9-L11](../server/src/posts/service.ts#L9-L11)) and throws `ConflictError` ([redis.ts L10](../server/src/rate-limit/redis.ts#L10)). Clients that honour `429 Too Many Requests` and `Retry-After` will not recognize it. *Fix:* validate first, then limit; a dedicated 429 error class and header.

**9. Fixed-window bursts and non-atomic TTL.** Concept 4. Up to 10 posts within about one second across a window boundary; a leaked TTL-less key if the process dies between `INCR` and `EXPIRE`. Verified the window arithmetic (`59,999 ms` is window 0, `60,000 ms` window 1) with `node --test`.

**10. Threads load every comment.** [posts/service.ts L43](../server/src/posts/service.ts#L43) has no `take`. A viral thread returns everything in one response. *Fix:* paginate top-level comments, load replies to a depth limit, "load more" by path prefix.

**11. Unbounded nesting depth.** [comments/service.ts L24](../server/src/comments/service.ts#L24) increments `depth` without a cap, and each level adds 26 characters to `path`. *Fix:* a maximum depth (Reddit-style "continue this thread").

**12. Feeds have no tie-breaker and no pagination.** [posts/service.ts L29-L34](../server/src/posts/service.ts#L29-L34) orders by one column and takes 50. *Fix:* add `id` as a secondary key and a cursor of `(sortColumn, id)`; the shared package already has `encodeCursor` / `decodeCursor` in [pagination.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/pagination.ts).

**13. `padStart(24)` is a no-op.** [comments/service.ts L7](../server/src/comments/service.ts#L7) pads to 24 but cuids are 25 characters (verified: a 25-character id comes back unchanged). Ordering works today only because every id has the same length. *Fix:* either remove the padding and document the invariant, or switch to a fixed-width sortable segment.

**14. The UI is not wired.** No `fetch` in [App.tsx](../client/src/App.tsx); the comment count, score, and communities are hard-coded. *Fix:* wire `GET /api/posts/c/:slug?sort=` to the tabs and the vote buttons to the two vote endpoints.

## Debugging Scenarios

**"Two people upvoted at the same moment and the score only went up by one, but the author's karma went up by two."** That asymmetry is the signature of Finding 1: karma uses `increment`, post score uses an absolute write. Reproduce by sending two votes from two `x-user-id`s concurrently.

**"Replies show up under the wrong parent in the thread view."** Check the `path` values, not `parentId`. If ids of different lengths ever entered the table (imported data, a different id generator), lexical order no longer equals tree order (Exercise 7).

**"A post with a huge score sits below a newer post with a tiny score."** Expected: 12.5 hours of age equals a factor of 10 in score. Compute both `hotScore`s with the port from Exercise 4 before suspecting a bug.

**"Users are getting 409 Post rate limit exceeded on their first post."** Look for repeated failed attempts (bad community slug) in the same minute: each consumes a slot (Finding 8). Inspect `rate:posts:{userId}:{window}` in Redis.

**"Comment creation returns 404 Parent comment for a comment I can see."** The parent must be on the same post ([comments/service.ts L15](../server/src/comments/service.ts#L15)). The client may be sending a `parentId` from another thread, or the wrong `postId` in the URL.

**"Every request to create a post hangs, then 500s."** Redis is unreachable; ioredis retries commands before failing **(verify the retry settings)**. Check `REDIS_URL`.

## Exercise Ladder

### Level 1: Read and locate

**Exercise 1: Public routes.** Goal: list routes without `requireAuth`.
**Check:** `grep -rn "router\.\(get\|post\)" server/src | grep -v requireAuth` prints 3 lines: `communities/routes.ts:8`, `posts/routes.ts:10`, `posts/routes.ts:20`.

**Exercise 2: Absolute vs increment.** Goal: find every score or karma write.
**Check:** `grep -rn "increment" server/src` prints 3 lines (`votes/service.ts` 30, 47, 48), and `grep -n "score: nextScore" server/src/votes/service.ts` prints line 28, the one absolute write.

**Exercise 3: Unused relations.** Goal: confirm nothing reads `Comment.children` or `Comment.parent`.
**Check:** `grep -rn "children\|parent:" server/src` prints nothing; the thread read relies on `path` alone.

### Level 2: Run the pure logic

Create `forum.test.mjs` and paste [hot.ts](../server/src/ranking/hot.ts) with the type annotations removed:

```js
import test from "node:test";
import assert from "node:assert/strict";

function voteDelta(value) { return value === "UP" ? 1 : -1; }
function hotScore(score, createdAt) {
  const order = Math.log10(Math.max(Math.abs(score), 1));
  const sign = score > 0 ? 1 : score < 0 ? -1 : 0;
  const seconds = createdAt.getTime() / 1000 - 1_134_028_800;
  return Number((sign * order + seconds / 45_000).toFixed(7));
}
const previousDelta = (p) => (p ? voteDelta(p) : 0);   // votes/service.ts L7-L10
```

**Exercise 4: The seed's hot score.** Goal: compute what [seed.ts L24](../server/prisma/seed.ts#L24) stores.
**Check:** `hotScore(12, new Date("2026-07-01T12:00:00Z")) === 14420.5991812`.

**Exercise 5: The delta table.** Goal: encode the six rows from Concept 2.
**Check:** a loop over `[[null,"UP",1],[null,"DOWN",-1],["UP","UP",0],["UP","DOWN",-2],["DOWN","UP",2],["DOWN","DOWN",0]]` asserting `voteDelta(next) - previousDelta(prev) === d` passes.

**Exercise 6: The 12.5-hour rule.** Goal: prove the trade-off numerically.
**Check:** with `t = new Date("2026-07-01T00:00:00Z")` and `later = new Date(t.getTime() + 45_000_000)`, both `hotScore(10, t) - hotScore(1, t)` and `hotScore(1, later) - hotScore(1, t)` round to `1` at six decimals. Also `hotScore(-1, t) === hotScore(1, t)`.

**Exercise 7: Path ordering.** Goal: see why equal-length segments matter.
**Check:** `["c10", "c9", "c10.c11"].sort()` gives `["c10", "c10.c11", "c9"]` (c9 should come first). With `seg = (id) => id.padStart(24, "0")`, sorting `[seg("cb"), seg("ca") + "." + seg("cz"), seg("ca"), seg("ca") + "." + seg("cc")]` gives the parent `ca`, then its children `cc` and `cz`, then `cb`. Finally `seg("c" + "x".repeat(24)).length === 25` (the padding is a no-op for cuid-length ids).

### Level 3: Reproduce and fix findings

**Exercise 8: Lost update.** Goal: simulate Finding 1.
**Check:** `let row = { score: 12 }; const a = row.score, b = row.score; row.score = a + 1; row.score = b + 1;` leaves `13`; the increment version leaves `14`. Write both as assertions.

**Exercise 9: A safer URL rule.** Goal: reject non-HTTP links.
**Check:** your `isSafeUrl(u)` returns `true` for `https://example.com` and `false` for `javascript:alert(1)` and for `not a url` (catch the `TypeError` from `new URL`).

**Exercise 10: Sliding window.** Goal: replace the fixed window with a sliding log in plain JS: `allow(log, nowMs, max = 5, windowMs = 60_000)` keeps timestamps newer than `nowMs - windowMs`.
**Check:** five calls at `59_000` to `59_004` return `true`, a sixth at `60_000` returns `false` (the fixed window would allow it: verify with `Math.floor(60_000 / 1000 / 60) === 1`), and a call at `119_005` returns `true`.

**Exercise 11: Unvote.** Goal: extend the delta logic with a `NONE` value.
**Check:** your `delta(prev, next)` returns `-1` for `UP -> NONE`, `+1` for `DOWN -> NONE`, `0` for `NONE -> NONE`, and keeps the six original rows.

### Level 4: Design on paper (no source edits)

**Exercise 12: Fix `votePost` atomically.** Goal: write the SQL or Prisma calls.
**Check:** your version either takes a row lock (`SELECT ... FOR UPDATE` via `$queryRaw`) before reading `score`, or updates `score` and `hotScore` in one statement from the stored value. It must keep karma and score changes in the same transaction.

**Exercise 13: Comment pagination.** Goal: design "load top 20 root comments, then replies on demand."
**Check:** your design uses `depth = 0` plus a cursor for roots, and `path LIKE parentPath || '.%'` with a depth limit for replies, and says which index serves each query.

**Exercise 14: Moderation.** Goal: add community moderators.
**Check:** your schema adds a membership or moderator table keyed by `(communityId, userId)`, `createCommunity` makes the creator a moderator, and you name which endpoints need a moderator check (remove post, remove comment, ban user).

## Compared With The .NET Twin

The twin ([elirc/newcodex3-25-discussion-forum-net](https://github.com/elirc/newcodex3-25-discussion-forum-net)) is one `Program.cs` with in-memory data. Read from source; not run.

| Concern | This TypeScript app | .NET twin |
| --- | --- | --- |
| Identity | `x-user-id` header with default user | `AuthorId` / `UserId` fields in request bodies |
| Communities | Created via API, looked up by slug | Two hard-coded, looked up by id |
| Comment path | Parent path + 25-character cuid | Parent path + 4-digit sibling counter (`0001`) |
| Parent check | Must exist on the same post | `First(...)` by id only: throws if missing, any post accepted |
| Votes | Per-target tables, unique constraints, `UP`/`DOWN` | One dictionary keyed by `user:kind:target`, value clamped to -1..1 (0 = unvote) |
| Score | Stored column, updated per vote | Recomputed by scanning all votes on every read |
| Hot epoch | 2005-12-08T08:00Z, rounded to 7 decimals | 2020-01-01, not rounded |
| Karma | Stored counter, `increment` per vote | Computed on read from votes on authored content |
| Rate limit | Redis fixed window, 5 posts / 60 s, 409 | In-memory sliding log, 3 posts / 10 min and 12 comments / 10 min, 429 |
| Feed | `take: 50`, index-backed | All posts in community, sorted in memory |

The .NET twin's "compute on read" design cannot lose updates (there are no stored counters), at the cost of scanning every vote for every score; this app stores counters for fast reads and has to get concurrency right to keep them true.

## Interview Prep From This Code

- **"Adjacency list or materialized path?"** Use Concept 1's table and point out this schema keeps both. Then mention the equal-length rule and Finding 13.
- **"How do you keep vote counts correct under concurrency and retries?"** Unique constraint for one vote per user, delta from the previous vote for idempotent repeats, atomic increments for counters. Then show Finding 1 as the bug you would catch in review.
- **"Explain the hot formula."** `log10` for diminishing returns, `/ 45000` for 12.5 hours per order of magnitude, and creation time instead of now, which is why the stored score never needs a decay job.
- **"Fixed window vs sliding window vs token bucket."** Concept 4 and Exercise 10.
- **"What's wrong with `z.string().url()` for user links?"** Finding 7.

## Verification Notes

Refined on 2026-10-06 against the code at this commit; line references were read from source. Findings 1, 7, 9, 13 and Exercises 4 to 8 were reproduced by running ported `voteDelta`, `previousDelta`, `hotScore`, the path segment function, the rate-limit key arithmetic, and `new URL("javascript:...")` with `node --test` on Node 22: 9 tests, all passing. The Level 1 greps were run. Nothing was installed; Postgres, Redis, Prisma, and the client were not run, so status codes are derived from the shared `errorHandler`, and items marked **(verify)** describe expected library behaviour rather than observed output.
