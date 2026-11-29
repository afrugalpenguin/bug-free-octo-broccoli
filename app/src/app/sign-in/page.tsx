import { redirect } from 'next/navigation';
import { signInWithEmailAction, signInWithGoogleAction } from '@/app/actions';
import { googleEnabled } from '@/server/auth';
import { currentMember } from '@/server/session';

// Everything here is per person and per request.
export const dynamic = 'force-dynamic';

export default async function SignIn({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (await currentMember()) redirect('/');
  const q = await searchParams;
  return (
    <main style={{ maxWidth: 420, paddingTop: '3rem' }}>
      <h1>Food Diary</h1>
      <p className="lede">Our dinner rota, basket and Saturday cook-through. Sign in to see it.</p>
      {q.sent ? (
        <div className="callout good">If that email is one of ours, a sign-in link is on its way. It works once and lasts 10 minutes.</div>
      ) : (
        <div className="stack">
          {googleEnabled && (
            <form action={signInWithGoogleAction}>
              <button className="btn" style={{ width: '100%' }}>Sign in with Google</button>
            </form>
          )}
          <form action={signInWithEmailAction} className="stack block">
            <label className="field">Email me a sign-in link
              <input type="email" name="email" required autoComplete="email" inputMode="email" />
            </label>
            {q.error === 'email' && <p className="error">That does not look like an email address.</p>}
            <button className={googleEnabled ? 'btn secondary' : 'btn'}>Send the link</button>
          </form>
        </div>
      )}
    </main>
  );
}
