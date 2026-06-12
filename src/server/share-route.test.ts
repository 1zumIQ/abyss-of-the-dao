import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { createShareHandlers } from './share-page';
import type { SharePayload, ShareStore } from './share-store';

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

describe('edge share routes', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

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
    stubEdgeData(edgeCharacters);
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

  it('resolves stored short links without exposing message or fragment content', async () => {
    stubEdgeData(edgeCharacters);
    const { records, store } = createMemoryStore();
    records.set('share:abc123xyz', {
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

    const response = await handlers.GET(new Request('https://example.test/share/abc123xyz'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?share=abc123xyz');
    expect(html).toContain('window.location.replace("/?share=abc123xyz")');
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
    stubEdgeData(edgeCharacters);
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
    stubEdgeData(edgeCharacters);
    const { store } = createMemoryStore();
    const handlers = createShareHandlers({ store });

    const response = await handlers.GET(new Request('https://example.test/share?name=苏媚&version=v49'));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('https://example.test/api/og?name=%E8%8B%8F%E5%AA%9A&amp;version=v49&amp;rev=1');
    expect(html).toContain('window.location.replace("/?name=%E8%8B%8F%E5%AA%9A&version=v49&rev=1")');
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
    stubEdgeData(edgeCharacters);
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
});
