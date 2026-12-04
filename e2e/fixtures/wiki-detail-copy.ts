/**
 * Accessible names from Wiki detail catalogs, which this workspace may not
 * import (see `./app-copy`). Each group mirrors one catalog, keyed as it is.
 */
function catalog<const Messages extends Readonly<Record<string, string>>>(messages: Messages) {
  return (key: keyof Messages & string, parameters: Readonly<Record<string, string>> = {}) => (
    messages[key]!.replace(/\{(\w+)\}/gu, (match, name: string) => parameters[name] ?? match)
  );
}

/** apps/wiki/src/shared/workshop/messages.ts */
export const wikiWorkshop = catalog({
  entryInfo: 'Source',
});

/** apps/wiki/src/shared/character/messages.ts */
export const wikiCharacterFacts = catalog({
  copyAlias: 'Copy alias {p0}',
});
