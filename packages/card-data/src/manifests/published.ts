import { publishedCardManifestSources } from './published-loaders';
import {
  createPublishedCardManifestLoader,
  type PublishedCardManifestLoader,
} from './loader';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from './version-policy';

let publishedCardManifestLoader: PublishedCardManifestLoader | undefined;
function getPublishedCardManifestLoader(): PublishedCardManifestLoader {
  publishedCardManifestLoader ??= createPublishedCardManifestLoader(publishedCardManifestSources);
  return publishedCardManifestLoader;
}

export const publishedCardCoreVersions = CARD_MANIFEST_CORE_VERSIONS;
export function isPublishedCardCoreVersion(
  coreVersion: unknown,
): coreVersion is CardManifestCoreVersion {
  return typeof coreVersion === 'string'
    && CARD_MANIFEST_CORE_VERSIONS.includes(
      coreVersion as CardManifestCoreVersion,
    );
}
export function loadPublishedCardManifest(coreVersion: unknown) {
  return getPublishedCardManifestLoader().load(coreVersion);
}
export function loadPublishedCardManifestReviewedSnapshot(coreVersion: unknown) {
  return getPublishedCardManifestLoader().loadReviewedSnapshot(coreVersion);
}
export function loadPublishedCardManifestSnapshot(coreVersion: unknown) {
  return getPublishedCardManifestLoader().loadSnapshot(coreVersion);
}
