import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { loadPublishedCardCoreSnapshot, type PublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import { buildRegisteredCardOriginalsDocument } from '@daoyuan/card-data/source-originals';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  cardOriginalsPart,
  decodeCardOriginalsDocument,
  type CardOriginalsDocumentDataV1,
} from '@daoyuan/domain/card-manifest/originals';

import {
  createWorkshopCardOriginalsReader,
  verifyCardOriginal,
  verifyCardOriginalsDocument,
  workshopCardOriginalsDocumentPublicPathname,
  workshopCardOriginalsDocumentUrl,
  workshopCardOriginalsPartPublicPathname,
  type CardOriginalsCard,
  type CardOriginalsFetch,
} from './index';

const digest = (bytes: Uint8Array) => Promise.resolve(createHash('sha256').update(bytes).digest('hex'));

const built = new Map<string, Promise<Readonly<{
  core: PublishedCardCoreSnapshot;
  json: string;
  parts: ReadonlyMap<string, string>;
  document: CardOriginalsDocumentDataV1;
}>>>();
function documentOf(coreVersion: string) {
  if (!built.has(coreVersion)) {
    built.set(coreVersion, (async () => {
      const core = await loadPublishedCardCoreSnapshot(coreVersion);
      const source = JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')) as unknown;
      const { json, parts } = await buildRegisteredCardOriginalsDocument(coreVersion, source);
      return { core, json, parts, document: decodeCardOriginalsDocument(json) };
    })());
  }
  return built.get(coreVersion)!;
}

function cardOf(core: PublishedCardCoreSnapshot): CardOriginalsCard {
  return { coreVersion: core.card.coreVersion, cardManifestHash: core.cardManifestHash, entries: core.card.entries };
}

function entryOfSource(core: PublishedCardCoreSnapshot, sourceType: CardBuiltinEntry['sourceBinding']['sourceType']) {
  const entry = core.card.entries.find((candidate) => candidate.sourceBinding.sourceType === sourceType);
  if (entry === undefined) throw new Error(`No ${sourceType} entry`);
  return entry;
}

describe.each(['5.6.0', '5.2.0'] as const)('verifying the originals document of core %s', (coreVersion) => {
  it('accepts every available original whose binding states the behavior it must observe', async () => {
    const { core, document } = await documentOf(coreVersion);
    const verified = await verifyCardOriginalsDocument(cardOf(core), document, digest);

    const provable = core.card.entries.filter((entry) => (
      document.originals[entry.entryId]?.status === 'available'
      && (entry.kind === 'script' || entry.sourceBinding.tavernObservableHash !== undefined)
    ));
    expect(provable.length).toBeGreaterThan(0);
    expect([...verified.keys()].sort()).toEqual(provable.map(({ entryId }) => entryId).sort());
    for (const [entryId, content] of verified) {
      expect(content).toBe((document.originals[entryId] as { content: unknown }).content);
    }
  });

  it('rejects an original whose behavior, identity or kind differs from the manifest', async () => {
    const { core, document } = await documentOf(coreVersion);
    const worldbook = entryOfSource(core, 'worldbook');
    const regex = entryOfSource(core, 'regex');
    const worldbookOriginal = document.originals[worldbook.entryId]!;
    const regexOriginal = document.originals[regex.entryId]!;
    if (worldbookOriginal.status !== 'available' || regexOriginal.status !== 'available') {
      throw new Error('Expected available originals');
    }
    const worldbookContent = worldbookOriginal.content as { worldbook: Record<string, unknown> };

    expect(await verifyCardOriginal(worldbook, worldbookOriginal, digest)).not.toBeNull();
    expect(await verifyCardOriginal(worldbook, {
      ...worldbookOriginal,
      content: { ...worldbookContent, worldbook: { ...worldbookContent.worldbook, content: 'edited' } },
    }, digest)).toBeNull();
    expect(await verifyCardOriginal(worldbook, {
      ...worldbookOriginal,
      content: { ...worldbookContent, worldbook: { ...worldbookContent.worldbook, id: 999_999 } },
    }, digest)).toBeNull();
    expect(await verifyCardOriginal(worldbook, {
      ...worldbookOriginal,
      content: { ...worldbookContent, worldbook: { ...worldbookContent.worldbook, enabled: !worldbook.defaultEnabled } },
    }, digest)).toBeNull();
    expect(await verifyCardOriginal(worldbook, { ...worldbookOriginal, kind: 'regex' }, digest)).toBeNull();
    expect(await verifyCardOriginal(worldbook, regexOriginal, digest)).toBeNull();

    expect(await verifyCardOriginal(regex, regexOriginal, digest)).not.toBeNull();
    expect(await verifyCardOriginal(regex, {
      ...regexOriginal,
      content: { ...regexOriginal.content, findRegex: '/edited/' },
    }, digest)).toBeNull();
    expect(await verifyCardOriginal(regex, { status: 'unavailable', kind: 'regex', reason: 'unrepresentable' }, digest))
      .toBeNull();
    expect(await verifyCardOriginal(regex, undefined, digest)).toBeNull();
  });

  it('accepts nothing from the document of another card', async () => {
    const { core, document } = await documentOf(coreVersion);

    expect((await verifyCardOriginalsDocument(
      { ...cardOf(core), cardManifestHash: `sha256:${'0'.repeat(64)}` },
      document,
      digest,
    )).size).toBe(0);
  });
});

