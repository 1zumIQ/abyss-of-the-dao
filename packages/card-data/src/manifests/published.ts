import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { validateCardManifestIntegrity } from '@daoyuan/rules/card-manifest-integrity';
import { publishedCardManifestSources } from './published-loaders';
import {
  createPublishedCardManifestLoader,
  type PublishedCardManifestLoader,
} from './loader';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from '@daoyuan/content/versioning/cards';

let publishedCardManifestLoader: PublishedCardManifestLoader | undefined;
function getPublishedCardManifestLoader(): PublishedCardManifestLoader {
  publishedCardManifestLoader ??= createPublishedCardManifestLoader(publishedCardManifestSources);
  return publishedCardManifestLoader;
}
export function isPublishedCardCoreVersion(
  coreVersion: unknown,
): coreVersion is CardManifestCoreVersion {
  return typeof coreVersion === 'string'
    && CARD_MANIFEST_CORE_VERSIONS.includes(
      coreVersion as CardManifestCoreVersion,
    );
}
/** The single-core snapshot of an exact published card, whatever version it was published in. */
export function loadPublishedCardCoreSnapshot(coreVersion: unknown) {
  return getPublishedCardManifestLoader().loadCoreSnapshot(coreVersion);
}
/**
 * The single-core snapshot after its integrity proof. A card published as v1
 * first passes the proof of its own components; then its single core, like
 * every other, must hold each character-pool target its version supports.
 */
export const loadVerifiedCardCoreSnapshot = promiseFunction(Effect.fn('card-data.load-verified-core')(function* (version: unknown) {
  const snapshot = yield* portStep(() => loadPublishedCardCoreSnapshot(version));
  if (snapshot.published.schemaVersion === 1) yield* portStep(() => loadPublishedCardManifestSnapshot(version));
  yield* portStep(() => validateCardManifestIntegrity(snapshot.card));
  return snapshot;
}));

export function loadPublishedCardManifest(coreVersion: unknown) {
  return getPublishedCardManifestLoader().load(coreVersion);
}
export function loadPublishedCardManifestSnapshot(coreVersion: unknown) {
  return getPublishedCardManifestLoader().loadSnapshot(coreVersion);
}
