import { createShareHandlers } from './share-page';
import type { SharePayload, ShareStore } from './share-store';

type StoredShare = {
  payload: SharePayload;
  ttlSeconds: number;
};

function createMemoryStore() {
  const records = new Map<string, StoredShare>();
  return {
    records,
    store: {
      async create(id: string, payload: SharePayload, ttlSeconds: number) {
        const key = `share:${id}`;
        if (records.has(key)) return false;
        records.set(key, { payload, ttlSeconds });
        return true;
      },
      async get(id: string) {
        return records.get(`share:${id}`)?.payload ?? null;
      },
    } satisfies ShareStore,
  };
}

describe('share routes', () => {
  it('rejects new share posts without an explicit concrete version', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚' }),
      })
    );

    await expect(response.json()).resolves.toEqual({ error: 'Version is required' });
    expect(response.status).toBe(400);
  });

  it('rejects latest in new share posts', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚', version: 'latest' }),
      })
    );

    await expect(response.json()).resolves.toEqual({ error: 'Invalid version' });
    expect(response.status).toBe(400);
  });

  it('creates a concrete-version short link without exposing shared content in the URL', async () => {
    const { records, store } = createMemoryStore();
    const handlers = createShareHandlers({
      createId: () => 'abc123xyz',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚', version: 'v50', message: '  秘密内容  ' }),
      })
    );
    const body = (await response.json()) as { id: string; url: string; expiresInSeconds: number };

    expect(response.status).toBe(201);
    expect(body).toEqual({
      id: 'abc123xyz',
      url: 'https://example.test/share/abc123xyz',
      expiresInSeconds: 60 * 60 * 24 * 30,
    });
    expect(body.url).not.toContain('苏媚');
    expect(body.url).not.toContain('秘密内容');
    expect(records.get('share:abc123xyz')).toEqual({
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '苏媚',
        version: 'v50',
        rev: 1,
        message: '秘密内容',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
  });

  it('redirects ordinary stored short links to the canonical character detail page', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:abc123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '林若悠',
        version: 'v51',
        rev: 1,
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/abc123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?share=abc123xyz');
    expect(html).toContain('window.location.replace("/v51?share=abc123xyz")');
  });

  it('keeps fragment stored short links on the version landing query without exposing message or fragment content', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:frag123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '苏媚',
        version: 'v50',
        rev: 2,
        message: '秘密内容',
        fragment: '## 隐藏片段',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/frag123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?share=frag123xyz');
    expect(html).toContain('window.location.replace("/v51?share=frag123xyz")');
    expect(html).not.toContain('秘密内容');
    expect(html).not.toContain(encodeURIComponent('秘密内容'));
    expect(html).not.toContain('隐藏片段');
    expect(html).not.toContain(encodeURIComponent('隐藏片段'));
    expect(html).not.toContain('fragment=');
  });

  it('marks expired short links in JSON landing requests', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/api/share?id=expired1&format=json'));
    const body = await response.json();

    expect(response.status).toBe(410);
    expect(body).toEqual({ error: 'Share expired', expired: true });
  });

  it('returns the legacy concrete version for stored payloads without a version', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:legacy123', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '林若悠',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/api/share?id=legacy123&format=json'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      name: '林若悠',
      version: 'v51',
    });
  });

  it('passes a direct concrete version through to the OG image and landing page', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share?name=苏媚&version=v49'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?name=%E8%8B%8F%E5%AA%9A&amp;version=v49&amp;rev=1');
    expect(html).toContain('window.location.replace("/v51?name=%E8%8B%8F%E5%AA%9A&version=v49")');
  });

  it('keeps direct fragment long links on the version landing query', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });
    const params = new URLSearchParams({
      name: '林若悠',
      version: 'v49',
      rev: '2',
      message: 'A+B',
      fragment: '功法/能力：C++ A+B',
    });

    const response = await handlers.GET(new Request(`https://example.test/share?${params.toString()}`));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2');
    expect(html).toContain('message=A%2BB');
    expect(html).toContain('fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB');
  });

  it('rejects direct long links without a version in JSON requests and redirects HTML requests', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const jsonResponse = await handlers.GET(new Request('https://example.test/share?name=苏媚&format=json'));
    const htmlResponse = await handlers.GET(new Request('https://example.test/share?name=苏媚'));

    expect(jsonResponse.status).toBe(400);
    await expect(jsonResponse.json()).resolves.toEqual({ error: 'Version is required' });
    expect(htmlResponse.status).toBe(302);
    expect(htmlResponse.headers.get('location')).toBe('https://example.test/');
  });

  it('rejects direct latest long links in JSON requests and redirects HTML requests', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const jsonResponse = await handlers.GET(new Request('https://example.test/share?name=苏媚&version=latest&format=json'));
    const htmlResponse = await handlers.GET(new Request('https://example.test/share?name=苏媚&version=latest'));

    expect(jsonResponse.status).toBe(400);
    await expect(jsonResponse.json()).resolves.toEqual({ error: 'Invalid version' });
    expect(htmlResponse.status).toBe(302);
    expect(htmlResponse.headers.get('location')).toBe('https://example.test/');
  });

  it('preserves literal plus signs in direct share content', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });
    const directParams = new URLSearchParams({
      name: '林若悠',
      version: 'v49',
      rev: '2',
      message: 'C++ A+B',
      fragment: '功法/能力：C++ A+B',
    });

    const response = await handlers.GET(new Request(`https://example.test/share?${directParams.toString()}`));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain(
      'window.location.replace("/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=C%2B%2B+A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB")',
    );
    expect(html).not.toContain('/characters/');
    expect(html).toContain('message=C%2B%2B+A%2BB');
    expect(html).toContain('fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB');
    expect(html).not.toContain('message=C+++A+B');
  });
});
