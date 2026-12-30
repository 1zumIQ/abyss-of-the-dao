import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  wikiPackagePublicationApiPath,
  wikiPackagePublicationCodec,
} from '@daoyuan/domain/wiki-package-publication';

import { createWorkshopHeadHandler } from '@/app/workshop/api/_lib/head';
import { createWikiPackagePublicationHttpHandler } from './handler';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.wiki_pack`;
const path = wikiPackagePublicationApiPath(packageId);
const sourceReleaseId = '0198c0de-0000-7000-8000-0000000000aa';
const entries = [
  { entryId: '0198c0de-0000-7000-8000-000000000001', kind: 'character', releaseId: sourceReleaseId, version: '1.2.0' },
  { entryId: '0198c0de-0000-7000-8000-000000000002', kind: 'lore', releaseId: sourceReleaseId, version: '1.1.0' },
] as const;
/** The answer's entries when no other release holds their content. */
const answered = entries.map(({ entryId, kind, version }) => ({ entryId, kind, version, contentVersions: [version] }));

type ReadPublished = Parameters<typeof createWikiPackagePublicationHttpHandler>[0]['readPublished'];
type ReadContentVersions = Parameters<typeof createWikiPackagePublicationHttpHandler>[0]['readContentVersions'];

function createFixture(
  readPublished: ReadPublished = async () => ({ entries }),
  environment: Readonly<Record<string, string | undefined>> = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
  readContentVersions: ReadContentVersions = async () => new Map(),
) {
  const read = vi.fn(readPublished);
  const readVersions = vi.fn(readContentVersions);
  return {
    read,
    readVersions,
    get: createWikiPackagePublicationHttpHandler({ environment, readPublished: read, readContentVersions: readVersions }),
  };
}

function request(pathname: string, init?: RequestInit) {
  return new Request(`https://workshop.example${pathname}`, init);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Wiki package publication HTTP handler', () => {
  it.each([
    ['a listed package with its published entries', { entries }, { published: true, entries: answered }],
    ['a listed package without readable entries', { entries: [] }, { published: true, entries: [] }],
    ['an unlisted package', null, { published: false, entries: [] }],
  ] as const)('answers %s with short public caching', async (_case, read, expected) => {
    const fixture = createFixture(async () => read);
    const response = await fixture.get(request(path), Promise.resolve({ packageId }));

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('public, s-maxage=60');
    expect(response.headers.get('cache-tag')).toBeNull();
    expect(wikiPackagePublicationCodec.decode(await response.json()).data)
      .toEqual({ packageId, ...expected });
    expect(fixture.read).toHaveBeenCalledWith(packageId);
  });

  it('names the releases that hold the same content of each entry as its document\'s source', async () => {
    const fixture = createFixture(undefined, undefined, async () => new Map([[entries[0].entryId, ['1.2.0', '1.3.0']]]));
    const response = await fixture.get(request(path), Promise.resolve({ packageId }));

    expect(fixture.readVersions).toHaveBeenCalledWith(entries);
    expect(wikiPackagePublicationCodec.decode(await response.json()).data.entries).toEqual([
      { ...answered[0], contentVersions: ['1.2.0', '1.3.0'] },
      answered[1],
    ]);
  });

  it('projects HEAD from the same GET semantics without a body', async () => {
    const fixture = createFixture();
    const head = createWorkshopHeadHandler(fixture.get);
    const response = await head(request(path, { method: 'HEAD' }), Promise.resolve({ packageId }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('public, s-maxage=60');
    await expect(response.text()).resolves.toBe('');
  });

  it.each(['invalid', 'dlc:Daoyuan.Bad', ''])('answers the invalid package ID %j as not found', async (rawPackageId) => {
    const fixture = createFixture();
    const response = await fixture.get(
      request(`/workshop/api/registry/packages/${encodeURIComponent(rawPackageId)}/wiki`),
      Promise.resolve({ packageId: rawPackageId }),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(fixture.read).not.toHaveBeenCalled();
  });

  it.each([`${path}?fresh=1`, `${path}/`, '/workshop/api/registry/packages/dlc:daoyuan.other/wiki'])(
    'rejects the non-canonical request %s before reading the catalog',
    async (pathname) => {
      const fixture = createFixture();
      const response = await fixture.get(request(pathname), Promise.resolve({ packageId }));

      expect(response.status).toBe(400);
      expect(fixture.read).not.toHaveBeenCalled();
    },
  );

  it('rejects other methods', async () => {
    const fixture = createFixture();
    const response = await fixture.get(request(path, { method: 'POST' }), Promise.resolve({ packageId }));

    expect(response.status).toBe(400);
    expect(fixture.read).not.toHaveBeenCalled();
  });

  it('fails closed before reading the catalog when the zone is disabled', async () => {
    const fixture = createFixture(async () => ({ entries }), { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' });
    const response = await fixture.get(request(path), Promise.resolve({ packageId }));

    expect(response.status).toBe(404);
    expect(fixture.read).not.toHaveBeenCalled();
  });

  it('answers a failed catalog read as a retryable, uncached 503', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fixture = createFixture(async () => {
      throw new Error('KV read failed');
    });
    const response = await fixture.get(request(path), Promise.resolve({ packageId }));

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).not.toBe('public, s-maxage=60');
  });
});
