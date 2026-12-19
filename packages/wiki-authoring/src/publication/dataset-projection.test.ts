import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';

import { readWorkshopDatasetProjection, wikiWorkshopDatasetProjectionCodec } from './dataset-projection';
import { createMemoryWikiDatasetStore } from './testing/memory-store';
import { runPromise } from '@daoyuan/effect-kit/run';

const entryId = '0198c0de-0000-7000-8000-000000000001';
const releaseId = '0198c0de-0000-7000-8000-0000000000aa';
const source = `{"entryId":"${entryId}","kind":"workshop","releaseId":"${releaseId}","version":"1.0.0"}`;
const lore = `{"aliases":[],"category":"places","id":"workshop:${entryId}","keywords":[],"kind":"lore","sources":[${source}],"summary":"","title":"Gate"}`;
const character = `{"aliases":["青衣"],"extras":{"灵根":"木"},"facets":{"world":"玄天界"},"id":"workshop:${entryId}","keywords":[],"kind":"character","sources":[${source}],"summary":"","title":"Lin"}`;
const edition = `{"id":"workshop:${entryId}","kind":"lore","sources":[${source}]}`;
/** Literal v1 bytes: stored projections outlive the build that wrote them. */
const projectionV1 = `{"data":{"editions":[${edition}],"entries":[${character},${lore}],"manifest":"${'a'.repeat(64)}","selection":"${'b'.repeat(64)}"},"schemaVersion":1}`;

/** The v1 envelope with its data changed. */
function withData(change: (data: Record<string, unknown>) => void): string {
  const envelope = JSON.parse(projectionV1) as { schemaVersion: number; data: Record<string, unknown> };
  change(envelope.data);
  return JSON.stringify(envelope);
}

describe('wikiWorkshopDatasetProjectionCodec', () => {
  it('decodes stored v1 bytes and re-encodes them unchanged', () => {
    const decoded = wikiWorkshopDatasetProjectionCodec.decodeJson(projectionV1);

    expect(decoded.data).toMatchObject({
      selection: 'b'.repeat(64),
      manifest: 'a'.repeat(64),
      entries: [{ kind: 'character', extras: { 灵根: '木' } }, { kind: 'lore', category: 'places' }],
      editions: [{ kind: 'lore' }],
    });
    expect(JSON.parse(wikiWorkshopDatasetProjectionCodec.encodeJson(decoded.data))).toEqual(JSON.parse(projectionV1));
  });

  it('decodes the presentation format 9 adds and re-encodes it unchanged', () => {
    const presentation = { kind: 'workshop', packageId: 'dlc:daoyuan.pack', title: 'Pack' };
    const json = withData((data) => {
      data.presentation = presentation;
    });

    const decoded = wikiWorkshopDatasetProjectionCodec.decodeJson(json);

    expect(decoded.data.presentation).toEqual(presentation);
    expect(JSON.parse(wikiWorkshopDatasetProjectionCodec.encodeJson(decoded.data))).toEqual(JSON.parse(json));
  });

  it('strips a data field it does not know', () => {
    const decoded = wikiWorkshopDatasetProjectionCodec.decodeJson(withData((data) => {
      data.future = true;
    }));

    expect(decoded.data).not.toHaveProperty('future');
  });

  it.each([
    ['a future version', projectionV1.replace('"schemaVersion":1', '"schemaVersion":2')],
    ['no selection', withData((data) => {
      delete data.selection;
    })],
    ['a Lore entry without its category', projectionV1.replace('"category":"places",', '')],
    ['a builtin presentation', withData((data) => {
      data.presentation = { kind: 'builtin', version: 'v55' };
    })],
    ['corrupt JSON', projectionV1.slice(0, -1)],
  ])('rejects %s', (_case, json) => {
    expect(wikiWorkshopDatasetProjectionCodec.safeDecodeJson(json).success).toBe(false);
  });
});

describe('readWorkshopDatasetProjection', () => {
  const revision = createHash('sha256').update(projectionV1).digest('hex');
  const metadata = { metadata: { writtenAt: new Date(0).toISOString() } };

  it('reads verified bytes', async () => {
    const store = createMemoryWikiDatasetStore();
    await store.put(wikiDatasetKeys.resource(revision), projectionV1, metadata);

    expect(await runPromise(readWorkshopDatasetProjection(store, revision)))
      .toEqual(wikiWorkshopDatasetProjectionCodec.decodeJson(projectionV1).data);
  });

  it.each([
    ['an absent key', null],
    ['bytes of another digest', `${projectionV1}\n`],
  ])('reads nothing at %s', async (_case, stored) => {
    const store = createMemoryWikiDatasetStore();
    if (stored !== null) await store.put(wikiDatasetKeys.resource(revision), stored, metadata);

    expect(await runPromise(readWorkshopDatasetProjection(store, revision))).toBeNull();
  });
});
