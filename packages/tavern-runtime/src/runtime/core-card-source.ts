import type { WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { PUBLISHED_CARD_MANIFEST_HASHES } from '@daoyuan/card-data/manifest-hashes';
import { computeDecodedCardManifestHash, normalizeCardManifest, publishedCardEnvelope } from '@daoyuan/domain/card-manifest';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernCoreCardSource } from '../controller';

/**
 * Match the captured name independently of the plan. The authenticated
 * Index already carries the published card. Pin its original envelope to
 * the hash shipped with Scripts before using any of its source bindings.
 */
export function createPublishedWorkshopTavernCoreCardSource(
  options: Readonly<{ originals?: WorkshopCardOriginalsReader }> = {},
): WorkshopTavernCoreCardSource {
  return {
    resolve: Effect.fn('tavern.runtime.resolve-core-card')(function* (input) {
      const { cardName, targetIds, cardManifest } = input;
      const registration = CARD_MANIFEST_REGISTRY.find(({ coreVersion, formalName, aliases }) =>
        cardName === undefined ? coreVersion === cardManifest?.coreVersion
          : formalName === cardName || (aliases as readonly string[]).includes(cardName));
      if (!registration || cardManifest?.coreVersion !== registration.coreVersion) return null;
      const published = publishedCardEnvelope(cardManifest);
      const cardManifestHash = yield* Effect.tryPromise(() => computeDecodedCardManifestHash(published));
      if (cardManifestHash !== PUBLISHED_CARD_MANIFEST_HASHES[registration.coreVersion]) return null;
      const card = normalizeCardManifest(published);
      // The controller indexes immutable entry arrays once for all targets.
      Object.freeze(card.entries);
      const { coreVersion, entries, preinstalledDlcs } = card;
      const pinned = { coreVersion, entries, preinstalledDlcs };
      const reader = options.originals;
      if (reader === undefined || targetIds.size === 0) return pinned;
      // The reader never rejects: an unreadable document reads as no originals.
      const originals = yield* Effect.promise(() => reader.load({
        coreVersion: card.coreVersion,
        cardManifestHash,
        entries: card.entries.filter(entry => targetIds.has(entry.entryId)),
      }));
      return { ...pinned, originals };
    }),
  };
}
