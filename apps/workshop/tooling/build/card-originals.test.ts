import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopCardOriginalsDocumentPublicPathname } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { decodeCardOriginalsDocument } from '@daoyuan/domain/card-manifest/originals';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';

import { generateWorkshopCardOriginals } from './generate-card-originals';

const appRoot = fileURLToPath(new URL('../..', import.meta.url));
const POOL_ENTRY_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].sourceEntryId;

type Reader = typeof import('@/platform/replacements/core-originals');
type Assets = Readonly<{ fetch(request: Request): Promise<Response> }>;

/** Serves the generated static documents as the Worker's asset binding would. */
function staticAssets(): Assets {
  return {
    fetch: (request: Request) => Promise.resolve(new Response(
      readFileSync(`${appRoot}/public${new URL(request.url).pathname}`),
    )),
  };
}

/**
 * A fresh reader with an empty isolate cache, and the Workers environment it
 * reads, serving the generated documents unless the test sets its own binding.
 */
async function freshReader(): Promise<Readonly<{ reader: Reader; env: { ASSETS?: Assets } }>> {
  vi.resetModules();
  await generateWorkshopCardOriginals();
  const { env } = await import('cloudflare:workers');
  const workersEnv = env as { ASSETS?: Assets };
  workersEnv.ASSETS = staticAssets();
  return { reader: await import('@/platform/replacements/core-originals'), env: workersEnv };
}

describe('Workshop card originals static assets', () => {
  it('writes the document of every registered card at its public pathname, unchanged across runs', async () => {
    const written = await generateWorkshopCardOriginals();
    expect(written).toHaveLength(CARD_MANIFEST_CORE_VERSIONS.length);
    const modified = new Map(written.map((path) => [path, statSync(`${appRoot}/${path}`).mtimeMs] as const));

    for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
      const { cardManifestHash } = await loadPublishedCardCoreSnapshot(coreVersion);
      const path = `public${workshopCardOriginalsDocumentPublicPathname(cardManifestHash)}`;
      expect(written).toContain(path);
      const document = decodeCardOriginalsDocument(readFileSync(`${appRoot}/${path}`, 'utf8'));
      expect(document).toMatchObject({ coreVersion, cardManifestHash });
    }

    await generateWorkshopCardOriginals();
    for (const [path, mtime] of modified) expect(statSync(`${appRoot}/${path}`).mtimeMs).toBe(mtime);
  });

  it('serves the documents as immutable, cross-origin readable JSON and keeps them out of Git', () => {
    const headers = readFileSync(`${appRoot}/public/_headers`, 'utf8');
    const rule = headers.split('\n\n').find((block) => block.startsWith('/workshop/cards/originals/v1/*\n'));

    expect(rule?.split('\n').slice(1).map((line) => line.trim())).toEqual([
      'Content-Type: application/json; charset=utf-8',
      'Cache-Control: public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin: *',
    ]);
    expect(workshopCardOriginalsDocumentPublicPathname(`sha256:${'0'.repeat(64)}`))
      .toMatch(/^\/workshop\/cards\/originals\/v1\/[0-9a-f]{64}\.json$/u);
    expect(readFileSync(`${appRoot}/.gitignore`, 'utf8').split('\n')).toContain('/public/workshop/cards/');
  });
});

