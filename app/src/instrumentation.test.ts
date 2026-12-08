import { beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from './instrumentation';

beforeEach(() => {
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  vi.stubEnv('APP_PASSPHRASE', 'one two three four');
  vi.stubEnv('SESSION_SECRET', 's'.repeat(32));
});

describe('register', () => {
  it('passes with good sign-in settings', async () => {
    await expect(register()).resolves.toBeUndefined();
  });

  it('fails, so every request fails, with a weak passphrase or a short secret', async () => {
    vi.stubEnv('APP_PASSPHRASE', 'two words');
    await expect(register()).rejects.toThrow('APP_PASSPHRASE');
    vi.stubEnv('APP_PASSPHRASE', 'one two three four');
    vi.stubEnv('SESSION_SECRET', 'short');
    await expect(register()).rejects.toThrow('SESSION_SECRET');
  });

  it('leaves the edge runtime alone', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.stubEnv('SESSION_SECRET', '');
    await expect(register()).resolves.toBeUndefined();
  });
});
