import 'server-only';

import { createCharacterReads } from './character';
import { createLoreReads } from './lore';

export type {
  CharacterRouteContext,
  CharacterRouteResolution,
  CharacterVersionAvailability,
} from './character';
export type { WikiLoreIndexData } from './lore';

/** The deployment configuration that catalog reads depend on. */
export type CatalogReaderConfiguration = Readonly<{
  /** The origin generated catalog images are served from; null keeps their canonical URLs. */
  assetOrigin(): string | null;
}>;

export type CatalogReader = ReturnType<typeof createCatalogReader>;

/** Character and lore reads over the generated catalog for one deployment. */
export function createCatalogReader(configuration: CatalogReaderConfiguration) {
  return Object.freeze({
    ...createCharacterReads(() => configuration.assetOrigin()),
    ...createLoreReads(() => configuration.assetOrigin()),
  });
}
