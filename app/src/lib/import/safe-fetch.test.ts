import { describe, expect, it } from 'vitest';
import { fetchRecipePage, isPrivateAddress, SafeFetchError, USER_AGENT, type LookupFn } from './safe-fetch';

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1', '127.255.255.254', '10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '100.64.0.1', '100.127.255.255', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '192.0.2.1', '198.18.0.1',
    '::1', '::', 'fc00::1', 'fd12:3456::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.1.2.3', '64:ff9b::a9fe:a9fe', '2002:c0a8:0101::1',
    '2001:db8::1', '[::1]',
    'not-an-ip', '', '1.2.3', '999.1.1.1', '1:2:3',
  ])('refuses %s', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each([
    '8.8.8.8', '1.1.1.1', '172.15.255.255', '172.32.0.1', '100.63.255.255', '100.128.0.1',
    '169.253.1.1', '192.169.0.1', '2606:4700:4700::1111', '2a00:1450:4009:80b::200e',
    '::ffff:8.8.8.8', '64:ff9b::808:808',
  ])('allows %s', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });
});

const publicDns: LookupFn = async () => [{ address: '93.184.216.34', family: 4 }];

const html = (body = '<html>ok</html>', headers: Record<string, string> = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });

const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof SafeFetchError ? e.code : `other: ${String(e)}`;
  }
}

describe('fetchRecipePage', () => {
  it('fetches a public page with a generic agent and manual redirects', async () => {
    let seen: RequestInit | undefined;
    const page = await fetchRecipePage('https://recipes.example/chilli', {
      lookup: publicDns,
      fetchImpl: async (_u, init) => { seen = init; return html('<h1>Chilli</h1>'); },
    });
    expect(page).toMatchObject({ url: 'https://recipes.example/chilli', html: '<h1>Chilli</h1>', truncated: false });
    expect(seen?.redirect).toBe('manual');
    expect((seen?.headers as Record<string, string>)['user-agent']).toBe(USER_AGENT);
  });

  it('refuses bad schemes, logins, ports and local names before fetching', async () => {
    const fetchImpl = async () => { throw new Error('should not fetch'); };
    const opts = { lookup: publicDns, fetchImpl };
    expect(await code(fetchRecipePage('file:///etc/passwd', opts))).toBe('bad_url');
    expect(await code(fetchRecipePage('ftp://example.com/', opts))).toBe('bad_url');
    expect(await code(fetchRecipePage('not a url', opts))).toBe('bad_url');
    expect(await code(fetchRecipePage('http://user:pw@example.com/', opts))).toBe('bad_url');
    expect(await code(fetchRecipePage('http://example.com:8080/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://localhost/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://foo.localhost/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://127.0.0.1/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://2130706433/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://[::1]/', opts))).toBe('blocked_host');
    expect(await code(fetchRecipePage('http://169.254.169.254/latest/meta-data', opts))).toBe('blocked_host');
  });

  it('refuses a host if any of its addresses is private', async () => {
    const lookup: LookupFn = async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }];
    expect(await code(fetchRecipePage('https://sneaky.example/', { lookup, fetchImpl: async () => html() }))).toBe('blocked_host');
    const none: LookupFn = async () => [];
    expect(await code(fetchRecipePage('https://empty.example/', { lookup: none, fetchImpl: async () => html() }))).toBe('blocked_host');
    const fail: LookupFn = async () => { throw new Error('ENOTFOUND'); };
    expect(await code(fetchRecipePage('https://gone.example/', { lookup: fail, fetchImpl: async () => html() }))).toBe('dns_failed');
  });

  it('re-checks every redirect', async () => {
    const lookup: LookupFn = async (h) => [{ address: h === 'internal.example' ? '192.168.0.10' : '93.184.216.34', family: 4 }];
    const fetchImpl = async (u: string | URL | Request) =>
      String(u).includes('start') ? redirect('https://internal.example/admin') : html();
    expect(await code(fetchRecipePage('https://public.example/start', { lookup, fetchImpl }))).toBe('blocked_host');
    const toIp = async () => redirect('http://127.0.0.1/');
    expect(await code(fetchRecipePage('https://public.example/', { lookup, fetchImpl: toIp }))).toBe('blocked_host');
  });

  it('follows up to three redirects, resolving relative ones', async () => {
    const urls: string[] = [];
    const fetchImpl = async (u: string | URL | Request) => {
      urls.push(String(u));
      return urls.length <= 3 ? redirect(`/hop${urls.length}`) : html();
    };
    const page = await fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl });
    expect(page.url).toBe('https://a.example/hop3');
    expect(urls).toHaveLength(4);
    const forever = async () => redirect('/again');
    expect(await code(fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: forever }))).toBe('too_many_redirects');
  });

  it('needs an HTML content type and a 2xx', async () => {
    const json = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    expect(await code(fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: json }))).toBe('not_html');
    const bare = async () => new Response('x', { status: 200, headers: { 'content-type': '' } });
    expect(await code(fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: bare }))).toBe('not_html');
    const notFound = async () => new Response('no', { status: 404, headers: { 'content-type': 'text/html' } });
    expect(await code(fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: notFound }))).toBe('http_error');
    const xhtml = async () => new Response('<x/>', { status: 200, headers: { 'content-type': 'application/xhtml+xml' } });
    expect((await fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: xhtml })).html).toBe('<x/>');
  });

  it('caps the body', async () => {
    const big = async () => html('a'.repeat(5000));
    const page = await fetchRecipePage('https://a.example/', { lookup: publicDns, fetchImpl: big, maxBytes: 1000 });
    expect(page.html).toHaveLength(1000);
    expect(page.truncated).toBe(true);
  });

  it('times out', async () => {
    const hang = (_u: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
    expect(await code(fetchRecipePage('https://slow.example/', { lookup: publicDns, fetchImpl: hang, timeoutMs: 20 }))).toBe('timeout');
  });
});
