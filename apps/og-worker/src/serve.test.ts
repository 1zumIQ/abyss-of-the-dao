import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { wikiEntryDocumentCodec, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';
import { translate } from '@daoyuan/i18n/core';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import {
  exactReleaseDetailResponseCodec,
  packageDetailResponseCodec,
  type PublicExactReleaseDetail,
} from '@daoyuan/registry/domain/contracts';
import { ogImagePath } from '@daoyuan/sharing/domain';
import { createOgResolver, ogMessages, type OgCard } from '@daoyuan/sharing/og';
import { wikiEntryCardCodec } from '@daoyuan/sharing/og/wiki-subjects';

import { createSubjectReads, type SubjectOwners } from './owners';
import { serveOgImage, type OgServer } from './serve';

const ORIGIN = 'https://site.example';
const packageId = 'dlc:daoyuan.winter';
const packageImage = ogImagePath({ kind: 'package', packageId });
const releaseImage = ogImagePath({ kind: 'release', packageId, version: '1.2.0' });
const entryId = 'workshop:0198c0de-0000-7000-8000-000000000001';
const loreImage = ogImagePath({ kind: 'wiki-entry', entryKind: 'lore', entryId });

// The shipped Workshop v4 overview predates covers and carries EC 4.
const ec4Release = {
  contentVersion: 4,
  packageId,
  type: 'dlc',
  version: '1.2.0',
  availability: 'available',
  displayName: 'Winter',
  summary: 'Official winter content',
  tags: ['story'],
  contentCounts: { openingPresets: 0, worldbook: 1, character: 0, regex: 0, script: 0, assets: 0 },
  relationCounts: { dependencies: 0, conflicts: 0 },
  ineligibleComponentIds: [],
  hasReadme: false,
  artifact: {
    sha256: 'c'.repeat(64),
    byteLength: 4_096,
    contentType: 'application/octet-stream',
    downloadUrl: '/workshop/api/registry/packages/dlc%3Adaoyuan.winter/releases/1.2.0/artifact',
  },
  publishedAt: '2026-07-19T02:00:00.000Z',
} satisfies Omit<PublicExactReleaseDetail, 'thumbnail'>;
const release: PublicExactReleaseDetail = {
  ...ec4Release,
  contentVersion: dymodTestContentVersion,
  thumbnail: { url: 'https://assets.example/cover.webp', width: 1_200, height: 675, blurDataURL: 'data:image/webp;base64,AAAA' },
};
const packageBody = (latestRelease: PublicExactReleaseDetail | null = release) => (
  packageDetailResponseCodec.encode({ packageId, type: 'dlc', publisher: null, latestRelease })
);

const lore: WikiEntryDocument = {
  id: entryId,
  kind: 'lore',
  title: 'Frozen Lake',
  aliases: [],
  keywords: [],
  category: '地点',
  summary: 'A lake that never thaws',
  body: 'The lake froze in one night, and nobody saw it happen.',
  images: [],
  sources: [{ kind: 'workshop', releaseId: '0198c0de-0000-7000-8000-0000000000aa', entryId: entryId.slice('workshop:'.length), version: '1.2.0' }],
};

/** The Worker around a Workshop and a Wiki that answer as given, with an image store in memory. */
function createWorker({ workshop, readEntry = async () => null, limit = async () => ({ success: true }), ...overrides }: {
  workshop?: () => Response | Promise<Response>;
  readEntry?: SubjectOwners['WIKI']['readEntry'];
  limit?: () => Promise<{ success: boolean }>;
} & Partial<Pick<OgServer, 'cache' | 'limiter' | 'render' | 'revision'>> = {}) {
  const fetchWorkshop = vi.fn(async (_request: Request) => workshop?.() ?? new Response(null, { status: 404 }));
  const stored = new Map<string, Response>();
  const work: Promise<unknown>[] = [];
  const drawn: OgCard[] = [];
  const reads = createSubjectReads({
    WORKSHOP: { fetch: fetchWorkshop },
    WIKI: { readCharacter: async () => null, readEntry },
  }, ORIGIN);
  const server: OgServer = {
    limiter: { limit },
    resolve: createOgResolver({ ...reads, readShare: async () => null }),
    render: (card) => Effect.sync(() => {
      drawn.push(card);
      return new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
    }),
    cache: {
      match: async (key) => stored.get(String(key))?.clone(),
      put: async (key, response) => { stored.set(String(key), response); },
    },
    revision: 'version-1',
    waitUntil: (promise) => { work.push(promise); },
    ...overrides,
  };
  const ask = async (path: string, init?: RequestInit) => {
    const response = await runPromise(serveOgImage(new Request(new URL(path, ORIGIN), init), server));
    await Promise.all(work);
    return response;
  };
  return { ask, drawn, fetchWorkshop, stored };
}

const answering = (body: unknown) => () => Response.json(body);

beforeEach(() => {
  for (const level of ['info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('admission', () => {
  it.each([
    ['a path that names no image', '/api/ogre', {}, 404],
    ['a write', '/api/og', { method: 'POST' }, 405],
  ])('refuses %s before it counts against the limit', async (_case, path, init, status) => {
    const limit = vi.fn(async () => ({ success: true }));
    const response = await createWorker({ limit }).ask(path, init);

    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(limit).not.toHaveBeenCalled();
  });

  it.each([
    ['limited', async () => ({ success: false }), 429, '10'],
    ['unavailable', () => Promise.reject(new Error('limiter down')), 503, '60'],
  ])('reads no subject once the limit is %s', async (_case, limit, status, retryAfter) => {
    const { ask, fetchWorkshop } = createWorker({ limit, workshop: answering(packageBody()) });
    const response = await ask(packageImage);

    expect(response.status).toBe(status);
    expect(response.headers.get('Retry-After')).toBe(retryAfter);
    expect(fetchWorkshop).not.toHaveBeenCalled();
  });
});

describe('subject reads', () => {
  it.each([
    [packageImage, { packageId, type: 'dlc', publisher: null, latestRelease: ec4Release }],
    [releaseImage, ec4Release],
  ])('draws %s without a cover from a shipped EC 4 overview', async (path, data) => {
    const { ask, drawn } = createWorker({ workshop: answering({ schemaVersion: 4, data }) });

    expect((await ask(path)).status).toBe(200);
    expect(drawn).toMatchObject([{ title: 'Winter', facts: ['v1.2.0'], picture: null }]);
  });

  it('asks the Workshop once, anonymously and without the image request\'s own headers or query', async () => {
    const { ask, drawn, fetchWorkshop } = createWorker({ workshop: answering(packageBody()) });
    const response = await ask(`${packageImage}?lang=zh`, { headers: { Cookie: 'session=secret', 'If-None-Match': '"other"' } });

    expect(response.status).toBe(200);
    expect(fetchWorkshop).toHaveBeenCalledOnce();
    const [request] = fetchWorkshop.mock.calls[0]!;
    expect(request.url).toBe(`${ORIGIN}/workshop/api/registry/packages/${encodeURIComponent(packageId)}`);
    expect([...request.headers.keys()]).toEqual(['accept']);
    expect(drawn).toMatchObject([{ kind: 'work', badge: 'dlc', title: 'Winter', facts: ['v1.2.0'], picture: { src: release.thumbnail!.url } }]);
  });

  it('says that an exact release was withdrawn, and that a package has none left', async () => {
    const yanked = createWorker({ workshop: answering(exactReleaseDetailResponseCodec.encode({
      ...release, availability: 'yanked', artifact: { ...release.artifact, downloadUrl: null },
    })) });
    await yanked.ask(`${releaseImage}?lang=en`);
    expect(yanked.drawn).toMatchObject([{ facts: ['v1.2.0', translate(ogMessages, 'en', 'yanked')] }]);

    const empty = createWorker({ workshop: answering(packageBody(null)) });
    await empty.ask(`${packageImage}?lang=en`);
    expect(empty.drawn).toMatchObject([{ title: 'winter', facts: [], words: { text: translate(ogMessages, 'en', 'noSelectableVersion') } }]);
  });

  it('draws an entry the Wiki shows and answers 404 for one it hides', async () => {
    const shown = createWorker({ readEntry: async () => wikiEntryDocumentCodec.encode(lore) });
    expect((await shown.ask(loreImage)).status).toBe(200);
    expect(shown.drawn).toMatchObject([{ kind: 'work', brand: 'wiki', title: 'Frozen Lake', words: { text: lore.summary } }]);

    const hidden = await createWorker().ask(loreImage);
    expect(hidden.status).toBe(404);
    expect(hidden.headers.get('Cache-Control')).toBe('no-store');
  });

  it('requests the full Wiki document only for a shared passage', async () => {
    const requested: (string | undefined)[] = [];
    const reads = createSubjectReads({
      WORKSHOP: { fetch: async () => new Response(null, { status: 404 }) },
      WIKI: {
        readCharacter: async () => null,
        readEntry: async (_kind, _id, projection) => {
          requested.push(projection);
          return projection === 'card' ? wikiEntryCardCodec.encode(lore) : wikiEntryDocumentCodec.encode(lore);
        },
      },
    }, ORIGIN);
    const subject = { kind: 'wiki-entry', entryKind: 'lore', entryId } as const;
    await expect(runPromise(reads.readCard(subject, 'en'))).resolves.toMatchObject({ title: lore.title });
    await expect(runPromise(reads.readCard({ ...subject, fragment: 'one night' }, 'en'))).resolves.toMatchObject({
      kind: 'excerpt', excerpt: { selected: 'one night' },
    });
    expect(requested).toEqual(['card', undefined]);
  });

  it.each([
    ['the Workshop is down', packageImage, { workshop: () => new Response(null, { status: 503 }) }],
    ['the Workshop answers another package', packageImage, {
      workshop: answering(packageDetailResponseCodec.encode({ packageId: 'dlc:daoyuan.summer', type: 'dlc', publisher: null, latestRelease: null })),
    }],
    ['the Workshop answers no package at all', packageImage, { workshop: answering({ schemaVersion: 0 }) }],
    ['the Workshop answers an unknown content version', releaseImage, {
      workshop: answering({ schemaVersion: 4, data: { ...ec4Release, contentVersion: 999 } }),
    }],
    ['the Wiki read rejects', loreImage, { readEntry: () => Promise.reject(new Error('catalog unavailable')) }],
    ['the renderer throws', packageImage, { workshop: answering(packageBody()), render: () => Effect.die(new Error('no font')) }],
  ])('fails uncached with a reference when %s', async (_case, path, options) => {
    const response = await createWorker(options).ask(path);

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get(FAILURE_ID_HEADER)).toBeTruthy();
  });
});

describe('finished images', () => {
  it('answers a cold image independently if another request is stranded mid-render', async () => {
    let signalStart!: () => void;
    let releaseRender!: (bytes: ArrayBuffer) => void;
    const started = new Promise<void>((resolve) => { signalStart = resolve; });
    const rendering = new Promise<ArrayBuffer>((resolve) => { releaseRender = resolve; });
    const { ask } = createWorker({
      workshop: answering(packageBody()),
      render: vi.fn<OgServer['render']>()
        .mockReturnValueOnce(Effect.promise(() => { signalStart(); return rendering; }))
        .mockReturnValue(Effect.succeed(new ArrayBuffer(4))),
    });
    const first = ask(packageImage);
    await started;
    expect((await ask(packageImage)).status).toBe(200);
    releaseRender(new ArrayBuffer(4));
    await first;
  });

  it('draws a card once and still reads its subject for every request', async () => {
    const { ask, drawn, fetchWorkshop } = createWorker({ workshop: answering(packageBody()) });
    const first = await ask(packageImage);
    const second = await ask(packageImage);

    expect(new Uint8Array(await second.arrayBuffer())).toEqual(new Uint8Array(await first.arrayBuffer()));
    expect(drawn).toHaveLength(1);
    expect(fetchWorkshop).toHaveBeenCalledTimes(2);
  });

  it('stops answering a stored image once its owner hides the subject', async () => {
    let shown = true;
    const { ask } = createWorker({ workshop: () => (shown ? Response.json(packageBody()) : new Response(null, { status: 404 })) });
    const etag = (await ask(packageImage)).headers.get('ETag')!;
    shown = false;

    expect((await ask(packageImage)).status).toBe(404);
    expect((await ask(packageImage, { headers: { 'If-None-Match': etag } })).status).toBe(404);
  });

  it('draws again for another language, content or Worker version, and names nothing of the subject in its key', async () => {
    let body = packageBody();
    const worker = createWorker({ workshop: () => Response.json(body) });
    await worker.ask(`${packageImage}?lang=en`);
    await worker.ask(`${packageImage}?lang=zh`);
    body = packageBody({ ...release, summary: 'Rewritten' });
    await worker.ask(`${packageImage}?lang=en`);
    expect(worker.drawn).toHaveLength(3);
    for (const key of worker.stored.keys()) expect(key).toMatch(/\/api\/og\/images\/[a-f0-9]{64}$/u);

    const etagOf = async (revision: string) => (
      (await createWorker({ workshop: answering(packageBody()), revision }).ask(packageImage)).headers.get('ETag')
    );
    expect(await etagOf('version-1')).not.toBe(await etagOf('version-2'));
  });

  it('answers a matching validator and HEAD without drawing', async () => {
    const { ask, drawn } = createWorker({ workshop: answering(packageBody()) });
    const head = await ask(packageImage, { method: 'HEAD' });
    const etag = head.headers.get('ETag')!;
    const unchanged = await ask(packageImage, { headers: { 'If-None-Match': etag } });

    expect([head.status, head.body, head.headers.get('Content-Type')]).toEqual([200, null, 'image/png']);
    expect([unchanged.status, unchanged.body, unchanged.headers.get('ETag')]).toEqual([304, null, etag]);
    expect(drawn).toHaveLength(0);
  });

  it.each(['GET', 'HEAD'])('refuses a %s for a representation its subject no longer has', async (method) => {
    let shown = release;
    const { ask } = createWorker({ workshop: () => Response.json(exactReleaseDetailResponseCodec.encode(shown)) });
    const before = (await ask(releaseImage)).headers.get('ETag')!;
    expect((await ask(releaseImage, { method, headers: { 'If-Match': before } })).status).toBe(200);

    shown = { ...release, availability: 'yanked', artifact: { ...release.artifact, downloadUrl: null } };
    const now = (await ask(releaseImage)).headers.get('ETag')!;
    const headers: HeadersInit[] = [{ 'If-Match': before }, { 'If-Match': before, 'If-None-Match': now }];
    for (const stale of headers) {
      const response = await ask(releaseImage, { method, headers: stale });
      expect([response.status, response.headers.get('Cache-Control')]).toEqual([412, 'no-store']);
    }
  });

  it('answers without a cache that fails', async () => {
    const { ask } = createWorker({
      workshop: answering(packageBody()),
      cache: { match: () => Promise.reject(new Error('match')), put: () => Promise.reject(new Error('put')) },
    });
    expect((await ask(packageImage)).status).toBe(200);
  });
});
