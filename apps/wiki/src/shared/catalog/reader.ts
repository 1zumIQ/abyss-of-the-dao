import 'server-only';

import { PUBLISHED_VERSION_KEYS, type VersionKey } from '@daoyuan/content/versioning';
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
}>;

export type CatalogReader = ReturnType<typeof createCatalogReader>;

/** Character and lore reads over one catalog source for one deployment. */
export function createCatalogReader(configuration: CatalogReaderConfiguration) {
  const { source } = configuration;
  const assetOrigin = () => configuration.assetOrigin();
  const publishedVersions = configuration.publishedVersions ?? (() => runPromise(portStep(() => PUBLISHED_VERSION_KEYS)));
  return Object.freeze({
    ...createCharacterReads(source, assetOrigin, publishedVersions),
    ...createLoreReads(source, assetOrigin, publishedVersions),
  });
}
