import type { WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import type { WorkshopDymodVerifiedTransport } from '@daoyuan/rules/transport/verifier';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import { createPublishedWorkshopTavernCoreCardSource } from './core-card-source';

const registration = CARD_MANIFEST_REGISTRY.find(({ coreVersion }) => coreVersion === '5.6.0')!;
const verification = {} as WorkshopDymodVerifiedTransport;

describe('published Workshop Tavern core card source', () => {
  it('pins the registered card with the originals its document proved', async () => {
    const originals = new Map([['daoyuan.worldbook.example', { displayName: 'Example' }]]);
    const load = vi.fn<WorkshopCardOriginalsReader['load']>(() => Promise.resolve(originals));
    const source = createPublishedWorkshopTavernCoreCardSource({ originals: { load } });

    const pinned = await Effect.runPromise(source.resolve({ cardName: registration.formalName, verification }));

    const { card, cardManifestHash } = await loadPublishedCardCoreSnapshot('5.6.0');
    expect(pinned).toEqual({ coreVersion: '5.6.0', entries: card.entries, originals });
    expect(load).toHaveBeenCalledWith({ coreVersion: '5.6.0', cardManifestHash, entries: card.entries });
  });

  it('pins the card without originals when no document reader is configured', async () => {
    const pinned = await Effect.runPromise(createPublishedWorkshopTavernCoreCardSource()
      .resolve({ cardName: registration.formalName, verification }));

    expect(pinned).not.toBeNull();
    expect(pinned).not.toHaveProperty('originals');
  });

  it('pins no card, and reads no document, for a name no registered card has', async () => {
    const load = vi.fn<WorkshopCardOriginalsReader['load']>();
    const source = createPublishedWorkshopTavernCoreCardSource({ originals: { load } });

    expect(await Effect.runPromise(source.resolve({ cardName: 'Another card', verification }))).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});
