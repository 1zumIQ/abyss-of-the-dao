import 'server-only';

import { PUBLISHED_VERSION_KEYS, type VersionKey } from '@daoyuan/content/versioning';
import type { WikiDatasetRequestLoads } from '@daoyuan/data/dataset-reader';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { createCharacterReads } from './character-reads';
import { createLoreReads } from './lore-reads';

export type {
  CharacterRouteContext,
} from './character-reads';

/** The deployment configuration that catalog reads depend on. */
export type CatalogReaderConfiguration = Readonly<{
  /** The catalog this deployment renders. */
  source: CatalogSource;
  /** The origin generated catalog images are served from; null keeps their canonical URLs. */
  assetOrigin(): string | null;
  /**
   * The versions enumerations cover, oldest first: those registered and
   * published. Every registered version when omitted.
   */
  publishedVersions?(): Promise<readonly VersionKey[]>;
  /**
   * Shares one source read per key among the callers of the current request,
   * so metadata, layouts, pages and static params of one render decode each
   * catalog value once. Never shared between requests; every call reads
   * when omitted.
   */
  shareInRequest?: WikiDatasetRequestLoads;
}>;

export type CatalogReader = ReturnType<typeof createCatalogReader>;

let sharedSourceCount = 0;

/**
 * The source with each read shared inside the request through `share`. The
 * key prefix keeps two readers of one request apart, since each may read a
 * different catalog.
 */
function shareSourceInRequest(source: CatalogSource, share: WikiDatasetRequestLoads): CatalogSource {
  const prefix = `catalog-reader:${++sharedSourceCount}:`;
  return Object.freeze({
    loadCatalogChangelog: () => share(`${prefix}changelog`, () => source.loadCatalogChangelog()),
    loadDatasetIndex: (version) => share(`${prefix}dataset-index:${version}`, () => source.loadDatasetIndex(version)),
    loadDatasetCharacter: (version, id) => share(
      `${prefix}character:${version}:${id}`,
      () => source.loadDatasetCharacter(version, id),
    ),
    loadLoreIndex: (version) => share(`${prefix}lore-index:${version}`, () => source.loadLoreIndex(version)),
    loadLoreEntry: (version, id) => share(`${prefix}lore:${version}:${id}`, () => source.loadLoreEntry(version, id)),
    loadFortuneIndex: (version) => share(`${prefix}fortune-index:${version}`, () => source.loadFortuneIndex(version)),
    loadTermSummaryFile: (version) => share(
      `${prefix}term-summaries:${version}`,
      () => source.loadTermSummaryFile(version),
    ),
  } satisfies CatalogSource);
}

/** Character and lore reads over one catalog source for one deployment. */
export function createCatalogReader(configuration: CatalogReaderConfiguration) {
  const source = configuration.shareInRequest === undefined
    ? configuration.source
    : shareSourceInRequest(configuration.source, configuration.shareInRequest);
  const assetOrigin = () => configuration.assetOrigin();
  const publishedVersions = configuration.publishedVersions ?? (() => runPromise(portStep(() => PUBLISHED_VERSION_KEYS)));
  return Object.freeze({
    ...createCharacterReads(source, assetOrigin, publishedVersions),
    ...createLoreReads(source, assetOrigin, publishedVersions),
  });
}