describe('Workshop core originals reader', () => {
  beforeEach(() => vi.resetModules());
  afterEach(async () => {
    vi.restoreAllMocks();
    const { env } = await import('cloudflare:workers');
    delete (env as { ASSETS?: Assets }).ASSETS;
  });

  it('rejects without the asset binding instead of treating an original as missing', async () => {
    const { reader, env } = await freshReader();
    delete env.ASSETS;

    await expect(reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID }))
      .rejects.toThrow('no static assets binding');
  });

  it('reads an original from the card originals document', async () => {
    const { reader } = await freshReader();
    const core = await loadPublishedCardCoreSnapshot('5.6.0');
    const pool = core.card.entries.find(({ entryId }) => entryId === POOL_ENTRY_ID);
    if (pool === undefined || !('tavernRegex' in pool) || pool.tavernRegex === undefined) {
      throw new Error('Missing the first character-pool Regex');
    }

    expect(await reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID })).toEqual({
      status: 'available',
      kind: 'regex',
      content: projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: pool.tavernRegex }),
    });
  });

  it('rejects a valid Regex body from a document whose bytes disagree with the pinned card', async () => {
    const { reader, env } = await freshReader();
    env.ASSETS = {
      async fetch(request) {
        const envelope = JSON.parse(await (await staticAssets().fetch(request)).text());
        envelope.data.originals[POOL_ENTRY_ID].content.replaceString = 'unrelated template';
        return Response.json(envelope);
      },
    };
    await expect(reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID }))
      .resolves.toMatchObject({ status: 'unavailable', reason: 'source-binding-mismatch' });
  });

  it('names why an original is unavailable', async () => {
    const { reader } = await freshReader();

    expect(await reader.readWorkshopCoreOriginal({ coreVersion: '0.0.1', entryId: POOL_ENTRY_ID }))
      .toEqual({ status: 'unavailable', reason: reader.WORKSHOP_CORE_ORIGINAL_READER_REASONS.unpublishedCore });
    expect(await reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: 'daoyuan.regex.missing' }))
      .toEqual({ status: 'unavailable', reason: reader.WORKSHOP_CORE_ORIGINAL_READER_REASONS.unknownEntry });

    await generateWorkshopCardOriginals();
    for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
      const { cardManifestHash } = await loadPublishedCardCoreSnapshot(coreVersion);
      const document = decodeCardOriginalsDocument(readFileSync(
        `${appRoot}/public${workshopCardOriginalsDocumentPublicPathname(cardManifestHash)}`,
        'utf8',
      ));
      const missing = Object.entries(document.originals).find(([, original]) => original.status === 'unavailable');
      if (missing === undefined) continue;
      const [entryId, original] = missing;
      expect(await reader.readWorkshopCoreOriginal({ coreVersion, entryId }))
        .toEqual({ status: 'unavailable', reason: original.status === 'unavailable' ? original.reason : null });
      return;
    }
    throw new Error('No registered card has an unavailable original');
  });

  it('reads the shipped static document through the asset binding once per isolate', async () => {
    await generateWorkshopCardOriginals();
    const { reader, env } = await freshReader();
    const fetch = vi.fn((request: Request) => Promise.resolve(new Response(
      readFileSync(`${appRoot}/public${new URL(request.url).pathname}`),
    )));
    env.ASSETS = { fetch };
    try {
      const first = await reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID });
      const second = await reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID });

      expect(first.status).toBe('available');
      expect(second).toEqual(first);
      expect(fetch).toHaveBeenCalledOnce();
      const { cardManifestHash } = await loadPublishedCardCoreSnapshot('5.6.0');
      expect(new URL(fetch.mock.calls[0]![0].url).pathname).toBe(workshopCardOriginalsDocumentPublicPathname(cardManifestHash));
    } finally {
      delete env.ASSETS;
    }
  });

  it('rejects, and reads again later, when the static document cannot be read', async () => {
    await generateWorkshopCardOriginals();
    const { reader, env } = await freshReader();
    const fetch = vi.fn((request: Request) => Promise.resolve(new Response(
      readFileSync(`${appRoot}/public${new URL(request.url).pathname}`),
    )));
    fetch.mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    env.ASSETS = { fetch };
    try {
      await expect(reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID }))
        .rejects.toThrow('responded 503');
      expect((await reader.readWorkshopCoreOriginal({ coreVersion: '5.6.0', entryId: POOL_ENTRY_ID })).status)
        .toBe('available');
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      delete env.ASSETS;
    }
  });
});
