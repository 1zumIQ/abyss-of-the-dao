import { describe, expect, it } from 'vitest';

type StoredShare = {
  payload: unknown;
  ttlSeconds: number;
};

function createMemoryStore() {
  const records = new Map<string, StoredShare>();

  return {
    records,
    store: {
      async create(id: string, payload: unknown, ttlSeconds: number) {
        const key = `share:${id}`;
        if (records.has(key)) return false;
        records.set(key, { payload, ttlSeconds });
        return true;
      },
      async get(id: string) {
        return records.get(`share:${id}`)?.payload ?? null;
      },
    },
  };
}

describe('share short links', () => {
  it('creates a 30-day short link without returning the shared content in the URL', async () => {
    const shareModule = await import('../api/share');
    expect(typeof (shareModule as any).createShareHandlers).toBe('function');

    const { records, store } = createMemoryStore();
    const handlers = (shareModule as any).createShareHandlers({
      createId: () => 'abc123xyz',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚', message: '  秘密内容  ' }),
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
        message: '秘密内容',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
  });

  it('resolves a short link through stored content while keeping the message out of generated URLs', async () => {
    const shareModule = await import('../api/share');
    const { records, store } = createMemoryStore();
    records.set('share:abc123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '苏媚',
        message: '秘密内容',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = (shareModule as any).createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/abc123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('苏媚 - 《道渊》人物小全');
    expect(html).toContain('https://example.test/api/og?share=abc123xyz');
    expect(html).toContain('window.location.replace("/?name=%E8%8B%8F%E5%AA%9A")');
    expect(html).not.toContain('秘密内容');
    expect(html).not.toContain(encodeURIComponent('秘密内容'));
  });
});
