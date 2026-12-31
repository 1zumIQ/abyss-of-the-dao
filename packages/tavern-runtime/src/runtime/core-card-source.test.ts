import type { WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { compactRegistryCardManifest, selectedRegistryCardManifest } from '@daoyuan/domain/registry/card-manifest';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import { createPublishedWorkshopTavernCoreCardSource } from './core-card-source';

const registration = CARD_MANIFEST_REGISTRY.find(({ coreVersion }) => coreVersion === '5.6.0')!;
const targetIds = new Set(["daoyuan.worldbook.example"]);

describe('published Workshop Tavern core card source', () => {
  it('pins the registered card with the originals its document proved', async () => {
    const { card, cardManifestHash, published } = await loadPublishedCardCoreSnapshot('5.6.0');
    const first = card.entries[0]!;
    const targetIds = new Set([first.entryId]);
    const originals = new Map([[first.entryId, { displayName: 'Example' }]]);
    const load = vi.fn<WorkshopCardOriginalsReader['load']>(() => Promise.resolve({ status: 'loaded', originals }));
    const source = createPublishedWorkshopTavernCoreCardSource({ originals: { load } });

    const pinned = await Effect.runPromise(source.resolve({ cardName: registration.formalName, targetIds, cardManifest: published.data }));

    expect(pinned).toEqual({ coreVersion: '5.6.0', entries: card.entries, preinstalledDlcs: card.preinstalledDlcs, originals: { status: 'loaded', originals } });
    expect(load).toHaveBeenCalledWith({ coreVersion: '5.6.0', cardManifestHash, entries: [first] });
  });

  it('pins the card without originals when no document reader is configured', async () => {
    const { published } = await loadPublishedCardCoreSnapshot(registration.coreVersion);
    const pinned = await Effect.runPromise(createPublishedWorkshopTavernCoreCardSource()
      .resolve({ cardName: registration.formalName, targetIds, cardManifest: published.data }));

    expect(pinned).not.toBeNull();
    expect(pinned).not.toHaveProperty('originals');
  });

  it('pins every registered publication after the Registry wire round trip', async () => {
    const source = createPublishedWorkshopTavernCoreCardSource();
    for (const { coreVersion, formalName } of CARD_MANIFEST_REGISTRY) {
      const { card, published } = await loadPublishedCardCoreSnapshot(coreVersion);
      const wire = published.schemaVersion === 1 ? compactRegistryCardManifest(published.data) : published.data;
      const cardManifest = selectedRegistryCardManifest({ schemaVersion: 7, cardManifests: [wire] }, coreVersion);
      const pinned = await Effect.runPromise(source.resolve({ cardName: formalName, targetIds, cardManifest }));
      expect(pinned?.entries, coreVersion).toEqual(card.entries);
    }
  });

  it('refuses a substituted manifest even when it claims the registered version', async () => {
    const { published } = await loadPublishedCardCoreSnapshot(registration.coreVersion);
    const cardManifest = { ...published.data, source: { ...published.data.source, formalName: 'Substituted' } };
    const load = vi.fn<WorkshopCardOriginalsReader['load']>();
    const source = createPublishedWorkshopTavernCoreCardSource({ originals: { load } });
    expect(await Effect.runPromise(source.resolve({ cardName: registration.formalName, targetIds, cardManifest }))).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('pins no card, and reads no document, for a name no registered card has', async () => {
    const load = vi.fn<WorkshopCardOriginalsReader['load']>();
    const source = createPublishedWorkshopTavernCoreCardSource({ originals: { load } });

    const { published } = await loadPublishedCardCoreSnapshot(registration.coreVersion);
    expect(await Effect.runPromise(source.resolve({
      cardName: 'Another card', targetIds, cardManifest: published.data,
    }))).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
