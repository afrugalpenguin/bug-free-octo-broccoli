// Next runs register() once as each server starts, before it takes any
// requests. I check the sign-in settings here so a missing or weak
// APP_PASSPHRASE or SESSION_SECRET makes every request fail from the start,
// rather than only the first one with a cookie. The server doesn't exit
// (next start stays up and serves 500s), but nothing works until I fix the
// settings. The build doesn't call this, so it still needs no secrets.
//
// I only check on the Node runtime, which is where the proxy and the pages
// run, and I import passphrase.ts there so node:crypto never reaches an edge
// bundle.

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { authConfig } = await import('./server/passphrase');
  authConfig();
}
