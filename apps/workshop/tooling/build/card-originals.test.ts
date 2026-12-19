import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { workshopCardOriginalsDocumentPublicPathname, workshopCardOriginalsPartPublicPathname } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { cardOriginalsPart, decodeCardOriginalsDocument, decodeCardOriginalsPart } from '@daoyuan/domain/card-manifest/originals';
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
  const { env } = await import('cloudflare:workers');
  const workersEnv = env as { ASSETS?: Assets };
  workersEnv.ASSETS = staticAssets();
  return { reader: await import('@/platform/replacements/core-originals'), env: workersEnv };
}

describe('Workshop card originals static assets', () => {
  it('writes the document of every registered card at its public pathname, unchanged across runs', async () => {
    const written = await generateWorkshopCardOriginals();
    const expected = new Set<string>();
    const modified = new Map(written.map((path) => [path, statSync(`${appRoot}/${path}`).mtimeMs] as const));

    for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
      const { card, cardManifestHash } = await loadPublishedCardCoreSnapshot(coreVersion);
      const path = `public${workshopCardOriginalsDocumentPublicPathname(cardManifestHash)}`;
      expected.add(path);
      const document = decodeCardOriginalsDocument(readFileSync(`${appRoot}/${path}`, 'utf8'));
      const originals = {};
      for (const part of new Set(card.entries.map(cardOriginalsPart))) {
        const partPath = `public${workshopCardOriginalsPartPublicPathname(cardManifestHash, part)}`;
        expected.add(partPath);
        const decoded = decodeCardOriginalsPart(readFileSync(`${appRoot}/${partPath}`, 'utf8'), part);
        expect(decoded).toMatchObject({ coreVersion, cardManifestHash });
        expect(Object.keys(decoded.originals).sort()).toEqual(
          card.entries.filter(entry => cardOriginalsPart(entry) === part).map(entry => entry.entryId).sort(),
        );
        Object.assign(originals, decoded.originals);
      }
      expect(originals).toEqual(document.originals);
    }
    expect(new Set(written)).toEqual(expected);
    await generateWorkshopCardOriginals();
    for (const [path, mtime] of modified) expect(statSync(`${appRoot}/${path}`).mtimeMs).toBe(mtime);
  });

  it.each(['originals', 'original-parts'])('serves %s as immutable, cross-origin readable JSON', resource => {
    const headers = readFileSync(`${appRoot}/public/_headers`, 'utf8');
    const rule = headers.split('\n\n').find((block) => block.startsWith(`/workshop/cards/${resource}/v1/*\n`));

    expect(rule?.split('\n').slice(1).map((line) => line.trim())).toEqual(expect.arrayContaining([
      'Content-Type: application/json; charset=utf-8',
      'Cache-Control: public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin: *',
    ]));
  });
});

