/**
 * Accessible names from Wiki detail catalogs, which this workspace may not
 * import (see `./app-copy`). Each group mirrors one catalog, keyed as it is.
 */
import { catalog } from './app-copy';

/** apps/wiki/src/shared/workshop/messages.ts */
export const wikiWorkshop = catalog({
  entryInfo: 'Source',
});

/** apps/wiki/src/shared/character/messages.ts */
export const wikiCharacterFacts = catalog({
  copyAlias: 'Copy alias {p0}',
});
