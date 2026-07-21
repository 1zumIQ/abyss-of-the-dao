import { createPublishedCardManifestLoader } from './loader';
import { createCardManifestExactNameIndex } from './catalog-integrity';
import { createPublishedCardManifestPresentationLoader } from './presentation-loader';

const publishedCardManifestSources = Object.freeze({
  '4.9.0': async () => (await import('./published-manifests/v49')).default,
  '5.0.0': async () => (await import('./published-manifests/v50')).default,
  '5.1.0': async () => (await import('./published-manifests/v51')).default,
  '5.2.0': async () => (await import('./published-manifests/v52')).default,
});
const publishedCardManifestPresentationSources = Object.freeze({
  '4.9.0': async () => (await import('./published-presentations/v49')).default,
  '5.0.0': async () => (await import('./published-presentations/v50')).default,
  '5.1.0': async () => (await import('./published-presentations/v51')).default,
  '5.2.0': async () => (await import('./published-presentations/v52')).default,
});

const publishedCardManifestLoader = createPublishedCardManifestLoader(
  publishedCardManifestSources,
);
const publishedCardManifestPresentationLoader =
  createPublishedCardManifestPresentationLoader(
    publishedCardManifestLoader,
    publishedCardManifestPresentationSources,
  );

export const publishedCardCoreVersions = publishedCardManifestLoader.coreVersions;
export const isPublishedCardCoreVersion = publishedCardManifestLoader.has;
export const loadPublishedCardManifest = publishedCardManifestLoader.load;
export const loadPublishedCardManifestReviewedSnapshot = (
  publishedCardManifestLoader.loadReviewedSnapshot
);
export const loadPublishedCardManifestSnapshot = publishedCardManifestLoader.loadSnapshot;
let publishedCardManifestExactNameIndex: Promise<
  ReturnType<typeof createCardManifestExactNameIndex>
> | undefined;
export function loadPublishedCardManifestExactNameIndex() {
  publishedCardManifestExactNameIndex ??= Promise.all(
    publishedCardCoreVersions.map((coreVersion) => (
      loadPublishedCardManifestSnapshot(coreVersion)
    )),
  ).then((snapshots) => createCardManifestExactNameIndex(
    snapshots.map(({ manifest }) => manifest),
  ));
  return publishedCardManifestExactNameIndex;
}
export const loadPublishedCardManifestPresentationSnapshot =
  publishedCardManifestPresentationLoader.loadSnapshot;