describe('script originals', () => {
  it('verify the complete Helper record, including code, against its source hash', async () => {
    const { core, document } = await documentOf('5.6.0');
    const scripts = core.card.entries.filter(({ sourceBinding }) => sourceBinding.sourceType === 'script');
    for (const script of scripts) {
      const original = document.originals[script.entryId];
      if (original?.status !== 'available') throw new Error('Expected a registered script original');
      expect(await verifyCardOriginal(script, original, digest)).toEqual(original.content);
      const edited = { ...original, content: { ...original.content, content: 'changed' } };
      expect(await verifyCardOriginal(script, edited, digest)).toBeNull();
    }
  });
});

describe('Workshop card originals reader', () => {
  const ORIGIN = 'https://workshop.example';

  it('serves each document under the Workshop base path by its manifest hash', () => {
    const hash = `sha256:${'cd'.repeat(32)}` as const;

    expect(workshopCardOriginalsDocumentPublicPathname(hash)).toBe(`/workshop/cards/originals/v1/${'cd'.repeat(32)}.json`);
    expect(workshopCardOriginalsDocumentUrl(`${ORIGIN}/`, hash))
      .toBe(`${ORIGIN}/workshop/cards/originals/v1/${'cd'.repeat(32)}.json`);
  });

  it('shares a cold character-pool request and verifies only the requested entries', async () => {
    const { core, parts } = await documentOf('5.6.0');
    const card = cardOf(core);
    const entries = card.entries.filter(entry => cardOriginalsPart(entry) === 'pool');
    const fetch = vi.fn<CardOriginalsFetch>(() => Promise.resolve(new Response(parts.get('pool'))));
    const reader = createWorkshopCardOriginalsReader({ workshopOrigin: ORIGIN, fetch, digestSha256Hex: digest });

    const results = await Promise.all(entries.map(entry => reader.load({ ...card, entries: [entry] })));
    expect(results.map(result => [...result.keys()])).toEqual(entries.map(entry => [entry.entryId]));
    expect((await reader.load({ ...card, entries })).size).toBe(8);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(
      ORIGIN + workshopCardOriginalsPartPublicPathname(core.cardManifestHash, 'pool'),
      expect.objectContaining({ method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error' }),
    );
  });

  it('reads only the requested script and falls back to a complete v1 file only on a missing part', async () => {
    const { core, json, document } = await documentOf('5.6.0');
    const entry = entryOfSource(core, 'script');
    const card = { ...cardOf(core), entries: [entry] };
    const fetch = vi.fn<CardOriginalsFetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(json));
    const reader = createWorkshopCardOriginalsReader({ workshopOrigin: ORIGIN, fetch, digestSha256Hex: digest });
    expect(await reader.load(card)).toEqual(await verifyCardOriginalsDocument(card, document, digest));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      ORIGIN + workshopCardOriginalsPartPublicPathname(core.cardManifestHash, cardOriginalsPart(entry)),
      workshopCardOriginalsDocumentUrl(ORIGIN, core.cardManifestHash),
    ]);
  });

  it.each([
    ['a failed response', () => new Response('failed', { status: 503 })],
    ['an undecodable body', () => new Response('{"schemaVersion":2}')],
    ['an oversized body', () => new Response('{}', { headers: { 'content-length': String(64 * 1024 * 1024) } })],
  ])('reads no originals from %s and tries again later', async (_name, respond) => {
    const { core, parts } = await documentOf('5.6.0');
    const entry = entryOfSource(core, 'script');
    const card = { ...cardOf(core), entries: [entry] };
    const fetch = vi.fn<CardOriginalsFetch>()
      .mockResolvedValueOnce(respond())
      .mockResolvedValueOnce(new Response(parts.get(cardOriginalsPart(entry))));
    const reader = createWorkshopCardOriginalsReader({ workshopOrigin: ORIGIN, fetch, digestSha256Hex: digest });

    expect((await reader.load(card)).size).toBe(0);
    expect((await reader.load(card)).size).toBe(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('retries a part whose script failed the source hash check without requesting the full document', async () => {
    const { core, parts } = await documentOf('5.6.0');
    const entry = entryOfSource(core, 'script');
    const part = cardOriginalsPart(entry);
    const text = parts.get(part)!;
    const wrong = JSON.parse(text);
    wrong.data.originals[entry.entryId].content.content = 'changed';
    const fetch = vi.fn<CardOriginalsFetch>()
      .mockResolvedValueOnce(Response.json(wrong))
      .mockResolvedValueOnce(new Response(text));
    const reader = createWorkshopCardOriginalsReader({ workshopOrigin: ORIGIN, fetch, digestSha256Hex: digest });
    const input = { ...cardOf(core), entries: [entry] };

    expect((await reader.load(input)).size).toBe(0);
    expect((await reader.load(input)).has(entry.entryId)).toBe(true);
    expect(new Set(fetch.mock.calls.map(([url]) => url))).toEqual(
      new Set([ORIGIN + workshopCardOriginalsPartPublicPathname(core.cardManifestHash, part)]),
    );
  });

  it('gives up on a stalled download at its deadline', async () => {
    const { core } = await documentOf('5.6.0');
    const timers = createVirtualTimers();
    let started!: () => void;
    const requested = new Promise<void>((resolve) => { started = resolve; });
    const reader = createWorkshopCardOriginalsReader({
      workshopOrigin: ORIGIN,
      digestSha256Hex: digest,
      timers: timers.port,
      fetch: (_url, init) => new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        started();
      }),
    });

    const loading = reader.load(cardOf(core));
    await requested;
    timers.advance(60_000);

    expect((await loading).size).toBe(0);
    expect(timers.pending()).toBe(0);
  });

  it('reads no originals when the download itself fails', async () => {
    const { core } = await documentOf('5.6.0');
    const reader = createWorkshopCardOriginalsReader({
      workshopOrigin: ORIGIN,
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      digestSha256Hex: digest,
    });

    expect((await reader.load(cardOf(core))).size).toBe(0);
  });
});
