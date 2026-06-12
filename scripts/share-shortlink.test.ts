import { stubEnv, stubGlobal, unstubAllEnvs, unstubAllGlobals } from '#test/helpers';
import { createShareHandlers } from '../src/server/share-page';
import type { SharePayload, ShareStore } from '../src/server/share-store';

type StoredShare = {
  payload: SharePayload;
  ttlSeconds: number;
};

type EdgeCharacter = {
  id: number;
  name: string;
  aliases: string[];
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

function stubEdgeData(characters: Record<string, EdgeCharacter[]>) {
  const fetchMock = jest.fn(async (input: string | URL) => {
    const url = String(input);
    const indexMatch = url.match(/\/edge-data\/([^/]+)\/index\.json$/);
    if (indexMatch) {
      const version = indexMatch[1];
      return Response.json({
        schemaVersion: 1,
        sourceVersion: version,
        generatedAt: '2026-06-10T00:00:00.000Z',
        characters: characters[version] ?? [],
      });
    }

    const characterMatch = url.match(/\/edge-data\/([^/]+)\/characters\/(\d+)\.json$/);
    if (characterMatch) {
      const version = characterMatch[1];
      const id = Number(characterMatch[2]);
      const character = characters[version]?.find((item) => item.id === id);
      if (character) {
        return Response.json({
          schemaVersion: 1,
          sourceVersion: version,
          character: {
            ...character,
            enabled: true,
            sourceComment: `详细人物:${character.name}`,
            affiliation: '玉灵宫',
            gender: '女',
            world: '仙界',
            realm: '玄仙初期',
            realmTier: '玄仙境',
            rawText: character.name,
            image: `${character.id}.png`,
          },
        });
      }
    }

    return new Response('missing', { status: 404 });
  });
  stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const edgeCharacters = {
  v49: [
    { id: 1, name: '苏媚', aliases: ['苏媚儿'] },
    { id: 2, name: '林若悠', aliases: ['玉灵宫圣女'] },
  ],
  v50: [
    { id: 1, name: '苏媚', aliases: ['苏媚儿'] },
    { id: 2, name: '林若悠', aliases: ['玉灵宫圣女'] },
  ],
  v51: [
    { id: 1, name: '苏媚', aliases: ['苏媚儿'] },
    { id: 2, name: '林若悠', aliases: ['玉灵宫圣女'] },
  ],
};

describe('share short links', () => {
  beforeEach(() => {
    stubEdgeData(edgeCharacters);
  });

  afterEach(() => {
    unstubAllGlobals();
  });

  it('creates a 30-day short link without returning the shared content in the URL', async () => {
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

  it('rejects latest short links instead of persisting them', async () => {
    const { records, store } = createMemoryStore();
    const handlers = createShareHandlers({
      createId: () => 'latest123',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '林若悠', version: 'latest' }),
      })
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'Invalid version' });
    expect(records.has('share:latest123')).toBe(false);
  });

  it('resolves a short link through stored content while keeping the message out of generated URLs', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:abc123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '苏媚',
        version: 'v50',
        message: '秘密内容',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/abc123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('苏媚 - 《道渊》人物小全');
    expect(html).toContain('https://example.test/api/og?share=abc123xyz');
    expect(html).toContain('window.location.replace("/?share=abc123xyz")');
    expect(html).not.toContain('秘密内容');
    expect(html).not.toContain(encodeURIComponent('秘密内容'));
  });

  it('serves fallback open graph HTML for expired short links', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/expired1'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('分享已过期 - 《道渊》人物小全');
    expect(html).toContain('https://example.test/api/og?expired=1');
    expect(html).toContain('window.location.replace("/?shareExpired=1")');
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

  it('serves stored share content as JSON for the landing modal', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:frag123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '林若悠',
        version: 'v49',
        rev: 2,
        message: '这段很关键',
        fragment: '## 角色信息\n- 功法/能力：空明幻体',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/api/share?id=frag123xyz&format=json'));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(body).toEqual({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '## 角色信息\n- 功法/能力：空明幻体',
    });
  });

  it('passes a direct long-link version parameter through to the OG image and landing page', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share?name=苏媚&version=v49'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?name=%E8%8B%8F%E5%AA%9A&amp;version=v49&amp;rev=1');
    expect(html).toContain('window.location.replace("/?name=%E8%8B%8F%E5%AA%9A&version=v49&rev=1")');
  });

  it('rejects direct latest long links', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share?name=林若悠&version=latest'));

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('https://example.test/');
  });

  it('passes direct fragment share content through to the landing modal', async () => {
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(
      new Request('https://example.test/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93&message=%E8%BF%99%E6%AE%B5%E5%BE%88%E5%85%B3%E9%94%AE')
    );
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('window.location.replace("/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=%E8%BF%99%E6%AE%B5%E5%BE%88%E5%85%B3%E9%94%AE&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93")');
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
    expect(html).toContain('message=C%2B%2B+A%2BB');
    expect(html).toContain('fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB');
    expect(html).not.toContain('message=C+++A+B');
  });

  it('stores fragment share data for the rev 2 OG renderer without exposing the fragment URL', async () => {
    const { records, store } = createMemoryStore();
    const handlers = createShareHandlers({
      createId: () => 'frag123xyz',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '林若悠',
          version: 'v49',
          rev: 2,
          fragment: '  ## 角色信息  \n\n  - 功法/能力：空明幻体  ',
          message: '  这段很关键  ',
        }),
      })
    );
    const body = (await response.json()) as { id: string; url: string; expiresInSeconds: number };

    expect(response.status).toBe(201);
    expect(body.url).toBe('https://example.test/share/frag123xyz');
    expect(body.url).not.toContain('空明幻体');
    expect(body.url).not.toContain('这段很关键');
    expect(records.get('share:frag123xyz')).toEqual({
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '林若悠',
        version: 'v49',
        rev: 2,
        message: '这段很关键',
        fragment: '## 角色信息\n\n- 功法/能力：空明幻体',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
  });

  it('resolves a stored fragment share to the rev 2 OG image by share id only', async () => {
    const { records, store } = createMemoryStore();
    records.set('share:frag123xyz', {
      ttlSeconds: 60 * 60 * 24 * 30,
      payload: {
        schemaVersion: 1,
        name: '林若悠',
        version: 'v49',
        rev: 2,
        message: '这段很关键',
        fragment: '## 角色信息\n- 功法/能力：空明幻体',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    });
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share/frag123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('林若悠 的角色设定片段 - 《道渊》人物小全');
    expect(html).toContain('https://example.test/api/og?share=frag123xyz');
    expect(html).toContain('window.location.replace("/?share=frag123xyz")');
    expect(html).not.toContain('空明幻体');
    expect(html).not.toContain(encodeURIComponent('空明幻体'));
    expect(html).not.toContain('rev=2');
    expect(html).not.toContain('fragment=');
  });

  it('truncates the custom message to 100 characters', async () => {
    const { records, store } = createMemoryStore();
    const handlers = createShareHandlers({
      createId: () => 'abc123xyz',
      now: () => new Date('2026-06-10T00:00:00.000Z'),
      store,
    });

    const longMessage = 'A'.repeat(120);
    const expectedMessage = 'A'.repeat(100);

    const response = await handlers.POST(
      new Request('https://example.test/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '苏媚', version: 'v50', message: longMessage }),
      })
    );
    const body = (await response.json()) as { id: string };

    expect(response.status).toBe(201);
    const stored = records.get('share:abc123xyz');
    expect(stored?.payload.message).toBe(expectedMessage);
  });
});
