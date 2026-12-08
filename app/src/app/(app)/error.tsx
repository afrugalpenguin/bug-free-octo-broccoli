'use client';

// Next hides server error messages in production, and the only thing a page
// load depends on now is GitHub, so I say that. I use retry rather than
// reset because retry fetches the page again, which is the point.
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section className="block">
      <h1>Couldn&apos;t load the plan</h1>
      <p>The plan is kept on GitHub, and the app couldn&apos;t read it just now. Try again in a minute.</p>
      <p className="small muted">If it keeps happening, the GitHub token on Vercel may have expired (see the README).</p>
      <button className="btn" onClick={retry}>Try again</button>
    </section>
  );
}
