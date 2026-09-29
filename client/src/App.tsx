import { useState } from "react";

type Sort = "hot" | "top" | "new";
type Post = { id: string; title: string; score: number; comments: number; community: string };

const posts: Post[] = [
  { id: "p1", title: "What finally made TypeScript click for you?", score: 12, comments: 4, community: "typescript" },
  { id: "p2", title: "Show HN: a tiny Prisma schema visualizer", score: 7, comments: 2, community: "webdev" }
];

export default function App() {
  const [sort, setSort] = useState<Sort>("hot");
  const [draft, setDraft] = useState("");

  return (
    <main className="forum-shell">
      <aside>
        <h1>Forum</h1>
        <button className="active">c/typescript</button>
        <button>c/webdev</button>
        <button>c/startups</button>
      </aside>

      <section className="feed">
        <header>
          <div className="tabs">
            {(["hot", "top", "new"] as Sort[]).map((value) => <button className={sort === value ? "active" : ""} key={value} onClick={() => setSort(value)}>{value}</button>)}
          </div>
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Post title" />
        </header>
        {posts.map((post) => (
          <article className="post" key={post.id}>
            <div className="score">
              <button>Up</button>
              <strong>{post.score}</strong>
              <button>Down</button>
            </div>
            <div>
              <span>c/{post.community}</span>
              <h2>{post.title}</h2>
              <small>{post.comments} comments</small>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
