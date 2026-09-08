import {
  createPublishedCardManifestLoader,
  type PublishedCardManifestLoader,
  type PublishedCardManifestSource,
} from './loader';
import {
  CARD_MANIFEST_CORE_VERSIONS,
  type CardManifestCoreVersion,
} from './version-policy';

let publishedCardManifestLoader: PublishedCardManifestLoader | undefined;
function getPublishedCardManifestLoader(): PublishedCardManifestLoader {
  publishedCardManifestLoader ??= createPublishedCardManifestLoader({
    '4.9.0': async () => (await import('./published-manifests/v49')).default,
    '5.0.0': async () => (await import('./published-manifests/v50')).default,
    '5.1.0': async () => (await import('./published-manifests/v51')).default,
    '5.2.0': async () => (await import('./published-manifests/v52')).default,
    '5.3.0': async () => (await import('./published-manifests/v53')).default,
    '5.4.0': async () => (await import('./published-manifests/v54')).default,
  } satisfies Record<CardManifestCoreVersion, PublishedCardManifestSource>);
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
