import { createPublishedCardManifestLoader } from './loader';

const publishedCardManifestSources = Object.freeze({
  '4.9.0': async () => (await import('./published-manifests/v49')).default,
  '5.0.0': async () => (await import('./published-manifests/v50')).default,
  '5.1.0': async () => (await import('./published-manifests/v51')).default,
  '5.2.0': async () => (await import('./published-manifests/v52')).default,
});

const publishedCardManifestLoader = createPublishedCardManifestLoader(
  publishedCardManifestSources,
);

export const publishedCardCoreVersions = publishedCardManifestLoader.coreVersions;
export const isPublishedCardCoreVersion = publishedCardManifestLoader.has;
export const loadPublishedCardManifest = publishedCardManifestLoader.load;
export const loadPublishedCardManifestSnapshot = publishedCardManifestLoader.loadSnapshot;
