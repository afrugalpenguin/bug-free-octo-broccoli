// Next runs register() once as each server starts, before it takes any
// requests. I check the sign-in settings here so a missing or weak
// APP_PASSPHRASE or SESSION_SECRET stops the server at boot, rather than
// turning up later as a 500 on the first request with a cookie. The build
// doesn't call this, so it still needs no secrets.
//
// I only check on the Node runtime, which is where the proxy and the pages
// run, and I import passphrase.ts there so node:crypto never reaches an edge
// bundle.

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { authConfig } = await import('./server/passphrase');
  authConfig();
}
