import type { WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_REGISTRY } from '@daoyuan/content/versioning/cards';
import * as Effect from 'effect/Effect';

import type { WorkshopTavernCoreCardSource } from '../controller';

/**
 * The registered card source of the published CardManifests this runtime
 * ships with. The captured card name is the only identity signal, matched
 * exactly against each registered card's formal name and aliases, as preview
 * pins it. A name no registration claims, or a card this release does not
 * ship, has no source: its built-in targets then have no original.
 *
 * With `originals`, the card's originals document is downloaded from the
 * Workshop and every original that proves itself against the manifest is
 * pinned with the card, so a built-in target whose record a patch already
 * changed can still be reconciled or restored. A document that cannot be read
 * leaves only the originals an unmodified capture can stand for.
 */
export function createPublishedWorkshopTavernCoreCardSource(
  options: Readonly<{ originals?: WorkshopCardOriginalsReader }> = {},
): WorkshopTavernCoreCardSource {
  return {
    resolve: Effect.fn('tavern.runtime.resolve-core-card')(function* ({ cardName, targetIds }) {
      const registration = CARD_MANIFEST_REGISTRY.find(({ formalName, aliases }) => (
        formalName === cardName || (aliases as readonly string[]).includes(cardName)
      ));
      if (registration === undefined) return null;
      const { card, cardManifestHash } = yield* Effect.tryPromise(() => loadPublishedCardCoreSnapshot(registration.coreVersion));
      const reader = options.originals;
      if (reader === undefined || targetIds.size === 0) return { coreVersion: card.coreVersion, entries: card.entries };
      // The reader never rejects: an unreadable document reads as no originals.
      const originals = yield* Effect.promise(() => reader.load({
        coreVersion: card.coreVersion,
        cardManifestHash,
        entries: card.entries.filter(entry => targetIds.has(entry.entryId)),
      }));
      return { coreVersion: card.coreVersion, entries: card.entries, originals };
    }),
  };
}
