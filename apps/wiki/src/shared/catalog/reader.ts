import 'server-only';

import type { CatalogSource } from '@daoyuan/data/server/catalog';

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
}>;

export type CatalogReader = ReturnType<typeof createCatalogReader>;

/** Character and lore reads over one catalog source for one deployment. */
export function createCatalogReader(configuration: CatalogReaderConfiguration) {
  const { source } = configuration;
  return Object.freeze({
    ...createCharacterReads(source, () => configuration.assetOrigin()),
    ...createLoreReads(source, () => configuration.assetOrigin()),
  });
}