describe('Workshop core originals reader', () => {
  beforeAll(async () => { await generateWorkshopCardOriginals(); });
  afterEach(async () => {
    vi.restoreAllMocks();
    const { env } = await import('cloudflare:workers');
    delete (env as { ASSETS?: Assets }).ASSETS;
  });

  it('rejects without the asset binding instead of treating an original as missing', async () => {
    const { reader, env } = await freshReader();
    delete env.ASSETS;

    await expect(reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: POOL_ENTRY_ID }))
      .rejects.toMatchObject({ name: 'WorkshopCoreOriginalsDocumentError' });
  });

  it('reads an original from the card originals document', async () => {
    const { reader } = await freshReader();
    const core = await loadPublishedCardCoreSnapshot('5.6.0');
    const pool = core.card.entries.find(({ entryId }) => entryId === POOL_ENTRY_ID);
    if (pool === undefined || !('tavernRegex' in pool) || pool.tavernRegex === undefined) {
      throw new Error('Missing the first character-pool Regex');
    }

    expect(await reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: POOL_ENTRY_ID })).toEqual({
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
    await expect(reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: POOL_ENTRY_ID }))
      .resolves.toMatchObject({ status: 'unavailable', reason: 'source-binding-mismatch' });
  });

  it('lists and reads a native character only through its exact card owner', async () => {
    await freshReader();
    const { workshopEditorReplacementOriginals } = await import('@/platform/replacements/runtime');
    const entryId = 'daoyuan.character.桃幽';
    const { card } = await loadPublishedCardCoreSnapshot('5.7.0');
    const ownerId = card.preinstalledDlcs!.find(dlc => dlc.memberEntryIds.includes(entryId))!.packageId;
    const targets = await workshopEditorReplacementOriginals.listTargets({ ownerId, ownerVersion: '5.7.0' });
    expect(targets).toMatchObject({ status: 'available', entries: expect.arrayContaining([expect.objectContaining({ entryId })]) });
    await expect(workshopEditorReplacementOriginals.read({
      target: { packageId: ownerId, entryId }, ownerVersion: '5.7.0',
    })).resolves.toMatchObject({ status: 'available', kind: 'character' });
    for (const ownerVersion of ['5.6.0', '5.7.0']) {
      const list = await workshopEditorReplacementOriginals.listTargets({ ownerId: 'daoyuan.core', ownerVersion });
      if (list.status !== 'available') throw new Error(list.detail);
      expect(list.entries.some(entry => entry.entryId === entryId)).toBe(ownerVersion === '5.6.0');
    }
    await expect(workshopEditorReplacementOriginals.read({
      target: { packageId: 'daoyuan.core', entryId }, ownerVersion: '5.7.0',
    })).resolves.toMatchObject({ status: 'unavailable', reason: 'target-missing' });
  });

  it('names why an original is unavailable', async () => {
    const { reader } = await freshReader();

    expect(await reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '0.0.1', entryId: POOL_ENTRY_ID }))
      .toEqual({ status: 'unavailable', reason: reader.WORKSHOP_CORE_ORIGINAL_READER_REASONS.unpublishedCore });
    expect(await reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: 'daoyuan.regex.missing' }))
      .toEqual({ status: 'unavailable', reason: reader.WORKSHOP_CORE_ORIGINAL_READER_REASONS.unknownEntry });

    for (const coreVersion of CARD_MANIFEST_CORE_VERSIONS) {
      const { cardManifestHash } = await loadPublishedCardCoreSnapshot(coreVersion);
      const document = decodeCardOriginalsDocument(readFileSync(
        `${appRoot}/public${workshopCardOriginalsDocumentPublicPathname(cardManifestHash)}`,
        'utf8',
      ));
      const missing = Object.entries(document.originals).find(([, original]) => original.status === 'unavailable');
      if (missing === undefined) continue;
      const [entryId, original] = missing;
      expect(await reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion, entryId }))
        .toEqual({ status: 'unavailable', reason: original.status === 'unavailable' ? original.reason : null });
      return;
    }
    throw new Error('No registered card has an unavailable original');
  });

  it('shares a cold document across concurrent targets and later reads in the isolate', async () => {
    const { reader, env } = await freshReader();
    const fetch = vi.fn(staticAssets().fetch);
    env.ASSETS = { fetch };
    const { workshopValidationReplacementOriginals } = await import('@/platform/replacements/runtime');
    const read = workshopValidationReplacementOriginals();
    const originals = await Promise.all(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.slice(0, 2).map(member =>
      read({ ownerVersion: '5.6.0', target: { packageId: 'daoyuan.core', entryId: member.sourceEntryId } })));
    expect(originals).toMatchObject([{ kind: 'regex' }, { kind: 'regex' }]);
    const again = await reader.readWorkshopCoreOriginal({ packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: POOL_ENTRY_ID });
    expect(again.status).toBe('available');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('retries a failed document read', async () => {
    const { reader, env } = await freshReader();
    env.ASSETS = { fetch: vi.fn(staticAssets().fetch).mockResolvedValueOnce(new Response(null, { status: 503 })) };
    const request = { packageId: 'daoyuan.core', coreVersion: '5.6.0', entryId: POOL_ENTRY_ID };
    const reads = new Map();
    await expect(reader.readWorkshopCoreOriginal(request, reads))
      .rejects.toMatchObject({ name: 'WorkshopCoreOriginalsDocumentError' });
    await expect(reader.readWorkshopCoreOriginal(request, reads)).resolves.toMatchObject({ status: 'available' });
  });
});
