'use client';

// Next hides server error messages in production. Nearly everything a page
// loads now comes from GitHub, so I say that. This sits at the root rather
// than in (app) because the (app) layout loads the plan, and an error.tsx
// doesn't catch its own segment's layout. Being at the root it covers
// sign-in too, so I keep the wording general. I use retry rather than reset
// because retry fetches the page again, which is the point.
export default function Error({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section className="block">
      <h1>Couldn&apos;t load this page</h1>
      <p>GitHub may be down or busy. Try again in a minute.</p>
      <p className="small muted">If it keeps happening, the GitHub token on Vercel may have expired (see the README), or the app&apos;s settings on Vercel are wrong.</p>
      <button className="btn" onClick={() => retry()}>Try again</button>
    </section>
  );
}
