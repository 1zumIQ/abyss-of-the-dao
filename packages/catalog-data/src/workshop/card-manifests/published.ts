import { createPublishedCardManifestLoader } from './loader';

/**
 * Only complete manifests produced from reviewed, full-coverage source mappings
 * belong here. The current v52 partial fixture is deliberately excluded.
 */
const publishedCardManifestSources = Object.freeze({});

const publishedCardManifestLoader = createPublishedCardManifestLoader(
  publishedCardManifestSources,
);

export const publishedCardCoreVersions = publishedCardManifestLoader.coreVersions;
export const isPublishedCardCoreVersion = publishedCardManifestLoader.has;
export const loadPublishedCardManifest = publishedCardManifestLoader.load;
export const loadPublishedCardManifestSnapshot = publishedCardManifestLoader.loadSnapshot;
