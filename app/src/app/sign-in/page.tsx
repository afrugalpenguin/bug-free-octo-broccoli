import { redirect } from 'next/navigation';
import { signInAction } from '@/app/actions';
import { isSignedIn } from '@/server/session';

// It reads the cookie, so it has to render per request.
export const dynamic = 'force-dynamic';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSignedIn()) redirect('/');
  const { error } = await searchParams;
  return (
    <main style={{ maxWidth: 420, paddingTop: '3rem' }}>
      <h1>Food Diary</h1>
      <p className="lede">Our dinner rota, basket and Saturday cook-through.</p>
      <form action={signInAction} className="stack block">
        <label className="field">Passphrase
          <input type="password" name="passphrase" required autoComplete="current-password" autoCapitalize="none" />
        </label>
        {error && <p className="error">That&apos;s not it. Try again.</p>}
        <button className="btn">Sign in</button>
      </form>
    </main>
  );
}
